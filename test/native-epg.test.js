const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const { LIVE_CHANNELS } = require("../classes/liveChannels");

function requestJson(port, urlPath) {
    return new Promise((resolve, reject) => {
        const req = http.get({ hostname: "127.0.0.1", port, path: urlPath }, (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () => {
                const body = Buffer.concat(chunks).toString("utf8");
                let json = null;
                try {
                    json = JSON.parse(body);
                } catch (error) {
                    json = null;
                }
                resolve({
                    statusCode: res.statusCode,
                    headers: res.headers,
                    body,
                    json
                });
            });
        });
        req.on("error", reject);
    });
}

function utcToday() {
    return new Date().toISOString().slice(0, 10);
}

function assertIsoProgramme(video, channelId) {
    assert.equal(typeof video.id, "string");
    assert.ok(video.id.startsWith(channelId + ":epg:"), video.id);
    assert.equal(typeof video.title, "string");
    assert.ok(video.title.length > 0);
    assert.equal(typeof video.released, "string");
    assert.equal(video.released, video.startTime);
    assert.match(video.startTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.match(video.endTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(video.endTime > video.startTime, video.id);
    assert.equal(Object.prototype.hasOwnProperty.call(video, "streams"), false);
}

test("manifest source opts into Native EPG with an optional date extra", () => {
    const addonSource = fs.readFileSync(path.join(__dirname, "..", "addon.js"), "utf8");
    assert.match(addonSource, /"epgProvider":\s*true/);
    assert.match(addonSource, /"types":\s*\[[\s\S]*"tv"/);
    assert.match(addonSource, /id:\s*"TV_Broadcast"/);
    assert.match(addonSource, /name:\s*"date"/);
    assert.match(addonSource, /name:\s*"skip"/);
});

test("Native EPG catalog, meta, and stream routes keep metasDetailed over HTTP", async (t) => {
    const app = require("../app");
    const addonModule = require("../addon");
    await addonModule.dataReady;

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
    }));

    const manifest = await requestJson(port, "/manifest.json");
    assert.equal(manifest.statusCode, 200);
    assert.equal(manifest.json.behaviorHints.epgProvider, true);
    assert.ok(manifest.json.types.includes("tv"));
    const tvCatalog = manifest.json.catalogs.find(catalog => catalog.id === "TV_Broadcast");
    assert.equal(tvCatalog.type, "tv");
    const dateExtra = tvCatalog.extra.find(extra => extra.name === "date");
    assert.ok(dateExtra);
    assert.notEqual(dateExtra.isRequired, true);
    const skipExtra = tvCatalog.extra.find(extra => extra.name === "skip");
    assert.ok(skipExtra);

    const catalog = await requestJson(port, "/catalog/tv/TV_Broadcast.json");
    assert.equal(catalog.statusCode, 200);
    assert.equal(Array.isArray(catalog.json.metas), true);
    assert.equal(catalog.json.metasDetailed, undefined);
    assert.ok(catalog.json.metas.length >= LIVE_CHANNELS.length);
    assert.equal(catalog.json.cacheMaxAge, 300);
    for (const meta of catalog.json.metas) {
        assert.equal(meta.type, "tv");
        assert.ok(meta.id);
        assert.ok(meta.name);
        assert.ok(meta.poster);
        assert.equal(meta.posterShape, "square");
        assert.equal(meta.behaviorHints.isLive, true);
        assert.equal(meta.videos, undefined);
    }

    const today = utcToday();
    const guide = await requestJson(port, "/catalog/tv/TV_Broadcast/date=" + today + ".json");
    assert.equal(guide.statusCode, 200);
    assert.equal(Array.isArray(guide.json.metasDetailed), true, guide.body.slice(0, 200));
    assert.equal(guide.json.metas, undefined);
    assert.equal(guide.json.cacheMaxAge, 300);
    assert.equal(guide.json.staleRevalidate, 1800);
    assert.equal(guide.json.staleError, 604800);
    assert.ok(guide.json.metasDetailed.length >= 1);
    assert.ok(guide.json.metasDetailed.length <= 100);

    const dayStart = today + "T00:00:00.000Z";
    const dayEnd = today + "T23:59:59.999Z";
    let channelsWithProgrammes = 0;
    for (const meta of guide.json.metasDetailed) {
        assert.equal(meta.type, "tv");
        assert.equal(meta.behaviorHints.isLive, true);
        assert.equal(meta.behaviorHints.hasScheduledVideos, true);
        assert.equal(meta.behaviorHints.defaultVideoId, undefined);
        assert.equal(Array.isArray(meta.videos), true);
        if (meta.videos.length > 0) channelsWithProgrammes += 1;
        for (const video of meta.videos) {
            assertIsoProgramme(video, meta.id);
            assert.equal(video.endTime > dayStart && video.startTime < dayEnd, true, video.id);
        }
    }

    const pastEnd = await requestJson(
        port,
        "/catalog/tv/TV_Broadcast/skip=" + catalog.json.metas.length + "&date=" + today + ".json"
    );
    assert.equal(pastEnd.statusCode, 200);
    assert.deepEqual(pastEnd.json.metasDetailed, []);

    const channelId = "il_kanTV_04";
    const meta = await requestJson(port, "/meta/tv/" + channelId + ".json");
    assert.equal(meta.statusCode, 200);
    assert.equal(meta.json.meta.id, channelId);
    assert.equal(meta.json.meta.type, "tv");
    assert.equal(meta.json.meta.behaviorHints.isLive, true);
    assert.equal(meta.json.meta.behaviorHints.defaultVideoId, undefined);
    assert.equal(Array.isArray(meta.json.meta.videos), true);
    assert.equal(meta.json.cacheMaxAge, 300);
    if (meta.json.meta.videos.length > 0) {
        assert.equal(meta.json.meta.behaviorHints.hasScheduledVideos, true);
        for (const video of meta.json.meta.videos) {
            assertIsoProgramme(video, channelId);
        }
    }

    const stream = await requestJson(port, "/stream/tv/" + channelId + ".json");
    assert.equal(stream.statusCode, 200);
    assert.ok(Array.isArray(stream.json.streams));
    assert.ok(stream.json.streams.length >= 1);
    assert.match(stream.json.streams[0].url, /^https:\/\//);

    t.diagnostic("guide channels with programmes: " + channelsWithProgrammes);
});
