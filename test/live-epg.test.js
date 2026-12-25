const test = require("node:test");
const assert = require("node:assert/strict");
const AdmZip = require("adm-zip");

const srList = require("../classes/srList");
const { LIVE_CHANNELS, ensureLiveChannels, liveEpgIds } = require("../classes/liveChannels");
const { zonedTimeToUtcMs } = require("../classes/jerusalemNoon");
const {
    EPG_REFRESH_MS,
    EPG_FAILURE_RETRY_MS,
    parseEpgZip,
    ensureEpg,
    nowAndNext,
    enrichLiveDescription,
    formatIsraelClock,
    matchedChannelCount,
    resetEpgCache,
    setEpgDataForTests,
    getEpgCacheSnapshot
} = require("../classes/liveEpg");

function zipWithGuide(guide) {
    const zip = new AdmZip();
    zip.addFile("epg.json", Buffer.from(JSON.stringify(guide), "utf8"));
    return zip.toBuffer();
}

function unixAt(year, month, day, hour, minute) {
    return zonedTimeToUtcMs(year, month, day, hour, minute, 0) / 1000;
}

const WINTER_GUIDE = {
    "11": [
        {
            start: unixAt(2026, 1, 15, 9, 0),
            end: unixAt(2026, 1, 15, 10, 0),
            name: "קפה שישי"
        },
        {
            start: unixAt(2026, 1, 15, 10, 0),
            end: unixAt(2026, 1, 15, 12, 0),
            name: "אגן הים התיכון"
        }
    ],
    "13comedy": [
        {
            start: unixAt(2026, 1, 15, 8, 51),
            end: unixAt(2026, 1, 15, 9, 40),
            name: "החברים של נאור"
        },
        {
            start: unixAt(2026, 1, 15, 9, 40),
            end: unixAt(2026, 1, 15, 10, 27),
            name: "החברים של נאור"
        }
    ]
};

test.beforeEach(() => {
    resetEpgCache();
});

test.afterEach(() => {
    resetEpgCache();
});

test("EPG ZIP JSON is parsed into a channel map", () => {
    const parsed = parseEpgZip(zipWithGuide(WINTER_GUIDE));
    assert.equal(parsed["11"][0].name, "קפה שישי");
    assert.equal(parsed["13comedy"].length, 2);
});

test("Now Playing and Up Next use Asia/Jerusalem wall clocks", () => {
    const nowMs = zonedTimeToUtcMs(2026, 1, 15, 9, 30, 0);
    assert.equal(formatIsraelClock(WINTER_GUIDE["11"][0].start), "09:00");
    assert.equal(formatIsraelClock(WINTER_GUIDE["11"][0].end), "10:00");

    const guide = nowAndNext("11", nowMs, WINTER_GUIDE);
    assert.equal(guide.nowPlaying, "Now Playing: 09:00–10:00 קפה שישי");
    assert.equal(guide.upNext, "Up Next: 10:00–12:00 אגן הים התיכון");

    const summerStart = unixAt(2026, 7, 15, 21, 0);
    const summerEnd = unixAt(2026, 7, 15, 22, 0);
    assert.equal(formatIsraelClock(summerStart), "21:00");
    assert.equal(formatIsraelClock(summerEnd), "22:00");
});

test("live descriptions keep the original text when the guide is missing", () => {
    assert.equal(
        enrichLiveDescription("11", "Kan 11 Live Stream From Israel", Date.now(), null),
        "Kan 11 Live Stream From Israel"
    );
    const nowMs = zonedTimeToUtcMs(2026, 1, 15, 9, 30, 0);
    const enriched = enrichLiveDescription("11", "Kan 11 Live Stream From Israel", nowMs, WINTER_GUIDE);
    assert.match(enriched, /^Kan 11 Live Stream From Israel\nNow Playing: 09:00–10:00 קפה שישי\nUp Next: 10:00–12:00 אגן הים התיכון$/);
});

test("ensureEpg fetches once, caches for six hours, and does not hammer GitHub", async () => {
    let fetches = 0;
    const fetchZip = async () => {
        fetches += 1;
        return zipWithGuide(WINTER_GUIDE);
    };
    const first = await ensureEpg({ now: 1_000, fetchZip });
    const second = await ensureEpg({ now: 1_000 + EPG_REFRESH_MS - 1, fetchZip });
    assert.equal(fetches, 1);
    assert.equal(first["11"][0].name, "קפה שישי");
    assert.equal(second["11"][0].name, "קפה שישי");

    await ensureEpg({ now: 1_000 + EPG_REFRESH_MS, fetchZip });
    assert.equal(fetches, 2);
});

test("a failed EPG fetch keeps the previous guide and retries only after the backoff", async () => {
    setEpgDataForTests(WINTER_GUIDE, 1_000);
    let fetches = 0;
    const fetchZip = async () => {
        fetches += 1;
        throw new Error("github unavailable");
    };

    const kept = await ensureEpg({ now: 1_000 + EPG_REFRESH_MS, fetchZip });
    assert.equal(fetches, 1);
    assert.equal(kept["11"][0].name, "קפה שישי");
    assert.equal(getEpgCacheSnapshot().lastError, "github unavailable");

    const stillKept = await ensureEpg({
        now: 1_000 + EPG_REFRESH_MS + EPG_FAILURE_RETRY_MS - 1,
        fetchZip
    });
    assert.equal(fetches, 1);
    assert.equal(stillKept["11"][0].name, "קפה שישי");

    await ensureEpg({
        now: 1_000 + EPG_REFRESH_MS + EPG_FAILURE_RETRY_MS,
        fetchZip
    });
    assert.equal(fetches, 2);
});

test("a failed first EPG fetch leaves Live TV descriptions unchanged", async () => {
    const data = await ensureEpg({
        now: 5_000,
        fetchZip: async () => {
            throw new Error("zip missing");
        }
    });
    assert.equal(data, null);

    const list = new srList();
    ensureLiveChannels(list);
    const kan = list.getMetasByType("tv").find(meta => meta.id === "il_kanTV_04");
    assert.equal(kan.description, "Kan 11 Live Stream From Israel");
    assert.doesNotMatch(kan.description, /Now Playing/);
});

test("catalog and meta descriptions include Now Playing when the guide is cached", async () => {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    setEpgDataForTests({
        "11": [
            { start: nowSec - 600, end: nowSec + 600, name: "קפה שישי" },
            { start: nowSec + 600, end: nowSec + 1800, name: "אגן הים התיכון" }
        ],
        "13comedy": [
            { start: nowSec - 300, end: nowSec + 300, name: "החברים של נאור" },
            { start: nowSec + 300, end: nowSec + 900, name: "החברים של נאור" }
        ]
    }, nowMs);

    const list = new srList();
    ensureLiveChannels(list);
    const catalog = list.getMetasByType("tv");
    const kan = catalog.find(meta => meta.id === "il_kanTV_04");
    const comedy = catalog.find(meta => meta.id === "il_13comedy_01");
    assert.match(kan.description, /Now Playing: /);
    assert.match(kan.description, /Up Next: /);
    assert.match(comedy.description, /החברים של נאור/);

    const detail = await list.getMetaById("il_kanTV_04");
    assert.match(detail.description, /Now Playing: /);
    assert.equal(detail.behaviorHints.defaultVideoId, "il_kanTV_04");
});

test("guide matching counts live channels that have an epgId in the JSON", () => {
    assert.ok(liveEpgIds().includes("11"));
    assert.ok(liveEpgIds().includes("13comedy"));
    assert.equal(matchedChannelCount(liveEpgIds(), WINTER_GUIDE), 2);
    assert.ok(LIVE_CHANNELS.some(channel => channel.id === "il_ynetTv_01" && !channel.epgId));
});
