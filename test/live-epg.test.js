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
    getEpgCacheSnapshot,
    unixSecondsToIsoUtc,
    israelWallClockToIsoUtc,
    parseGuideDate,
    toProgrammeVideo,
    programmesForEpgId,
    programmesOverlappingUtcDay,
    nearbyProgrammes
} = require("../classes/liveEpg");
const { shapeLiveGuideMeta, liveChannelIdFromRequest } = require("../classes/liveChannels");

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
    assert.equal(detail.behaviorHints.defaultVideoId, undefined);
    assert.equal(detail.behaviorHints.hasScheduledVideos, true);
    assert.ok(detail.videos.length >= 1);
    assert.equal(detail.videos[0].startTime.endsWith("Z"), true);
    assert.ok(detail.videos[0].endTime > detail.videos[0].startTime);
    assert.equal(detail.videos[0].streams, undefined);
});

test("guide matching counts live channels that have an epgId in the JSON", () => {
    assert.ok(liveEpgIds().includes("11"));
    assert.ok(liveEpgIds().includes("13comedy"));
    assert.equal(matchedChannelCount(liveEpgIds(), WINTER_GUIDE), 2);
    assert.ok(LIVE_CHANNELS.some(channel => channel.id === "il_ynetTv_01" && !channel.epgId));
});

test("Unix guide times become ISO 8601 UTC and Israel wall clocks honour IST and IDT", () => {
    const winterStart = unixAt(2026, 1, 15, 9, 0);
    const summerStart = unixAt(2026, 7, 15, 21, 0);
    assert.equal(unixSecondsToIsoUtc(winterStart), "2026-01-15T07:00:00.000Z");
    assert.equal(unixSecondsToIsoUtc(summerStart), "2026-07-15T18:00:00.000Z");
    assert.equal(israelWallClockToIsoUtc(2026, 1, 15, 9, 0, 0), "2026-01-15T07:00:00.000Z");
    assert.equal(israelWallClockToIsoUtc(2026, 7, 15, 21, 0, 0), "2026-07-15T18:00:00.000Z");
    assert.equal(unixSecondsToIsoUtc(NaN), null);
});

test("programme videos keep endTime strictly after startTime and drop inverted rows", () => {
    const video = toProgrammeVideo("il_kanTV_04", WINTER_GUIDE["11"][0]);
    assert.equal(video.id, "il_kanTV_04:epg:2026-01-15T07:00:00.000Z");
    assert.equal(video.title, "קפה שישי");
    assert.equal(video.released, video.startTime);
    assert.equal(video.startTime, "2026-01-15T07:00:00.000Z");
    assert.equal(video.endTime, "2026-01-15T08:00:00.000Z");
    assert.equal(video.runtime, "60 min");
    assert.equal(video.releaseInfo, "2026");
    assert.equal(video.streams, undefined);

    assert.equal(toProgrammeVideo("il_kanTV_04", { start: 100, end: 100, name: "bad" }), null);
    assert.equal(toProgrammeVideo("il_kanTV_04", { start: 200, end: 100, name: "inverted" }), null);
});

test("UTC day overlap keeps programmes that cross midnight and drops the rest", () => {
    const overnight = {
        "11": [
            {
                start: unixAt(2026, 1, 15, 1, 0),
                end: unixAt(2026, 1, 15, 3, 0),
                name: "לילה",
                description: "משדר לילה"
            },
            {
                start: unixAt(2026, 1, 16, 10, 0),
                end: unixAt(2026, 1, 16, 11, 0),
                name: "בוקר"
            }
        ]
    };
    const videos = programmesForEpgId("il_kanTV_04", "11", overnight);
    assert.equal(videos.length, 2);
    assert.equal(videos[0].overview, "משדר לילה");

    // 01:00-03:00 Israel winter is 2026-01-14T23:00:00.000Z to 2026-01-15T01:00:00.000Z
    const jan14 = programmesOverlappingUtcDay(videos, "2026-01-14");
    const jan15 = programmesOverlappingUtcDay(videos, "2026-01-15");
    const jan16 = programmesOverlappingUtcDay(videos, "2026-01-16");
    assert.equal(jan14.length, 1);
    assert.equal(jan14[0].title, "לילה");
    assert.equal(jan15.length, 1);
    assert.equal(jan16.length, 1);
    assert.equal(jan16[0].title, "בוקר");
    assert.equal(parseGuideDate("2026-01-15").startIso, "2026-01-15T00:00:00.000Z");
    assert.equal(parseGuideDate("15-01-2026"), null);
});

test("guide meta lists that UTC day's programmes and programme ids map back to the channel", () => {
    setEpgDataForTests(WINTER_GUIDE);
    const guide = shapeLiveGuideMeta({
        id: "il_kanTV_04",
        type: "tv",
        name: "כאן 11",
        poster: "https://example.com/kan.jpg",
        description: "Kan 11 Live Stream From Israel"
    }, "2026-01-15");
    assert.equal(guide.behaviorHints.isLive, true);
    assert.equal(guide.behaviorHints.hasScheduledVideos, true);
    assert.equal(guide.behaviorHints.defaultVideoId, undefined);
    assert.ok(guide.videos.length >= 2);
    for (const video of guide.videos) {
        assert.ok(video.endTime > video.startTime);
        assert.equal(video.streams, undefined);
    }
    assert.equal(liveChannelIdFromRequest("il_kanTV_04"), "il_kanTV_04");
    assert.equal(
        liveChannelIdFromRequest("il_kanTV_04:epg:2026-01-15T07:00:00.000Z"),
        "il_kanTV_04"
    );
    const nearby = nearbyProgrammes(guide.videos, Date.parse("2026-01-15T12:00:00.000Z"));
    assert.ok(nearby.length >= 1);
});
