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
const {
    podcastSubtypesForCatalog,
    usesOnDemandStreams
} = require("../classes/podcastCatalogs");
const { LIVE_CHANNELS } = require("../classes/liveChannels");

const SERIES_ID = "il_kan_podcasts_1112902";
const VIDEO_ID = "il_kan_podcasts_1112902:1:8";
const KIDS_MP3 = "https://traffic.omny.fm/d/clips/23f697a0-7e6a-4e96-a223-a82c00962b12/c690517a-3b49-4f20-87da-b4ef00c756eb/486e8e53-7c8d-4b02-943b-b52600b27cc8/audio.mp3?DIST=KAN";
const SECOND_SERIES_ID = "il_kan_podcasts_8522";
const SECOND_VIDEO_ID = "il_kan_podcasts_8522:1:1";
const SECOND_MP3 = "https://traffic.omny.fm/d/clips/23f697a0-7e6a-4e96-a223-a82c00962b12/c690517a-3b49-4f20-87da-b4ef00c756eb/15f1f37e-78af-4ce4-88d6-b51100ab09b9/audio.mp3";
const ADULT_SERIES_ID = "il_kan_podcasts_8171";

function kidsPodcastsZip() {
    return {
        timestamp: "2026-12-25T14:45:07.377Z",
        data: {
            [SERIES_ID]: {
                id: SERIES_ID,
                name: "כראמל - מאחורי הקסם",
                link: "https://www.kan.org.il/content/kan/podcasts/p-1112902/",
                type: "Podcasts",
                subtype: "h",
                meta: {
                    id: SERIES_ID,
                    type: "Podcasts",
                    name: "כראמל - מאחורי הקסם",
                    poster: "https://www.kankids.org.il/media/022oirrp/500x500_cramel.jpg",
                    background: "https://www.kankids.org.il/media/022oirrp/500x500_cramel.jpg",
                    description: "כראמל",
                    genres: [],
                    videos: [{
                        id: VIDEO_ID,
                        name: "פרק 8: איך הופכים לחתול מדבר? | כראמל",
                        season: 1,
                        episode: 8,
                        description: "",
                        thumbnail: "https://www.kankids.org.il/media/022oirrp/500x500_cramel.jpg",
                        episodeLink: "https://www.kan.org.il/content/kan/podcasts/p-1112902/1132015/",
                        streams: [{ url: KIDS_MP3, name: "פרק 8: איך הופכים לחתול מדבר? | כראמל" }]
                    }]
                }
            },
            [SECOND_SERIES_ID]: {
                id: SECOND_SERIES_ID,
                name: "הבית של יעל",
                link: "https://www.kan.org.il/content/kan/podcasts/p-8522/",
                type: "Podcasts",
                subtype: "series",
                meta: {
                    id: SECOND_SERIES_ID,
                    type: "Podcasts",
                    name: "הבית של יעל",
                    poster: "https://www.kankids.org.il/media/yael.jpg",
                    background: "https://www.kankids.org.il/media/yael.jpg",
                    description: "",
                    genres: [],
                    videos: [{
                        id: SECOND_VIDEO_ID,
                        name: "פרק 1",
                        season: 1,
                        episode: 1,
                        description: "",
                        thumbnail: "",
                        episodeLink: "https://www.kan.org.il/content/kan/podcasts/p-8522/1/",
                        streams: [{ url: SECOND_MP3, name: "פרק 1" }]
                    }]
                }
            }
        }
    };
}

function leftoverAdultZip() {
    return {
        timestamp: "2026-12-23T09:47:33.397Z",
        data: {
            [SERIES_ID]: {
                id: SERIES_ID,
                name: "כראמל - מאחורי הקסם",
                link: "https://www.kan.org.il/content/kan/podcasts/p-1112902/",
                type: "Podcasts",
                subtype: "h",
                meta: {
                    id: SERIES_ID,
                    type: "Podcasts",
                    name: "כראמל - מאחורי הקסם",
                    poster: "https://www.kankids.org.il/media/old.jpg",
                    background: "https://www.kankids.org.il/media/old.jpg",
                    description: "ישן",
                    genres: [],
                    videos: [{
                        id: VIDEO_ID,
                        name: "פרק ישן",
                        season: 1,
                        episode: 8,
                        description: "",
                        thumbnail: "",
                        episodeLink: "https://www.kan.org.il/content/kan/podcasts/p-1112902/1132015/",
                        streams: []
                    }]
                }
            },
            [ADULT_SERIES_ID]: {
                id: ADULT_SERIES_ID,
                name: "המעבדה",
                link: "https://www.kan.org.il/content/kan/podcasts/p-8171/",
                type: "Podcasts",
                subtype: "p",
                meta: {
                    id: ADULT_SERIES_ID,
                    type: "Podcasts",
                    name: "המעבדה",
                    poster: "https://www.kan.org.il/media/lab.jpg",
                    background: "https://www.kan.org.il/media/lab.jpg",
                    description: "",
                    genres: [],
                    videos: []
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

test("stremio-kankidspodcasts.zip is loaded and mapped as Podcasts subtype h", () => {
    assert.ok(URL_ZIP_FILES.includes("stremio-kankidspodcasts.zip"));
    assert.ok(zipFilesToLoad().includes("stremio-kankidspodcasts.zip"));
    assert.ok(URL_ZIP_FILES.indexOf("stremio-kankidspodcasts.zip") > URL_ZIP_FILES.indexOf("stremio-kanpodcasts.zip"));
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-kankidspodcasts"], { subtype: "h", type: "Podcasts" });

    const mapped = applyZipSubtype({ id: SERIES_ID, subtype: "series" }, "stremio-kankidspodcasts");
    assert.equal(mapped.subtype, "h");
    assert.equal(applyZipSubtype({ id: SERIES_ID }, "stremio-kankidspodcasts").type, "Podcasts");
    assert.equal(applyZipSubtype({ id: SERIES_ID, subtype: "p", type: "Podcasts" }, "stremio-kankidspodcasts").subtype, "h");
});

test("KanKidsPods is exposed in the manifest and filtered by subtype h", () => {
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.match(addonSource, /id:\s*"KanKidsPods"/);
    assert.match(addonSource, /name:\s*"הסכתים לילדים"/);
    assert.match(addonSource, /id:\s*"KanPodcasts"/);
    assert.match(addonSource, /id:\s*"i24NewsVOD"/);
    assert.match(addonSource, /id:\s*"ch9VOD"/);
    assert.match(addonSource, /id:\s*"TV_Broadcast"/);
    assert.doesNotMatch(addonSource, /Channel14VOD|14VOD|stremio-channel14|stremio-14tv/);
    assert.deepEqual(podcastSubtypesForCatalog("KanKidsPods"), ["h"]);

    const list = new srList();
    loadZip(list, "stremio-kankidspodcasts", kidsPodcastsZip());
    list.addItemByDetails(
        ADULT_SERIES_ID,
        "המעבדה",
        "https://example.com/lab.jpg",
        "",
        null,
        "https://example.com/lab.jpg",
        [],
        { description: "", genres: [], name: "המעבדה" },
        "Podcasts",
        "p",
        null
    );

    const kids = list.getMetasBySubtypes(podcastSubtypesForCatalog("KanKidsPods"));
    assert.deepEqual(kids.map((meta) => meta.id).sort(), [SECOND_SERIES_ID, SERIES_ID].sort());
    assert.equal(kids.find((meta) => meta.id === SERIES_ID).name, "כראמל - מאחורי הקסם");
    assert.equal(list.getMetasBySubtypes(podcastSubtypesForCatalog("KanPodcasts")).some((meta) => meta.id === SERIES_ID), false);
    assert.equal(list.getMetasBySubtype("k").some((meta) => meta.id === SERIES_ID), false);
});

test("the dedicated kids ZIP overwrites leftover h series from an older kanpodcasts ZIP", async () => {
    const list = new srList();
    loadZip(list, "stremio-kanpodcasts", leftoverAdultZip());
    loadZip(list, "stremio-kankidspodcasts", kidsPodcastsZip());

    const kids = list.getMetasBySubtypes(podcastSubtypesForCatalog("KanKidsPods"));
    assert.deepEqual(kids.map((meta) => meta.id).sort(), [SECOND_SERIES_ID, SERIES_ID].sort());
    assert.deepEqual(list.getMetasBySubtypes(podcastSubtypesForCatalog("KanPodcasts")).map((meta) => meta.id), [ADULT_SERIES_ID]);

    const meta = await list.getMetaById(SERIES_ID);
    assert.equal(meta.videos[0].streams[0].url, KIDS_MP3);
});

test("Kan Kids Podcasts series meta includes episodes from the ZIP export", async () => {
    const list = new srList();
    loadZip(list, "stremio-kankidspodcasts", kidsPodcastsZip());
    const meta = await list.getMetaById(SERIES_ID);
    assert.equal(meta.id, SERIES_ID);
    assert.equal(meta.type, "Podcasts");
    assert.equal(meta.subtype, "h");
    assert.equal(meta.name, "כראמל - מאחורי הקסם");
    assert.ok(Array.isArray(meta.videos));
    assert.equal(meta.videos.length, 1);
    assert.equal(meta.videos[0].id, VIDEO_ID);
    assert.equal(meta.videos[0].streams[0].url, KIDS_MP3);
});

test("Supabase kankidspodcasts rows map to subtype h", () => {
    const [series] = databaseManager.transformSeriesData([{
        id: SERIES_ID,
        name: "כראמל - מאחורי הקסם",
        scraper: "kankidspodcasts",
        subtype: "kankidspodcasts",
        type: "Podcasts",
        poster: "https://example.com/kids.jpg",
        genres: [],
        videos: []
    }]);
    assert.equal(series.subtype, "h");
    assert.equal(series.type, "Podcasts");

    const [alias] = databaseManager.transformSeriesData([{
        id: SERIES_ID,
        name: "כראמל - מאחורי הקסם",
        scraper: "kanKidsPodcasts",
        subtype: "h",
        type: "Podcasts",
        poster: "https://example.com/kids.jpg",
        genres: [],
        videos: []
    }]);
    assert.equal(alias.subtype, "h");
});

test("Kan Kids Podcasts episode streams stay the stored direct MP3 URL", async () => {
    assert.equal(usesOnDemandStreams(VIDEO_ID), true);
    assert.equal(VIDEO_ID.startsWith("il_mako_"), false);

    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    const handler = addonSource.match(/builder\.defineStreamHandler[\s\S]*?return Promise\.resolve\(\{ streams: streams \}\);/);
    assert.ok(handler, "expected defineStreamHandler in addon.js");
    assert.match(handler[0], /id\.startsWith\("il_mako_"\)/);
    assert.match(handler[0], /usesOnDemandStreams\(id\)/);
    assert.match(handler[0], /listSeries\.getStreamsById\(id\)/);
    assert.match(handler[0], /stored && stored\.length > 0/);
    assert.doesNotMatch(handler[0], /resolveMakoStreams\(id\).*kan_podcasts|kan_podcasts.*resolveMakoStreams/);

    const list = new srList();
    loadZip(list, "stremio-kankidspodcasts", kidsPodcastsZip());
    const streams = await list.getStreamsById(VIDEO_ID);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].url, KIDS_MP3);
    assert.match(streams[0].url, /\.mp3(\?|$)/);
    assert.doesNotMatch(streams[0].url, /hdnea=|token=|play\/mako|\.m3u8/);
});

test("Channel 14 live stays in the live catalog and Channel 14 VOD is not added", () => {
    assert.ok(LIVE_CHANNELS.some((channel) => channel.id === "il_14TV_01"));
    assert.equal(URL_ZIP_FILES.includes("stremio-channel14.zip"), false);
    assert.equal(URL_ZIP_FILES.includes("stremio-14tv.zip"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(ZIP_SUBTYPE_MAP, "stremio-channel14"), false);
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.doesNotMatch(addonSource, /Channel14VOD|id:\s*"14VOD"/);
});
