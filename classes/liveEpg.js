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

const EPG_URL = "https://raw.githubusercontent.com/fishenzon-epg/EPG/main/epg.json.zip";
const EPG_JSON_NAME = "epg.json";
const TIME_ZONE = "Asia/Jerusalem";
const EPG_REFRESH_MS = 6 * 60 * 60 * 1000;
const EPG_FAILURE_RETRY_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20000;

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
    return data[epgId].filter(program => program && Number.isFinite(program.start) && Number.isFinite(program.end));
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
    parseEpgZip,
    ensureEpg,
    nowAndNext,
    enrichLiveDescription,
    formatIsraelClock,
    matchedChannelCount,
    resetEpgCache,
    setEpgDataForTests,
    getEpgCacheSnapshot
};
