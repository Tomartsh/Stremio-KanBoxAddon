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

const CH9_HLS = "https://channel9.vod.immergo.tv/channel9/transcoded/5a847046-a6e9-454f-9aa5-dcf0a3ba5f77/hls/master.m3u8";
const SERIES_ID = "il_ch9_6883c622221644481f981eeb";
const VIDEO_ID = "il_ch9_6883c622221644481f981eeb:6883e558f2ced34566acce39";
const DETECTIVE_SERIES_ID = "il_ch9_6a7e5a409edb694e6d348660";
const DETECTIVE_VIDEO_ID = "il_ch9_6a7e5a409edb694e6d348660:6a7f4ee714c9a0beb8f0eeba";
const LOVE_SERIES_ID = "il_ch9_6a763c9236409bd333d01762";
const LOVE_VIDEO_ID = "il_ch9_6a763c9236409bd333d01762:6a77ed222760d1118e620656";

function ch9Zip() {
    return {
        timestamp: "2026-12-25T07:35:23.969Z",
        data: {
            [SERIES_ID]: {
                id: SERIES_ID,
                name: "Война и Мир",
                link: "https://stream.9tv.co.il/serie/6883c622221644481f981eeb",
                type: "series",
                subtype: "9",
                meta: {
                    id: SERIES_ID,
                    type: "series",
                    name: "Война и Мир",
                    poster: "https://channel9.vod.immergo.tv/channel9/uploaded/0d85ef9d-3f66-48d8-a0d4-2e9f30a5a397.png",
                    background: "https://channel9.vod.immergo.tv/channel9/uploaded/0d85ef9d-3f66-48d8-a0d4-2e9f30a5a397.png",
                    description: "Аналитика и главные события недели — в Израиле и за его пределами.",
                    genres: ["9 канал"],
                    videos: [{
                        id: VIDEO_ID,
                        name: "Насколько Иран близок к бомбе Теракт в США - Смерть сионистам! ВОЙНА И МИР. ИЗРАИЛЬ 6 июня 20 00",
                        season: 1,
                        episode: 1,
                        description: "",
                        thumbnail: "https://channel9.vod.immergo.tv/channel9/uploaded/ec764860-b784-43bd-9782-870682f968cd.jpeg",
                        episodeLink: "https://stream.9tv.co.il/vod/6883e558f2ced34566acce39",
                        streams: [{ url: CH9_HLS, name: "Насколько Иран близок к бомбе Теракт в США - Смерть сионистам! ВОЙНА И МИР. ИЗРАИЛЬ 6 июня 20 00" }]
                    }]
                }
            },
            [DETECTIVE_SERIES_ID]: {
                id: DETECTIVE_SERIES_ID,
                name: "Граница времени",
                link: "https://stream.9tv.co.il/serie/6a7e5a409edb694e6d348660",
                type: "series",
                subtype: "9",
                meta: {
                    id: DETECTIVE_SERIES_ID,
                    type: "series",
                    name: "Граница времени",
                    poster: "https://channel9.vod.immergo.tv/channel9/uploaded/7e184075-a9bb-46c9-93f6-b5a93b45b7dd.jpeg",
                    background: "https://channel9.vod.immergo.tv/channel9/uploaded/7e184075-a9bb-46c9-93f6-b5a93b45b7dd.jpeg",
                    description: "Фантастический детектив о преступниках, которые уходят в прошлое.",
                    genres: ["9 канал", "Детективы и мистика"],
                    videos: [{
                        id: DETECTIVE_VIDEO_ID,
                        name: "Граница времени — серия 1 — Ювелир",
                        season: 1,
                        episode: 1,
                        description: "",
                        thumbnail: "https://channel9.vod.immergo.tv/channel9/transcoded/0a04395a-0e2b-4039-98de-55de7dd7268b/poster.jpg",
                        episodeLink: "https://stream.9tv.co.il/vod/6a7f4ee714c9a0beb8f0eeba",
                        streams: [{
                            url: "https://channel9.vod.immergo.tv/channel9/transcoded/0a04395a-0e2b-4039-98de-55de7dd7268b/hls/master.m3u8",
                            name: "Граница времени — серия 1 — Ювелир"
                        }]
                    }]
                }
            },
            [LOVE_SERIES_ID]: {
                id: LOVE_SERIES_ID,
                name: "Курортный роман",
                link: "https://stream.9tv.co.il/serie/6a763c9236409bd333d01762",
                type: "series",
                subtype: "9",
                meta: {
                    id: LOVE_SERIES_ID,
                    type: "series",
                    name: "Курортный роман",
                    poster: "https://channel9.vod.immergo.tv/channel9/uploaded/2e0ce993-292b-47b3-8269-fc179f2ae3e0.jpeg",
                    background: "https://channel9.vod.immergo.tv/channel9/uploaded/2e0ce993-292b-47b3-8269-fc179f2ae3e0.jpeg",
                    description: "Романтическая комедия о трёх подругах, отпуске и чувствах, которые меняют планы.",
                    genres: ["9 канал", "Истории про любовь"],
                    videos: [{
                        id: LOVE_VIDEO_ID,
                        name: "Курортный роман — сезон 2, серия 1 — Знакомство по интернету",
                        season: 2,
                        episode: 1,
                        description: "",
                        thumbnail: "https://channel9.vod.immergo.tv/channel9/uploaded/5e7ad02e-a3a8-41ae-bd93-59da94e5c93d.jpeg",
                        episodeLink: "https://stream.9tv.co.il/vod/6a77ed222760d1118e620656",
                        streams: [{
                            url: "https://channel9.vod.immergo.tv/channel9/transcoded/cb3249b4-7b7a-4751-8184-37ea2babc72d/hls/master.m3u8",
                            name: "Курортный роман — сезон 2, серия 1 — Знакомство по интернету"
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

test("stremio-ch9.zip is loaded and mapped as series subtype 9", () => {
    assert.ok(URL_ZIP_FILES.includes("stremio-ch9.zip"));
    assert.ok(zipFilesToLoad().includes("stremio-ch9.zip"));
    assert.deepEqual(ZIP_SUBTYPE_MAP["stremio-ch9"], { subtype: "9", type: "series" });

    const mapped = applyZipSubtype({ id: SERIES_ID, subtype: "series" }, "stremio-ch9");
    assert.equal(mapped.subtype, "9");
    assert.equal(applyZipSubtype({ id: SERIES_ID }, "stremio-ch9").type, "series");
});

test("ch9VOD is exposed in the manifest and filtered by subtype 9", () => {
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.match(addonSource, /id:\s*"ch9VOD"/);
    assert.match(addonSource, /name:\s*"Channel 9 VOD"/);
    assert.match(addonSource, /id == "ch9VOD"[\s\S]*?seriesSubtype = "9"/);
    assert.match(addonSource, /id:\s*"ch9VOD"[\s\S]*?options:\s*\["9 канал", "Детективы и мистика", "Истории про любовь"\]/);
    assert.doesNotMatch(addonSource, /Channel14VOD|14VOD|stremio-channel14|stremio-14tv/);

    const list = new srList();
    loadZip(list, "stremio-ch9", ch9Zip());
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

    const metas = list.getMetasBySubtype("9");
    assert.deepEqual(metas.map((meta) => meta.id).sort(), [DETECTIVE_SERIES_ID, LOVE_SERIES_ID, SERIES_ID].sort());
    assert.equal(metas.find((meta) => meta.id === SERIES_ID).name, "Война и Мир");
    assert.equal(list.getMetasBySubtype("m").some((meta) => meta.id === SERIES_ID), false);
    assert.equal(list.getMetasBySubtype("s").some((meta) => meta.id === SERIES_ID), false);
    assert.equal(list.getMetasBySubtype("i").some((meta) => meta.id === SERIES_ID), false);
});

test("Channel 9 catalog genre filter keeps one published genre", () => {
    const list = new srList();
    loadZip(list, "stremio-ch9", ch9Zip());
    const metas = list.getMetasBySubtype("9");
    assert.deepEqual(filterByGenre(metas, "9 канал").map((meta) => meta.id).sort(), [DETECTIVE_SERIES_ID, LOVE_SERIES_ID, SERIES_ID].sort());
    assert.deepEqual(filterByGenre(metas, "Детективы и мистика").map((meta) => meta.id), [DETECTIVE_SERIES_ID]);
    assert.deepEqual(filterByGenre(metas, "Истории про любовь").map((meta) => meta.id), [LOVE_SERIES_ID]);
    assert.deepEqual(filterByGenre(metas, "Hebrew").map((meta) => meta.id), []);
});

test("Channel 9 series meta includes episodes from the ZIP export", async () => {
    const list = new srList();
    loadZip(list, "stremio-ch9", ch9Zip());
    const meta = await list.getMetaById(SERIES_ID);
    assert.equal(meta.id, SERIES_ID);
    assert.equal(meta.type, "series");
    assert.equal(meta.subtype, "9");
    assert.equal(meta.name, "Война и Мир");
    assert.ok(Array.isArray(meta.videos));
    assert.equal(meta.videos.length, 1);
    assert.equal(meta.videos[0].id, VIDEO_ID);
    assert.equal(meta.videos[0].streams[0].url, CH9_HLS);
});

test("Supabase ch9 rows map to subtype 9", () => {
    const [series] = databaseManager.transformSeriesData([{
        id: SERIES_ID,
        name: "Война и Мир",
        scraper: "ch9",
        subtype: "ch9",
        type: "series",
        poster: "https://example.com/ch9.jpg",
        genres: ["9 канал"],
        videos: []
    }]);
    assert.equal(series.subtype, "9");
    assert.equal(series.type, "series");
});

test("Channel 9 episode streams stay the stored direct HLS URL", async () => {
    assert.equal(usesOnDemandStreams(VIDEO_ID), false);
    assert.equal(VIDEO_ID.startsWith("il_mako_"), false);
    assert.equal(VIDEO_ID.startsWith("il_kan_"), false);

    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    const handler = addonSource.match(/builder\.defineStreamHandler[\s\S]*?return Promise\.resolve\(\{ streams: streams \}\);/);
    assert.ok(handler, "expected defineStreamHandler in addon.js");
    assert.match(handler[0], /id\.startsWith\("il_mako_"\)/);
    assert.match(handler[0], /usesOnDemandStreams\(id\)/);
    assert.match(handler[0], /listSeries\.getStreamsById\(id\)/);
    assert.doesNotMatch(handler[0], /il_ch9_/);
    assert.doesNotMatch(handler[0], /resolveMakoStreams\(id\).*ch9|ch9.*resolveMakoStreams/);

    const list = new srList();
    loadZip(list, "stremio-ch9", ch9Zip());
    const streams = await list.getStreamsById(VIDEO_ID);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].url, CH9_HLS);
    assert.match(streams[0].url, /\.m3u8$/);
    assert.doesNotMatch(streams[0].url, /hdnea=|token=|play\/mako/);
});

test("Channel 14 live stays in the live catalog and Channel 14 VOD is not added", () => {
    assert.ok(LIVE_CHANNELS.some((channel) => channel.id === "il_14TV_01"));
    assert.ok(LIVE_CHANNELS.some((channel) => channel.id === "il_9TV_01"));
    assert.equal(URL_ZIP_FILES.includes("stremio-channel14.zip"), false);
    assert.equal(URL_ZIP_FILES.includes("stremio-14tv.zip"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(ZIP_SUBTYPE_MAP, "stremio-channel14"), false);
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.doesNotMatch(addonSource, /Channel14VOD|id:\s*"14VOD"/);
});
