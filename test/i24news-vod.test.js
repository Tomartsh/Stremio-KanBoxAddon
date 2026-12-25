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
const { filterByGenre } = require("../classes/catalogOrder");
const { LIVE_CHANNELS } = require("../classes/liveChannels");

const I24_HLS = "https://i24israel.vod.immergo.tv/i24israel/transcoded/df41e705-d7f1-4613-9786-3eefad1bf7ef/hls/master.m3u8";
const SERIES_ID = "il_i24news_he_69dd53db08729d93535c6f66";
const VIDEO_ID = "il_i24news_he_69dd53db08729d93535c6f66:6b0f3a22b91203b68d223011";
const EN_SERIES_ID = "il_i24news_en_69dd53d108729d93535c6f24";
const EN_VIDEO_ID = "il_i24news_en_69dd53d108729d93535c6f24:6b156a46699ca4c46f333885";

function i24Zip() {
    return {
        timestamp: "2026-12-25T07:14:20.594Z",
        data: {
            [SERIES_ID]: {
                id: SERIES_ID,
                name: "7 נדב אלימלך",
                link: "https://video.i24news.tv/serie/69dd53db08729d93535c6f66",
                type: "series",
                subtype: "i",
                language: "he",
                meta: {
                    id: SERIES_ID,
                    type: "series",
                    name: "7 נדב אלימלך",
                    poster: "https://i24israel-aws.vod.immergo.tv/uploaded/99709729-fac9-45aa-ba65-0775dbe45193.jpeg",
                    background: "https://i24israel-aws.vod.immergo.tv/uploaded/99709729-fac9-45aa-ba65-0775dbe45193.jpeg",
                    description: "נדב אלימלך",
                    genres: ["i24NEWS", "Hebrew", "עברית"],
                    videos: [{
                        id: VIDEO_ID,
                        name: "7 נוה דרומי 01-12-26",
                        season: 1,
                        episode: 1,
                        description: "",
                        thumbnail: "https://i24israel.vod.immergo.tv/i24israel/api-uploaded/WILDMOKA_71592608839.jpg",
                        episodeLink: "https://video.i24news.tv/serie/69dd53db08729d93535c6f66",
                        streams: [{ url: I24_HLS, name: "7 נוה דרומי 01-12-26" }]
                    }]
                }
            },
            [EN_SERIES_ID]: {
                id: EN_SERIES_ID,
                name: "Global Eye",
                link: "https://video.i24news.tv/serie/69dd53d108729d93535c6f24",
                type: "series",
                subtype: "i",
                language: "en",
                meta: {
                    id: EN_SERIES_ID,
                    type: "series",
                    name: "Global Eye",
                    poster: "https://i24israel-aws.vod.immergo.tv/uploaded/english.jpeg",
                    background: "https://i24israel-aws.vod.immergo.tv/uploaded/english.jpeg",
                    description: "",
                    genres: ["i24NEWS", "English"],
                    videos: [{
                        id: EN_VIDEO_ID,
                        name: "Global Eye episode",
                        season: 1,
                        episode: 1,
                        description: "",
                        thumbnail: "https://i24israel.vod.immergo.tv/i24israel/api-uploaded/english.jpg",
                        episodeLink: "https://video.i24news.tv/serie/69dd53d108729d93535c6f24",
                        streams: [{
                            url: "https://i24israel.vod.immergo.tv/i24israel/transcoded/dc3a3b0f-da12-4022-b5be-634f3ebcbbed/hls/master.m3u8",
                            name: "Global Eye episode"
                        }]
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

test("stremio-i24news.zip is loaded and mapped as series subtype i", () => {
    assert.ok(URL_ZIP_FILES.includes("stremio-i24news.zip"));
    assert.ok(zipFilesToLoad().includes("stremio-i24news.zip"));
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-i24news"], { subtype: "i", type: "series" });

    const mapped = applyZipSubtype({ id: SERIES_ID, subtype: "series" }, "stremio-i24news");
    assert.equal(mapped.subtype, "i");
    assert.equal(applyZipSubtype({ id: SERIES_ID }, "stremio-i24news").type, "series");
});

test("i24NewsVOD is exposed in the manifest and filtered by subtype i", () => {
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.match(addonSource, /id:\s*"i24NewsVOD"/);
    assert.match(addonSource, /name:\s*"i24NEWS"/);
    assert.match(addonSource, /id == "i24NewsVOD"[\s\S]*?seriesSubtype = "i"/);
    assert.match(addonSource, /id:\s*"i24NewsVOD"[\s\S]*?options:\s*\["Hebrew", "English", "French", "Arabic"\]/);
    assert.doesNotMatch(addonSource, /Channel14VOD|14VOD|stremio-channel14|stremio-14tv/);

    const list = new srList();
    loadZip(list, "stremio-i24news", i24Zip());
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

    const metas = list.getMetasBySubtype("i");
    assert.deepEqual(metas.map((meta) => meta.id).sort(), [EN_SERIES_ID, SERIES_ID].sort());
    assert.equal(metas.find((meta) => meta.id === SERIES_ID).name, "7 נדב אלימלך");
    assert.equal(list.getMetasBySubtype("m").some((meta) => meta.id === SERIES_ID), false);
    assert.equal(list.getMetasBySubtype("s").some((meta) => meta.id === SERIES_ID), false);
});

test("i24NEWS catalog genre filter keeps one language", () => {
    const list = new srList();
    loadZip(list, "stremio-i24news", i24Zip());
    const metas = list.getMetasBySubtype("i");
    assert.deepEqual(filterByGenre(metas, "Hebrew").map((meta) => meta.id), [SERIES_ID]);
    assert.deepEqual(filterByGenre(metas, "English").map((meta) => meta.id), [EN_SERIES_ID]);
    assert.deepEqual(filterByGenre(metas, "French").map((meta) => meta.id), []);
});

test("i24NEWS series meta includes episodes from the ZIP export", async () => {
    const list = new srList();
    loadZip(list, "stremio-i24news", i24Zip());
    const meta = await list.getMetaById(SERIES_ID);
    assert.equal(meta.id, SERIES_ID);
    assert.equal(meta.type, "series");
    assert.equal(meta.subtype, "i");
    assert.equal(meta.name, "7 נדב אלימלך");
    assert.ok(Array.isArray(meta.videos));
    assert.equal(meta.videos.length, 1);
    assert.equal(meta.videos[0].id, VIDEO_ID);
    assert.equal(meta.videos[0].streams[0].url, I24_HLS);
});

test("Supabase i24news rows map to subtype i", () => {
    const [series] = databaseManager.transformSeriesData([{
        id: SERIES_ID,
        name: "7 נדב אלימלך",
        scraper: "i24news",
        subtype: "i24news",
        type: "series",
        poster: "https://example.com/i24news.jpg",
        genres: ["i24NEWS", "Hebrew", "עברית"],
        videos: []
    }]);
    assert.equal(series.subtype, "i");
    assert.equal(series.type, "series");
});

test("i24NEWS episode streams stay the stored direct HLS URL", async () => {
    assert.equal(usesOnDemandStreams(VIDEO_ID), false);
    assert.equal(VIDEO_ID.startsWith("il_mako_"), false);
    assert.equal(VIDEO_ID.startsWith("il_kan_"), false);

    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    const handler = addonSource.match(/builder\.defineStreamHandler[\s\S]*?return Promise\.resolve\(\{ streams: streams \}\);/);
    assert.ok(handler, "expected defineStreamHandler in addon.js");
    assert.match(handler[0], /id\.startsWith\("il_mako_"\)/);
    assert.match(handler[0], /usesOnDemandStreams\(id\)/);
    assert.match(handler[0], /listSeries\.getStreamsById\(id\)/);
    assert.doesNotMatch(handler[0], /il_i24news_/);
    assert.doesNotMatch(handler[0], /resolveMakoStreams\(id\).*i24news|i24news.*resolveMakoStreams/);

    const list = new srList();
    loadZip(list, "stremio-i24news", i24Zip());
    const streams = await list.getStreamsById(VIDEO_ID);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].url, I24_HLS);
    assert.match(streams[0].url, /\.m3u8$/);
    assert.doesNotMatch(streams[0].url, /hdnea=|token=|play\/mako/);
});

test("Channel 14 live stays in the live catalog and Channel 14 VOD is not added", () => {
    assert.ok(LIVE_CHANNELS.some((channel) => channel.id === "il_14TV_01"));
    assert.equal(URL_ZIP_FILES.includes("stremio-channel14.zip"), false);
    assert.equal(URL_ZIP_FILES.includes("stremio-14tv.zip"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(ZIP_SUBTYPE_MAP, "stremio-channel14"), false);
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.doesNotMatch(addonSource, /Channel14VOD|id:\s*"14VOD"/);
});
