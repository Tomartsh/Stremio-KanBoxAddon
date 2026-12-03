const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const srList = require("../classes/srList");
const databaseManager = require("../classes/DatabaseManager");
const { resolveStreamUrl } = require("../classes/utilities");
const {
    ZIP_SUBTYPE_MAP,
    applyZipSubtype,
    seriesEntriesFromZipJson,
    seriesArtwork
} = require("../classes/zipSources");
const {
    podcastSubtypesForCatalog,
    usesOnDemandStreams,
    kanPodcastsSubtype
} = require("../classes/podcastCatalogs");

// A kids episode page as kankids.org.il serves it (the player and the JSON-LD).
const KIDS_EPISODE_PAGE = fs.readFileSync(path.join(__dirname, "fixtures", "kids-podcast-episode-page.html"), "utf8");
const KIDS_STREAM = "https://traffic.omny.fm/d/clips/23f697a0-7e6a-4e96-a223-a82c00962b12/c690517a-3b49-4f20-87da-b4ef00c756eb/15f1f37e-78af-4ce4-88d6-b51100ab09b9/audio.mp3";

function episode(seriesId, no, link) {
    return {
        id: `${seriesId}:1:${no}`,
        title: `פרק ${no}`,
        name: `פרק ${no}`,
        season: 1,
        episode: no,
        description: "",
        thumbnail: "",
        released: "2026-11-30T06:30:29.000Z",
        episodeLink: link,
        streams: []
    };
}

// Series as stremio-kanpodcasts.zip holds them: `{ timestamp, data }`.
function podcastsZip() {
    const kidsLink = "https://www.kan.org.il/content/kan/podcasts/p-895110/";
    const entry = (id, name, subtype, extra = {}) => ({
        id,
        name,
        link: `https://www.kan.org.il/content/kan/podcasts/${id.split("_").pop()}/`,
        type: "Podcasts",
        subtype,
        meta: {
            id, type: "Podcasts", name, poster: "https://www.kan.org.il/media/x.jpg", background: "https://www.kan.org.il/media/x.jpg",
            description: name, genres: [], videos: [episode(id, 1, kidsLink)]
        },
        ...extra
    });
    return {
        timestamp: "2026-12-02T10:00:00.000Z",
        data: {
            il_kan_podcasts_895110: entry("il_kan_podcasts_895110", "ההסכת שלי בנץ - בגרות או למות", "h"),
            il_kan_podcasts_708801: entry("il_kan_podcasts_708801", "ירדן ודידי בפיג׳מה", "h"),
            il_kan_podcasts_8171: entry("il_kan_podcasts_8171", "המעבדה", "p"),
            il_kan_podcasts_1124403: entry("il_kan_podcasts_1124403", "לתת זמן לזמן", "p"),
            il_kan_podcasts_9999: entry("il_kan_podcasts_9999", "ללא סוג", undefined),
            il_kan_podcasts_9998: entry("il_kan_podcasts_9998", "סוג שגוי", "series")
        }
    };
}

/** What addon.js does for each series of a ZIP in fallback mode. */
function loadZip(list, zipBaseName, json) {
    for (const value of seriesEntriesFromZipJson(json)) {
        applyZipSubtype(value, zipBaseName);
        const artwork = seriesArtwork(value);
        list.addItemByDetails(value.id, value.name, artwork.poster, value.meta.description, value.link, artwork.background, value.meta.genres, value.meta, value.type, value.subtype, null);
    }
}

const idsOf = (metas) => metas.map((m) => m.id).sort();

// ---- ZIP fallback ----------------------------------------------------------

test("the kanpodcasts ZIP keeps each series' own subtype, h and p", () => {
    const json = podcastsZip();
    for (const value of seriesEntriesFromZipJson(json)) applyZipSubtype(value, "stremio-kanpodcasts");
    const subtypes = Object.fromEntries(Object.values(json.data).map((s) => [s.id, s.subtype]));
    assert.deepEqual(subtypes, {
        il_kan_podcasts_895110: "h",
        il_kan_podcasts_708801: "h",
        il_kan_podcasts_8171: "p",
        il_kan_podcasts_1124403: "p",
        il_kan_podcasts_9999: "p", // missing: the default
        il_kan_podcasts_9998: "p"  // not a podcast subtype: the default
    });
    for (const value of Object.values(json.data)) assert.equal(value.type, "Podcasts");
});

test("a missing type is filled in from the ZIP name, an existing one is kept", () => {
    assert.equal(applyZipSubtype({ id: "a", subtype: "h" }, "stremio-kanpodcasts").type, "Podcasts");
    assert.equal(applyZipSubtype({ id: "a", subtype: "h", type: "series" }, "stremio-kanpodcasts").type, "series");
});

test("the other ZIPs still get the subtype of their file, whatever the data says", () => {
    assert.equal(applyZipSubtype({ subtype: "series" }, "stremio-kandigital").subtype, "d");
    assert.equal(applyZipSubtype({ subtype: "h" }, "stremio-kandigital").subtype, "d");
    assert.equal(applyZipSubtype({ subtype: "p" }, "stremio-kan88").subtype, "8");
    assert.equal(applyZipSubtype({}, "stremio-mako").subtype, "m");
    assert.equal(applyZipSubtype({ subtype: "x" }, "stremio-kankids").subtype, "k");
    for (const [name, config] of Object.entries(ZIP_SUBTYPE_MAP)) {
        const entry = applyZipSubtype({ subtype: "bogus" }, name);
        assert.equal(entry.subtype, config.subtype, name);
    }
});

test("an unknown ZIP name or a missing entry is left alone", () => {
    const entry = { id: "a", subtype: "z" };
    assert.equal(applyZipSubtype(entry, "stremio-unknown"), entry);
    assert.equal(entry.subtype, "z");
    assert.equal(applyZipSubtype(null, "stremio-kanpodcasts"), null);
});

test("ZIP fallback: KanKidsPods holds the h series, KanPodcasts the p series, with no overlap", () => {
    const list = new srList();
    loadZip(list, "stremio-kanpodcasts", podcastsZip());
    const kids = idsOf(list.getMetasBySubtypes(podcastSubtypesForCatalog("KanKidsPods")));
    const adult = idsOf(list.getMetasBySubtypes(podcastSubtypesForCatalog("KanPodcasts")));
    assert.deepEqual(kids, ["il_kan_podcasts_708801", "il_kan_podcasts_895110"]);
    assert.deepEqual(adult, ["il_kan_podcasts_1124403", "il_kan_podcasts_8171", "il_kan_podcasts_9998", "il_kan_podcasts_9999"]);
    assert.equal(kids.filter((id) => adult.includes(id)).length, 0);
    assert.deepEqual(list.getMetasBySubtypes(podcastSubtypesForCatalog("Kan88")), []);
});

// ---- Supabase mode ---------------------------------------------------------

function dbRow(id, name, scraper, subtype) {
    return { id, name, scraper, subtype, type: "Podcasts", poster: "p.jpg", genres: [], videos: [] };
}

test("Supabase: a kanpodcasts row keeps its stored subtype, h or p", () => {
    const [kids, adult, none, bogus] = databaseManager.transformSeriesData([
        dbRow("il_kan_podcasts_895110", "בנץ", "kanpodcasts", "h"),
        dbRow("il_kan_podcasts_8171", "המעבדה", "kanpodcasts", "p"),
        dbRow("il_kan_podcasts_1", "ישן", "kanpodcasts", null),
        dbRow("il_kan_podcasts_2", "שגוי", "kanpodcasts", "series")
    ]);
    assert.equal(kids.subtype, "h");
    assert.equal(adult.subtype, "p");
    assert.equal(none.subtype, "p");
    assert.equal(bogus.subtype, "p");
});

test("Supabase: every other scraper still maps to its own subtype", () => {
    const expected = { kandigital: "d", kanarchive: "a", kankids: "k", kanteens: "`n", kan88: "8", mako: "m", reshet: "r", livetv: "tv" };
    const rows = Object.keys(expected).map((scraper) => dbRow(`id_${scraper}`, scraper, scraper, "h"));
    const out = databaseManager.transformSeriesData(rows);
    for (const series of out) assert.equal(series.subtype, expected[series.name], series.name);
});

test("Supabase: KanKidsPods and KanPodcasts split the kanpodcasts rows", () => {
    const list = new srList();
    const rows = databaseManager.transformSeriesData([
        dbRow("il_kan_podcasts_895110", "בנץ", "kanpodcasts", "h"),
        dbRow("il_kan_podcasts_708801", "פיג׳מה", "kanpodcasts", "h"),
        dbRow("il_kan_podcasts_8171", "המעבדה", "kanpodcasts", "p"),
        dbRow("il_kan_kan88_1", "כאן 88", "kan88", "8")
    ]);
    for (const s of rows) {
        list.addItemByDetails(s.id, s.name, s.poster, s.description, s.link, s.background, s.genres, s.meta, s.type, s.subtype, null);
    }
    assert.deepEqual(idsOf(list.getMetasBySubtypes(podcastSubtypesForCatalog("KanKidsPods"))), ["il_kan_podcasts_708801", "il_kan_podcasts_895110"]);
    assert.deepEqual(idsOf(list.getMetasBySubtypes(podcastSubtypesForCatalog("KanPodcasts"))), ["il_kan_podcasts_8171"]);
    assert.deepEqual(idsOf(list.getMetasBySubtypes(podcastSubtypesForCatalog("Kan88"))), ["il_kan_kan88_1"]);
});

test("kanPodcastsSubtype keeps p and h only", () => {
    assert.equal(kanPodcastsSubtype("h"), "h");
    assert.equal(kanPodcastsSubtype("p"), "p");
    for (const other of [undefined, null, "", "8", "series", "k"]) assert.equal(kanPodcastsSubtype(other), "p");
});

test("catalog ids map to the subtypes the scrapers publish", () => {
    assert.deepEqual(podcastSubtypesForCatalog("KanKidsPods"), ["h"]);
    assert.deepEqual(podcastSubtypesForCatalog("KanPodcasts"), ["p"]);
    assert.deepEqual(podcastSubtypesForCatalog("Kan88"), ["8", "kan88", "88"]);
    assert.equal(podcastSubtypesForCatalog("Nope"), null);
    assert.equal(podcastSubtypesForCatalog("toString"), null);
    // A caller cannot change the shared mapping.
    podcastSubtypesForCatalog("KanKidsPods").push("x");
    assert.deepEqual(podcastSubtypesForCatalog("KanKidsPods"), ["h"]);
});

// ---- streams of kids episodes ---------------------------------------------

test("kids podcast episodes and kids-only shows resolve their stream on demand", () => {
    for (const id of [
        "il_kan_podcasts_895110:1:5",         // a Kan podcast tagged h
        "il_kan_kidspodcasts_1113851:1:5",    // a kids show with no Kan podcast
        "il_kan_kan88_1:1:1",
        "il_kan_digital_1:1:1"
    ]) {
        assert.equal(usesOnDemandStreams(id), true, id);
    }
    for (const id of ["il_kan_kids_1:1:1", "il_mako_1:1:1", "il_kan_teens_1", "", undefined]) {
        assert.equal(usesOnDemandStreams(id), false, String(id));
    }
});

function servePages(pages) {
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            const body = pages[req.url];
            if (!body) {
                res.writeHead(404);
                res.end("not found");
                return;
            }
            res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            res.end(body);
        });
        server.listen(0, "127.0.0.1", () => resolve(server));
    });
}

test("a kids episode in the catalog resolves to its Omny stream (Supabase and ZIP shapes)", async () => {
    const server = await servePages({ "/content/kids/kids-podcasts/p-1113851/1124696/": KIDS_EPISODE_PAGE });
    const { port } = server.address();
    const link = `http://127.0.0.1:${port}/content/kids/kids-podcasts/p-1113851/1124696/`;
    try {
        // ZIP shape: the videos come with the series.
        const zipList = new srList();
        const json = podcastsZip();
        json.data.il_kan_podcasts_895110.meta.videos = [episode("il_kan_podcasts_895110", 5, link)];
        loadZip(zipList, "stremio-kanpodcasts", json);
        const zipVideo = await zipList.getVideoById("il_kan_podcasts_895110:1:5");
        assert.equal(zipVideo.episodeLink, link);
        const fromZip = await resolveStreamUrl(zipVideo.episodeLink);
        assert.equal(fromZip.url, KIDS_STREAM);

        // Supabase shape: the series has no videos, they are loaded when asked.
        const dbList = new srList();
        const [row] = databaseManager.transformSeriesData([dbRow("il_kan_podcasts_895110", "בנץ", "kanpodcasts", "h")]);
        dbList.addItemByDetails(row.id, row.name, row.poster, row.description, row.link, row.background, row.genres, row.meta, row.type, row.subtype, null);
        dbList.setDatabaseManager({
            loadVideosForSeries: async (id) => (id === "il_kan_podcasts_895110" ? [episode(id, 5, link)] : [])
        });
        const dbVideo = await dbList.getVideoById("il_kan_podcasts_895110:1:5");
        assert.equal(dbVideo.episodeLink, link);
        const fromDb = await resolveStreamUrl(dbVideo.episodeLink);
        assert.equal(fromDb.url, KIDS_STREAM);
    } finally {
        server.close();
    }
});
