const { URL_ZIP_FILES } = require("./constants");
const { KAN_PODCASTS_SUBTYPES } = require("./podcastCatalogs");

// KanBoxRepos removed this archive. Fetching it only produced a 404.
const RETIRED_ZIP_FILES = new Set(["stremio-live.zip"]);

// ZIP filename to subtype/type mapping for fallback loading.
// Overrides incorrect values in scraped ZIP data (e.g., kanDigital had "series" instead of "d").
const ZIP_SUBTYPE_MAP = {
    'stremio-kandigital': { subtype: 'd', type: 'series' },
    'stremio-kanarchive': { subtype: 'a', type: 'series' },
    'stremio-kankids': { subtype: 'k', type: 'series' },
    'stremio-kanteens': { subtype: '`n', type: 'series' },
    'stremio-kanpodcasts': { subtype: 'p', type: 'Podcasts' },
    'stremio-kankidspodcasts': { subtype: 'h', type: 'Podcasts' },
    'stremio-live': { subtype: 'tv', type: 'tv' },
    'stremio-reshet': { subtype: 'r', type: 'series' },
    'stremio-kan88': { subtype: '8', type: 'Podcasts' },
    'stremio-mako': { subtype: 'm', type: 'series' },
    'stremio-sport5': { subtype: 's', type: 'series' },
    'stremio-sport1': { subtype: '1', type: 'series' },
    'stremio-i24news': { subtype: 'i', type: 'series' },
    'stremio-ch9': { subtype: '9', type: 'series' }
};

// One ZIP can hold several subtypes. An older stremio-kanpodcasts.zip still
// has Kan podcasts ("p") and leftover kids podcasts ("h", הסכתים לילדים).
// Those values are kept; anything else, or none, becomes the mapped default.
// stremio-kankidspodcasts.zip is loaded after it and maps every series to "h".
const ZIP_PRESERVED_SUBTYPES = {
    'stremio-kanpodcasts': KAN_PODCASTS_SUBTYPES
};

/**
 * Subtype and type for one series read from a ZIP, by ZIP base name
 * (e.g. "stremio-kanpodcasts"). Changes `entry` and returns it.
 */
function applyZipSubtype(entry, zipBaseName) {
    const config = ZIP_SUBTYPE_MAP[zipBaseName];
    if (!entry || !config) return entry;
    const preserved = ZIP_PRESERVED_SUBTYPES[zipBaseName];
    if (!(preserved && preserved.includes(entry.subtype))) {
        entry.subtype = config.subtype;
    }
    if (entry.type === undefined || entry.type === null) {
        entry.type = config.type;
    }
    return entry;
}

function zipFilesToLoad(files = URL_ZIP_FILES) {
    return files.filter(name => !RETIRED_ZIP_FILES.has(name));
}

/**
 * Series objects stored in a KanBoxRepos ZIP.
 * The file is `{ timestamp, data }`. `data: {}` is an empty publish, not a
 * parse failure — Kan 88 is published that way today.
 */
function seriesEntriesFromZipJson(jsonObj) {
    if (!jsonObj || typeof jsonObj !== "object") return [];
    const actualData = Object.prototype.hasOwnProperty.call(jsonObj, "data") ? jsonObj.data : jsonObj;
    if (!actualData || typeof actualData !== "object") return [];
    const entries = Array.isArray(actualData) ? actualData : Object.values(actualData);
    return entries.filter(entry => entry && typeof entry === "object");
}

/**
 * Poster and background for a series stored in a KanBoxRepos ZIP.
 * The exports keep both inside `meta` only (`meta.poster`, `meta.background`);
 * the top-level fields are kept as the first choice for older exports.
 */
function seriesArtwork(entry) {
    const meta = (entry && entry.meta) || {};
    return {
        poster: entry.poster || meta.poster,
        background: entry.background || meta.background
    };
}

module.exports = {
    ZIP_SUBTYPE_MAP,
    ZIP_PRESERVED_SUBTYPES,
    applyZipSubtype,
    RETIRED_ZIP_FILES,
    zipFilesToLoad,
    seriesEntriesFromZipJson,
    seriesArtwork
};
