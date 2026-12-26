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
const { isLiveChannelId } = require("../classes/liveStreamResolver");
const { LIVE_CHANNELS } = require("../classes/liveChannels");

const SPORT1_HLS = "https://armageddon-media-proxy.walla.cloud/walla/destination/3629362/hls/1280x720/index.m3u8";
const SPORT1_MP4 = "https://armageddon-media-proxy-sport1.walla.cloud/sandbox/30014/original-video.mp4";
const SPORT1_POSTER = "https://sport1images.maariv.co.il/image/upload/f_auto,fl_lossy,c_thumb,g_north,w_1280,h_720/1051857";
const SERIES_ID = "il_sport1_1197";
const VIDEO_ID = "il_sport1_1197:2031111";
const MP4_SERIES_ID = "il_sport1_1155";
const MP4_VIDEO_ID = "il_sport1_1155:2029711";

function sport1Zip() {
    return {
        timestamp: "2026-12-25T20:44:00.000Z",
        data: {
            [SERIES_ID]: {
                id: SERIES_ID,
                name: "ליגת העל",
                link: "https://sport1.maariv.co.il/vod/ligat-haal/",
                type: "series",
                subtype: "1",
                meta: {
                    id: SERIES_ID,
                    type: "series",
                    name: "ליגת העל",
                    poster: SPORT1_POSTER,
                    background: SPORT1_POSTER,
                    description: "",
                    genres: ["ספורט 1", "כדורגל", "ליגת העל"],
                    videos: [{
                        id: VIDEO_ID,
                        name: "כריסטיאנו רונאלדו במדי אל נאסר",
                        season: 1,
                        episode: 1,
                        description: "",
                        thumbnail: SPORT1_POSTER,
                        episodeLink: "https://sport1.maariv.co.il/video/2031111/",
                        streams: [{ url: SPORT1_HLS, name: "כריסטיאנו רונאלדו במדי אל נאסר" }]
                    }]
                }
            },
            [MP4_SERIES_ID]: {
                id: MP4_SERIES_ID,
                name: "כדורגל עולמי",
                link: "https://sport1.maariv.co.il/vod/world-soccer/",
                type: "series",
                subtype: "1",
                meta: {
                    id: MP4_SERIES_ID,
                    type: "series",
                    name: "כדורגל עולמי",
                    poster: SPORT1_POSTER,
                    background: SPORT1_POSTER,
                    description: "",
                    genres: ["ספורט 1", "כדורגל עולמי"],
                    videos: [{
                        id: MP4_VIDEO_ID,
                        name: "תקציר המשחק",
                        season: 1,
                        episode: 1,
                        description: "",
                        thumbnail: SPORT1_POSTER,
                        episodeLink: "https://sport1.maariv.co.il/video/2029711/",
                        streams: [{ url: SPORT1_MP4, name: "תקציר המשחק" }]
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

test("stremio-sport1.zip is loaded and mapped as series subtype 1", () => {
    assert.ok(URL_ZIP_FILES.includes("stremio-sport1.zip"));
    assert.ok(zipFilesToLoad().includes("stremio-sport1.zip"));
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-sport1"], { subtype: "1", type: "series" });

    const mapped = applyZipSubtype({ id: SERIES_ID, subtype: "series" }, "stremio-sport1");
    assert.equal(mapped.subtype, "1");
    assert.equal(applyZipSubtype({ id: SERIES_ID }, "stremio-sport1").type, "series");
});

test("Sport1VOD is exposed in the manifest and filtered by subtype 1", () => {
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.match(addonSource, /id:\s*"Sport1VOD"/);
    assert.match(addonSource, /name:\s*"תוכניות ספורט 1"/);
    assert.match(addonSource, /id == "Sport1VOD"[\s\S]*?seriesSubtype = "1"/);
    assert.match(addonSource, /id:\s*"Sport1VOD"[\s\S]*?\{name:\s*"genre", isRequired:\s*false\}/);
    assert.match(addonSource, /id:\s*"Sport5VOD"/);
    assert.match(addonSource, /id:\s*"i24NewsVOD"/);
    assert.match(addonSource, /id:\s*"ch9VOD"/);
    assert.match(addonSource, /id:\s*"KanKidsPods"/);
    assert.match(addonSource, /id:\s*"TV_Broadcast"/);
    assert.doesNotMatch(addonSource, /Channel14VOD|14VOD|stremio-channel14|stremio-14tv/);

    const list = new srList();
    loadZip(list, "stremio-sport1", sport1Zip());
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
    list.addItemByDetails(
        "il_sport5_147",
        "חדש על המדף",
        "https://example.com/sport5.jpg",
        "",
        null,
        "https://example.com/sport5.jpg",
        ["NBA"],
        { description: "", genres: ["NBA"], name: "חדש על המדף" },
        "series",
        "s",
        null
    );

    const metas = list.getMetasBySubtype("1");
    assert.deepEqual(metas.map((meta) => meta.id).sort(), [MP4_SERIES_ID, SERIES_ID].sort());
    assert.equal(metas.find((meta) => meta.id === SERIES_ID).name, "ליגת העל");
    assert.equal(list.getMetasBySubtype("m").some((meta) => meta.id === SERIES_ID), false);
    assert.equal(list.getMetasBySubtype("s").some((meta) => meta.id === SERIES_ID), false);
    assert.equal(list.getMetasBySubtype("i").some((meta) => meta.id === SERIES_ID), false);
    assert.equal(list.getMetasBySubtype("9").some((meta) => meta.id === SERIES_ID), false);
    assert.equal(list.getMetasBySubtype("s").some((meta) => meta.id === "il_sport5_147"), true);
});

test("Sport 1 catalog genre filter keeps one published genre", () => {
    const list = new srList();
    loadZip(list, "stremio-sport1", sport1Zip());
    const metas = list.getMetasBySubtype("1");
    assert.deepEqual(filterByGenre(metas, "ספורט 1").map((meta) => meta.id).sort(), [MP4_SERIES_ID, SERIES_ID].sort());
    assert.deepEqual(filterByGenre(metas, "ליגת העל").map((meta) => meta.id), [SERIES_ID]);
    assert.deepEqual(filterByGenre(metas, "כדורגל עולמי").map((meta) => meta.id), [MP4_SERIES_ID]);
    assert.deepEqual(filterByGenre(metas, "NBA").map((meta) => meta.id), []);
});

test("Sport 1 series meta includes episodes from the ZIP export", async () => {
    const list = new srList();
    loadZip(list, "stremio-sport1", sport1Zip());
    const meta = await list.getMetaById(SERIES_ID);
    assert.equal(meta.id, SERIES_ID);
    assert.equal(meta.type, "series");
    assert.equal(meta.subtype, "1");
    assert.equal(meta.name, "ליגת העל");
    assert.ok(Array.isArray(meta.videos));
    assert.equal(meta.videos.length, 1);
    assert.equal(meta.videos[0].id, VIDEO_ID);
    assert.equal(meta.videos[0].streams[0].url, SPORT1_HLS);

    const mp4Meta = await list.getMetaById(MP4_SERIES_ID);
    assert.equal(mp4Meta.id, MP4_SERIES_ID);
    assert.equal(mp4Meta.subtype, "1");
    assert.equal(mp4Meta.videos[0].id, MP4_VIDEO_ID);
    assert.equal(mp4Meta.videos[0].streams[0].url, SPORT1_MP4);
});

test("Supabase sport1 rows map to subtype 1", () => {
    const [series] = databaseManager.transformSeriesData([{
        id: SERIES_ID,
        name: "ליגת העל",
        scraper: "sport1",
        subtype: "sport1",
        type: "series",
        poster: SPORT1_POSTER,
        genres: ["ספורט 1", "ליגת העל"],
        videos: []
    }]);
    assert.equal(series.subtype, "1");
    assert.equal(series.type, "series");

    const [sport5] = databaseManager.transformSeriesData([{
        id: "il_sport5_147",
        name: "חדש על המדף",
        scraper: "sport5",
        subtype: "sport5",
        type: "series",
        poster: "https://example.com/sport5.jpg",
        genres: ["NBA"],
        videos: []
    }]);
    assert.equal(sport5.subtype, "s");
});

test("Sport 1 episode streams stay the stored direct HLS or MP4 URL", async () => {
    assert.equal(usesOnDemandStreams(VIDEO_ID), false);
    assert.equal(usesOnDemandStreams(MP4_VIDEO_ID), false);
    assert.equal(VIDEO_ID.startsWith("il_mako_"), false);
    assert.equal(VIDEO_ID.startsWith("il_kan_"), false);
    assert.equal(isLiveChannelId(VIDEO_ID), false);
    assert.equal(isLiveChannelId(SERIES_ID), false);

    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    const handler = addonSource.match(/builder\.defineStreamHandler[\s\S]*?return Promise\.resolve\(\{ streams: streams \}\);/);
    assert.ok(handler, "expected defineStreamHandler in addon.js");
    assert.match(handler[0], /id\.startsWith\("il_mako_"\)/);
    assert.match(handler[0], /usesOnDemandStreams\(id\)/);
    assert.match(handler[0], /listSeries\.getStreamsById\(id\)/);
    assert.doesNotMatch(handler[0], /il_sport1_/);
    assert.doesNotMatch(handler[0], /resolveMakoStreams\(id\).*sport1|sport1.*resolveMakoStreams/);
    assert.doesNotMatch(handler[0], /dal\.walla|walla\.co\.il/);

    const list = new srList();
    loadZip(list, "stremio-sport1", sport1Zip());

    const hlsStreams = await list.getStreamsById(VIDEO_ID);
    assert.equal(hlsStreams.length, 1);
    assert.equal(hlsStreams[0].url, SPORT1_HLS);
    assert.match(hlsStreams[0].url, /\.m3u8$/);
    assert.doesNotMatch(hlsStreams[0].url, /hdnea=|token=|play\/mako/);

    const mp4Streams = await list.getStreamsById(MP4_VIDEO_ID);
    assert.equal(mp4Streams.length, 1);
    assert.equal(mp4Streams[0].url, SPORT1_MP4);
    assert.match(mp4Streams[0].url, /\.mp4$/);
    assert.doesNotMatch(mp4Streams[0].url, /hdnea=|token=|play\/mako/);
});

test("existing catalogs stay in place after Sport 1 is added", () => {
    assert.ok(URL_ZIP_FILES.includes("stremio-sport5.zip"));
    assert.ok(URL_ZIP_FILES.includes("stremio-i24news.zip"));
    assert.ok(URL_ZIP_FILES.includes("stremio-ch9.zip"));
    assert.ok(URL_ZIP_FILES.includes("stremio-kankidspodcasts.zip"));
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-sport5"], { subtype: "s", type: "series" });
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-i24news"], { subtype: "i", type: "series" });
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-ch9"], { subtype: "9", type: "series" });
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-kankidspodcasts"], { subtype: "h", type: "Podcasts" });
    assert.ok(LIVE_CHANNELS.some((channel) => channel.id === "il_14TV_01"));
    assert.ok(LIVE_CHANNELS.some((channel) => channel.id === "il_sport5_studio_01"));
    assert.equal(URL_ZIP_FILES.includes("stremio-channel14.zip"), false);
});
