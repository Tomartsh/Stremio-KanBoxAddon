/**
 * Daily Israeli TV guide for live channels.
 *
 * The free ZIP from fishenzon-epg is cached in memory. A successful fetch is
 * reused for six hours. A failed fetch keeps the previous guide and waits
 * thirty minutes before trying GitHub again, so Live TV stays up and the
 * upstream file is not requested on every catalog or meta call.
 */

const axios = require("axios");
const AdmZip = require("adm-zip");
const { zonedTimeToUtcMs } = require("./jerusalemNoon");

const EPG_URL = "https://raw.githubusercontent.com/fishenzon-epg/EPG/main/epg.json.zip";
const EPG_JSON_NAME = "epg.json";
const TIME_ZONE = "Asia/Jerusalem";
const EPG_REFRESH_MS = 6 * 60 * 60 * 1000;
const EPG_FAILURE_RETRY_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20000;
const GUIDE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EPG_CACHE_HINTS = {
    cacheMaxAge: 300,
    staleRevalidate: 1800,
    staleError: 604800
};

const israelTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
});

let cache = emptyCache();
let inFlight = null;

function emptyCache() {
    return {
        data: null,
        fetchedAt: 0,
        lastAttemptAt: 0,
        lastError: null
    };
}

function resetEpgCache() {
    cache = emptyCache();
    inFlight = null;
}

function setEpgDataForTests(data, fetchedAt = Date.now()) {
    cache = {
        data: data && typeof data === "object" ? data : null,
        fetchedAt: fetchedAt,
        lastAttemptAt: fetchedAt,
        lastError: null
    };
    inFlight = null;
}

function getEpgCacheSnapshot() {
    return {
        data: cache.data,
        fetchedAt: cache.fetchedAt,
        lastAttemptAt: cache.lastAttemptAt,
        lastError: cache.lastError
    };
}

function parseEpgZip(buffer) {
    const zip = new AdmZip(buffer);
    const text = zip.readAsText(EPG_JSON_NAME);
    if (!text) {
        throw new Error("EPG ZIP is missing " + EPG_JSON_NAME);
    }
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("EPG JSON is not a channel map");
    }
    return parsed;
}

async function defaultFetchZip(url) {
    const response = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: FETCH_TIMEOUT_MS,
        headers: {
            Accept: "application/zip, application/octet-stream, */*",
            "User-Agent": "Mozilla/5.0 (compatible; KanBoxAddon/1.3; +https://github.com/Tomartsh/Stremio-KanBoxAddon)"
        },
        validateStatus: () => true
    });
    if (response.status !== 200) {
        throw new Error("EPG fetch HTTP " + response.status);
    }
    return Buffer.from(response.data);
}

function shouldRefresh(now) {
    if (cache.data && (now - cache.fetchedAt) < EPG_REFRESH_MS) return false;
    if (cache.lastError && (now - cache.lastAttemptAt) < EPG_FAILURE_RETRY_MS) return false;
    return true;
}

/**
 * Load the guide when the cache is empty or stale. Failures never throw:
 * callers keep whatever guide is already in memory, or none.
 * @param {{ now?: number, fetchZip?: Function, logger?: object, force?: boolean }} [deps]
 */
async function ensureEpg(deps = {}) {
    const now = deps.now != null ? deps.now : Date.now();
    if (!deps.force && !shouldRefresh(now)) {
        return cache.data;
    }
    if (inFlight) return inFlight;

    const fetchZip = deps.fetchZip || defaultFetchZip;
    const logger = deps.logger;
    cache.lastAttemptAt = now;

    inFlight = (async () => {
        try {
            const buffer = await fetchZip(EPG_URL);
            const data = parseEpgZip(buffer);
            cache = {
                data: data,
                fetchedAt: now,
                lastAttemptAt: now,
                lastError: null
            };
            if (logger) logger.info("ensureEpg => loaded " + Object.keys(data).length + " guide channels");
            return cache.data;
        } catch (error) {
            cache.lastError = error && error.message ? error.message : String(error);
            cache.lastAttemptAt = now;
            if (logger) logger.warn("ensureEpg => " + cache.lastError);
            return cache.data;
        } finally {
            inFlight = null;
        }
    })();

    return inFlight;
}

function programsFor(epgId, data = cache.data) {
    if (!epgId || !data || !Array.isArray(data[epgId])) return [];
    return data[epgId].filter(program => (
        program
        && Number.isFinite(program.start)
        && Number.isFinite(program.end)
        && program.end > program.start
    ));
}

/**
 * Convert a Unix-second instant to ISO 8601 UTC. The fishenzon guide stores
 * start/end as Unix seconds, which already identify an instant, so IST and
 * IDT never enter this conversion.
 * @param {number} unixSeconds
 * @returns {string|null}
 */
function unixSecondsToIsoUtc(unixSeconds) {
    if (!Number.isFinite(unixSeconds)) return null;
    const date = new Date(unixSeconds * 1000);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString();
}

/**
 * Convert an Asia/Jerusalem wall clock to ISO 8601 UTC. Used when a source
 * publishes local times instead of Unix seconds. DST is taken from the zone
 * rules, so winter IST (UTC+2) and summer IDT (UTC+3) stay distinct.
 * @returns {string|null}
 */
function israelWallClockToIsoUtc(year, month, day, hour, minute, second = 0) {
    const ms = zonedTimeToUtcMs(year, month, day, hour, minute, second, TIME_ZONE);
    if (!Number.isFinite(ms)) return null;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString();
}

function parseGuideDate(value) {
    if (typeof value !== "string" || !GUIDE_DATE_PATTERN.test(value)) return null;
    const startIso = value + "T00:00:00.000Z";
    const endIso = value + "T23:59:59.999Z";
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
    return { date: value, startIso, endIso, startMs, endMs };
}

function runtimeLabel(startUnix, endUnix) {
    const minutes = Math.max(1, Math.round((endUnix - startUnix) / 60));
    return minutes + " min";
}

function programmeTitle(program) {
    const title = String(program && program.name ? program.name : "").trim();
    return title || "Unknown";
}

/**
 * One Stremio programme (`video`) for a live channel. Playback stays on the
 * channel id: this object never carries `streams`.
 * @returns {object|null}
 */
function toProgrammeVideo(channelId, program) {
    if (!channelId || !program) return null;
    if (!Number.isFinite(program.start) || !Number.isFinite(program.end) || program.end <= program.start) {
        return null;
    }
    const startTime = unixSecondsToIsoUtc(program.start);
    const endTime = unixSecondsToIsoUtc(program.end);
    if (!startTime || !endTime || endTime <= startTime) return null;

    const video = {
        id: channelId + ":epg:" + startTime,
        title: programmeTitle(program),
        released: startTime,
        startTime: startTime,
        endTime: endTime,
        runtime: runtimeLabel(program.start, program.end),
        releaseInfo: String(new Date(startTime).getUTCFullYear())
    };

    const overview = program.description || program.overview || program.desc;
    if (overview && String(overview).trim()) {
        video.overview = String(overview).trim();
    }
    const thumbnail = program.thumbnail || program.image || program.icon;
    if (thumbnail && /^https?:\/\//i.test(String(thumbnail))) {
        video.thumbnail = String(thumbnail);
    }
    if (Array.isArray(program.genres) && program.genres.length > 0) {
        video.genres = program.genres.filter(Boolean).map(String);
    } else if (program.genre) {
        video.genres = [String(program.genre)];
    } else if (program.category) {
        video.genres = [String(program.category)];
    }
    return video;
}

function programmesForEpgId(channelId, epgId, data = cache.data) {
    return programsFor(epgId, data)
        .slice()
        .sort((a, b) => a.start - b.start)
        .map(program => toProgrammeVideo(channelId, program))
        .filter(Boolean);
}

function programmeOverlapsUtcDay(video, bounds) {
    if (!video || !bounds || !video.startTime || !video.endTime) return false;
    return video.endTime > bounds.startIso && video.startTime < bounds.endIso;
}

function programmesOverlappingUtcDay(videos, dateValue) {
    const bounds = parseGuideDate(dateValue);
    if (!bounds) return [];
    return (videos || []).filter(video => programmeOverlapsUtcDay(video, bounds));
}

/**
 * Programmes around now: yesterday, today, and tomorrow as UTC calendar
 * days. A local Israel day can span two UTC dates, so the extra day on
 * each side keeps the channel page complete.
 */
function nearbyProgrammes(videos, nowMs = Date.now()) {
    const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
    const start = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() - 1,
        0, 0, 0, 0
    )).toISOString();
    const end = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
        23, 59, 59, 999
    )).toISOString();
    return (videos || []).filter(video => (
        video
        && video.startTime
        && video.endTime
        && video.endTime > start
        && video.startTime < end
    ));
}

function formatIsraelClock(unixSeconds) {
    return israelTime.format(new Date(unixSeconds * 1000));
}

function formatProgramLine(label, program) {
    const title = String(program.name || "").trim() || "Unknown";
    return label + ": " + formatIsraelClock(program.start) + "–" + formatIsraelClock(program.end) + " " + title;
}

/**
 * Current and next programme for one guide id at `nowMs`.
 * Times in the returned lines are Asia/Jerusalem wall clocks.
 */
function nowAndNext(epgId, nowMs = Date.now(), data = cache.data) {
    const programs = programsFor(epgId, data).slice().sort((a, b) => a.start - b.start);
    const nowSec = Math.floor(nowMs / 1000);
    let current = null;
    let next = null;

    for (let i = 0; i < programs.length; i++) {
        const program = programs[i];
        if (program.start <= nowSec && nowSec < program.end) {
            current = program;
            next = programs[i + 1] || null;
            break;
        }
        if (program.start > nowSec) {
            next = program;
            break;
        }
    }

    return {
        current: current,
        next: next,
        nowPlaying: current ? formatProgramLine("Now Playing", current) : null,
        upNext: next ? formatProgramLine("Up Next", next) : null
    };
}

/**
 * Append Now Playing / Up Next to a live channel description.
 * The original description is kept when the guide is missing or has no match.
 */
function enrichLiveDescription(epgId, description, nowMs = Date.now(), data = cache.data) {
    const base = description == null ? "" : String(description);
    if (!epgId || !data) return base;
    const guide = nowAndNext(epgId, nowMs, data);
    const extra = [guide.nowPlaying, guide.upNext].filter(Boolean);
    if (extra.length === 0) return base;
    return (base ? base + "\n" : "") + extra.join("\n");
}

function matchedChannelCount(epgIds, data = cache.data) {
    if (!data) return 0;
    const unique = new Set((epgIds || []).filter(Boolean));
    let matched = 0;
    for (const id of unique) {
        if (Array.isArray(data[id]) && data[id].length > 0) matched += 1;
    }
    return matched;
}

module.exports = {
    EPG_URL,
    EPG_JSON_NAME,
    TIME_ZONE,
    EPG_REFRESH_MS,
    EPG_FAILURE_RETRY_MS,
    EPG_CACHE_HINTS,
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
};
