const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const srList = require("../classes/srList");
const databaseManager = require("../classes/DatabaseManager");
const { URL_ZIP_FILES } = require("../classes/constants");
const {
    ZIP_SUBTYPE_MAP,
    applyZipSubtype,
    zipFilesToLoad,
    seriesEntriesFromZipJson,
    seriesArtwork
} = require("../classes/zipSources");
const { usesOnDemandStreams } = require("../classes/podcastCatalogs");

const SPORT5_HLS = "https://sport5api.akamaized.net/Redirector/sport5/manifest/deni_playes_nets_2212/HLS/playlist.m3u8";
const SERIES_ID = "il_sport5_147";
const VIDEO_ID = "il_sport5_147:574279";

function sport5Zip() {
    return {
        timestamp: "2026-12-22T06:00:00.000Z",
        data: {
            [SERIES_ID]: {
                id: SERIES_ID,
                name: "חדש על המדף",
                link: "https://vod.sport5.co.il/?Vc=147",
                type: "series",
                subtype: "s",
                meta: {
                    id: SERIES_ID,
                    type: "series",
                    name: "חדש על המדף",
                    poster: "https://www.sport5.co.il/Sip_Storage/FILES/9/1824779.jpg",
                    background: "https://www.sport5.co.il/Sip_Storage/FILES/9/1824779.jpg",
                    description: "",
                    genres: ["NBA"],
                    videos: [{
                        id: VIDEO_ID,
                        name: "צפו במהלכיו",
                        season: 1,
                        episode: 1,
                        description: "",
                        thumbnail: "https://www.sport5.co.il/Sip_Storage/FILES/9/1824779.jpg",
                        episodeLink: "https://vod.sport5.co.il/?Vc=147&Vi=574279",
                        streams: [{ url: SPORT5_HLS, name: "צפו במהלכיו" }]
                    }]
                }
            }
        }
    };
}

function loadZip(list, zipBaseName, json) {
    for (const value of seriesEntriesFromZipJson(json)) {
        applyZipSubtype(value, zipBaseName);
        const artwork = seriesArtwork(value);
        list.addItemByDetails(
            value.id,
            value.name,
            artwork.poster,
            value.meta.description,
            value.link,
            artwork.background,
            value.meta.genres,
            value.meta,
            value.type,
            value.subtype,
            null
        );
    }
}

test("stremio-sport5.zip is loaded and mapped as series subtype s", () => {
    assert.ok(URL_ZIP_FILES.includes("stremio-sport5.zip"));
    assert.ok(zipFilesToLoad().includes("stremio-sport5.zip"));
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-sport5"], { subtype: "s", type: "series" });

    const mapped = applyZipSubtype({ id: SERIES_ID, subtype: "series" }, "stremio-sport5");
    assert.equal(mapped.subtype, "s");
    assert.equal(applyZipSubtype({ id: SERIES_ID }, "stremio-sport5").type, "series");
});

test("Sport5VOD is exposed in the manifest and filtered by subtype s", () => {
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.match(addonSource, /id:\s*"Sport5VOD"/);
    assert.match(addonSource, /name:\s*"תוכניות ספורט 5"/);
    assert.match(addonSource, /id == "Sport5VOD"[\s\S]*?seriesSubtype = "s"/);

    const list = new srList();
    loadZip(list, "stremio-sport5", sport5Zip());
    list.addItemByDetails(
        "il_mako_1",
        "ערוץ 12",
        "https://example.com/mako.jpg",
        "",
        null,
        "https://example.com/mako.jpg",
        [],
        { description: "", genres: [], name: "ערוץ 12" },
        "series",
        "m",
        null
    );

    const metas = list.getMetasBySubtype("s");
    assert.deepEqual(metas.map((meta) => meta.id), [SERIES_ID]);
    assert.equal(metas[0].name, "חדש על המדף");
    assert.equal(list.getMetasBySubtype("m").some((meta) => meta.id === SERIES_ID), false);
});

test("Supabase sport5 rows map to subtype s", () => {
    const [series] = databaseManager.transformSeriesData([{
        id: SERIES_ID,
        name: "חדש על המדף",
        scraper: "sport5",
        subtype: "sport5",
        type: "series",
        poster: "https://example.com/sport5.jpg",
        genres: ["NBA"],
        videos: []
    }]);
    assert.equal(series.subtype, "s");
    assert.equal(series.type, "series");
});

test("Sport 5 episode streams stay the stored direct HLS URL", async () => {
    assert.equal(usesOnDemandStreams(VIDEO_ID), false);
    assert.equal(VIDEO_ID.startsWith("il_mako_"), false);
    assert.equal(VIDEO_ID.startsWith("il_kan_"), false);

    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    const handler = addonSource.match(/builder\.defineStreamHandler[\s\S]*?return Promise\.resolve\(\{ streams: streams \}\);/);
    assert.ok(handler, "expected defineStreamHandler in addon.js");
    assert.match(handler[0], /id\.startsWith\("il_mako_"\)/);
    assert.match(handler[0], /usesOnDemandStreams\(id\)/);
    assert.match(handler[0], /listSeries\.getStreamsById\(id\)/);
    assert.doesNotMatch(handler[0], /il_sport5_/);
    assert.doesNotMatch(handler[0], /resolveMakoStreams\(id\).*sport5|sport5.*resolveMakoStreams/);

    const list = new srList();
    loadZip(list, "stremio-sport5", sport5Zip());
    const streams = await list.getStreamsById(VIDEO_ID);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].url, SPORT5_HLS);
    assert.match(streams[0].url, /\.m3u8$/);
    assert.doesNotMatch(streams[0].url, /hdnea=|token=|play\/mako/);
});
