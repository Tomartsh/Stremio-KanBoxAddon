/**
 * Resolve Stremio IMDb (tt...) and TMDB (tmdb:...) ids onto this addon's
 * local il_ ids.
 *
 * TMDB's /find/{imdb} endpoint only works when TMDB stores the IMDb link.
 * Some Israeli series have a TMDB id and an IMDb id that TMDB never joined
 * (דני הוליווד is TMDB 93237 and IMDb tt35671929, and TMDB 93237 has no
 * IMDb external id). For those, fall back to Cinemeta, IMDb suggestion,
 * and Wikidata, then match the local catalog by TMDB id or title.
 *
 * Series-level requests (tt35671929 or tmdb:93237, with no season/episode)
 * must map to the local series id so meta returns every episode. Defaulting
 * those requests to S1E1 made series meta return a single video.
 */

const axios = require("axios");
const { repairTitle } = require("./repairTitle");
const { hasNumberedSeason } = require("./tmdbSeason");

const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const CINEMETA_META = "https://v3-cinemeta.strem.io/meta";
const IMDB_SUGGESTION = "https://v3.sg.media-imdb.com/suggestion";
const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";
const LOOKUP_TIMEOUT_MS = 10000;

function parseExternalId(id) {
    if (!id || typeof id !== "string") return null;

    if (id.startsWith("tt")) {
        const parts = id.split(":");
        const imdbId = parts[0];
        if (!/^tt\d+$/.test(imdbId)) return null;
        const seriesLevel = parts.length === 1;
        return {
            kind: "imdb",
            raw: id,
            imdbId,
            tmdbId: null,
            season: parts.length > 1 ? parseInt(parts[1], 10) : null,
            episode: parts.length > 2 ? parseInt(parts[2], 10) : null,
            seriesLevel
        };
    }

    if (id.startsWith("tmdb:")) {
        const parts = id.split(":");
        const tmdbId = parseInt(parts[1], 10);
        if (!tmdbId) return null;
        // tmdb:<id> is series-level. tmdb:<id>:<season>:<episode> is an episode.
        const seriesLevel = parts.length <= 2;
        return {
            kind: "tmdb",
            raw: id,
            imdbId: null,
            tmdbId,
            season: parts.length > 2 ? parseInt(parts[2], 10) : null,
            episode: parts.length > 3 ? parseInt(parts[3], 10) : null,
            seriesLevel
        };
    }

    return null;
}

function tmdbIdsEqual(a, b) {
    if (a == null || b == null || a === "" || b === "") return false;
    const na = Number(a);
    const nb = Number(b);
    return Number.isFinite(na) && Number.isFinite(nb) && na === nb;
}

function normalizeTitle(input) {
    const title = repairTitle(input);
    return (title || "")
        .toString()
        .normalize("NFKC")
        .toLowerCase()
        .replace(/^[a-z0-9\-]+\//, "")
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function scoreTitleMatch(localName, otherTitle) {
    const a = normalizeTitle(localName);
    const b = normalizeTitle(otherTitle);
    if (!a || !b) return 0;
    if (a === b) return 100;
    if (a.includes(b) || b.includes(a)) return 75;

    const tokensA = new Set(a.split(" ").filter(Boolean));
    const tokensB = new Set(b.split(" ").filter(Boolean));
    if (tokensA.size === 0 || tokensB.size === 0) return 0;

    let intersection = 0;
    for (const token of tokensA) {
        if (tokensB.has(token)) intersection++;
    }
    const union = new Set([...tokensA, ...tokensB]).size;
    if (union === 0) return 0;
    return Math.round((intersection / union) * 70);
}

function uniqueStrings(values) {
    const seen = new Set();
    const out = [];
    for (const value of values || []) {
        if (!value || typeof value !== "string") continue;
        const trimmed = value.trim();
        if (!trimmed) continue;
        const key = normalizeTitle(trimmed) || trimmed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(trimmed);
    }
    return out;
}

function yearFromText(value) {
    if (value == null || value === "") return null;
    const match = String(value).match(/(?:19|20)\d{2}/);
    return match ? parseInt(match[0], 10) : null;
}

async function defaultHttpGet(url, options = {}) {
    const response = await axios.get(url, {
        timeout: options.timeout || LOOKUP_TIMEOUT_MS,
        headers: options.headers,
        params: options.params,
        responseType: options.responseType || "json",
        validateStatus: () => true,
        maxRedirects: 5
    });
    return { status: response.status, data: response.data };
}

function tmdbAuth(apiKey) {
    const authHeaders = {};
    const authParams = {};
    if (!apiKey) return { authHeaders, authParams, enabled: false };
    const rawKey = String(apiKey).trim();
    if (rawKey.startsWith("Bearer ")) {
        authHeaders.Authorization = rawKey;
    } else if (rawKey.startsWith("eyJ")) {
        authHeaders.Authorization = "Bearer " + rawKey;
    } else {
        authParams.api_key = rawKey;
    }
    return { authHeaders, authParams, enabled: true };
}

async function tmdbFindByImdb(imdbId, type, ctx) {
    const auth = tmdbAuth(ctx.tmdbApiKey);
    if (!auth.enabled) return null;
    const httpGet = ctx.httpGet || defaultHttpGet;
    try {
        const resp = await httpGet(TMDB_BASE_URL + "/find/" + encodeURIComponent(imdbId), {
            headers: auth.authHeaders,
            params: Object.assign({}, auth.authParams, {
                external_source: "imdb_id",
                language: ctx.tmdbLanguage || "he-IL"
            })
        });
        if (!resp || resp.status >= 400 || !resp.data) return null;
        const results = type === "movie" ? (resp.data.movie_results || []) : (resp.data.tv_results || []);
        if (!results.length) return null;
        const result = results[0];
        return {
            tmdbId: result.id,
            titles: uniqueStrings([result.name, result.title, result.original_name, result.original_title]),
            year: yearFromText(result.first_air_date || result.release_date),
            source: "tmdb-find"
        };
    } catch (error) {
        if (ctx.logger) ctx.logger.warn("tmdbFindByImdb error for " + imdbId + ": " + error.message);
        return null;
    }
}

async function cinemetaLookup(imdbId, type, ctx) {
    const httpGet = ctx.httpGet || defaultHttpGet;
    const kind = type === "movie" ? "movie" : "series";
    const urls = [
        CINEMETA_META + "/" + kind + "/" + encodeURIComponent(imdbId) + ".json",
        "https://cinemeta-live.strem.io/meta/" + kind + "/" + encodeURIComponent(imdbId) + ".json"
    ];
    for (const url of urls) {
        try {
            const resp = await httpGet(url);
            const meta = resp && resp.data && resp.data.meta;
            if (!meta || typeof meta !== "object") continue;
            const tmdbId = meta.moviedb_id || meta.tmdb_id || null;
            const titles = uniqueStrings([meta.name, meta.originalName, meta.original_name].concat(meta.aliases || []));
            if (!tmdbId && titles.length === 0) continue;
            return {
                tmdbId: tmdbId ? Number(tmdbId) : null,
                titles,
                year: yearFromText(meta.year || meta.releaseInfo || meta.released),
                source: "cinemeta"
            };
        } catch (error) {
            if (ctx.logger) ctx.logger.debug("cinemetaLookup error for " + imdbId + ": " + error.message);
        }
    }
    return null;
}

async function imdbSuggestionLookup(imdbId, ctx) {
    const httpGet = ctx.httpGet || defaultHttpGet;
    const letter = imdbId.charAt(0) || "t";
    try {
        const resp = await httpGet(IMDB_SUGGESTION + "/" + letter + "/" + encodeURIComponent(imdbId) + ".json");
        const rows = resp && resp.data && Array.isArray(resp.data.d) ? resp.data.d : [];
        const row = rows.find(item => item && item.id === imdbId) || rows[0];
        if (!row) return null;
        const titles = uniqueStrings([row.l]);
        if (!titles.length) return null;
        return {
            tmdbId: null,
            titles,
            year: yearFromText(row.y || row.yr || row.tl),
            source: "imdb-suggestion"
        };
    } catch (error) {
        if (ctx.logger) ctx.logger.debug("imdbSuggestionLookup error for " + imdbId + ": " + error.message);
        return null;
    }
}

async function wikidataLookup(imdbId, ctx) {
    const httpGet = ctx.httpGet || defaultHttpGet;
    const query = "SELECT ?item ?tmdb ?heLabel ?enLabel WHERE { "
        + "?item wdt:P345 \"" + imdbId.replace(/"/g, "") + "\". "
        + "OPTIONAL { ?item wdt:P4985 ?tmdb. } "
        + "OPTIONAL { ?item rdfs:label ?heLabel FILTER(LANG(?heLabel) = \"he\") } "
        + "OPTIONAL { ?item rdfs:label ?enLabel FILTER(LANG(?enLabel) = \"en\") } "
        + "} LIMIT 1";
    try {
        const resp = await httpGet(WIKIDATA_SPARQL, {
            params: { format: "json", query },
            headers: {
                Accept: "application/sparql-results+json",
                "User-Agent": "Stremio-KanBoxAddon/1.2 (external-id lookup)"
            }
        });
        const bindings = resp && resp.data && resp.data.results && resp.data.results.bindings;
        const row = Array.isArray(bindings) ? bindings[0] : null;
        if (!row) return null;
        const tmdbId = row.tmdb && row.tmdb.value ? Number(row.tmdb.value) : null;
        const titles = uniqueStrings([
            row.heLabel && row.heLabel.value,
            row.enLabel && row.enLabel.value
        ]);
        if (!tmdbId && titles.length === 0) return null;
        return {
            tmdbId: tmdbId && Number.isFinite(tmdbId) ? tmdbId : null,
            titles,
            year: null,
            source: "wikidata"
        };
    } catch (error) {
        if (ctx.logger) ctx.logger.debug("wikidataLookup error for " + imdbId + ": " + error.message);
        return null;
    }
}

function mergeLookups(parts) {
    const titles = [];
    let tmdbId = null;
    let year = null;
    const sources = [];
    for (const part of parts) {
        if (!part) continue;
        sources.push(part.source);
        if (!tmdbId && part.tmdbId) tmdbId = Number(part.tmdbId);
        if (!year && part.year) year = part.year;
        titles.push.apply(titles, part.titles || []);
    }
    return {
        tmdbId: tmdbId && Number.isFinite(tmdbId) ? tmdbId : null,
        titles: uniqueStrings(titles),
        year,
        sources
    };
}

/**
 * Resolve an IMDb id to a TMDB id and/or titles. TMDB find is tried first;
 * when TMDB has no IMDb link the other public sources still return titles
 * that can be matched to the local catalog.
 */
async function lookupImdb(imdbId, type, ctx = {}) {
    if (!imdbId || !String(imdbId).startsWith("tt")) return null;

    const tmdbHit = await tmdbFindByImdb(imdbId, type, ctx);
    if (tmdbHit && tmdbHit.tmdbId) return mergeLookups([tmdbHit]);

    const fallbacks = await Promise.all([
        cinemetaLookup(imdbId, type, ctx),
        imdbSuggestionLookup(imdbId, ctx),
        wikidataLookup(imdbId, ctx)
    ]);
    const merged = mergeLookups([tmdbHit].concat(fallbacks));
    if (!merged.tmdbId && merged.titles.length === 0) return null;
    return merged;
}

async function searchTmdbIdsByTitle(title, type, ctx = {}) {
    const auth = tmdbAuth(ctx.tmdbApiKey);
    if (!auth.enabled || !title) return [];
    const httpGet = ctx.httpGet || defaultHttpGet;
    const endpoint = type === "movie" ? "movie" : "tv";
    try {
        const resp = await httpGet(TMDB_BASE_URL + "/search/" + endpoint, {
            headers: auth.authHeaders,
            params: Object.assign({}, auth.authParams, {
                query: title,
                language: ctx.tmdbLanguage || "he-IL",
                include_adult: false,
                page: 1
            })
        });
        const results = resp && resp.data && Array.isArray(resp.data.results) ? resp.data.results : [];
        return results.filter(row => row && row.id).map(row => ({
            tmdbId: row.id,
            titles: uniqueStrings([row.name, row.title, row.original_name, row.original_title]),
            year: yearFromText(row.first_air_date || row.release_date)
        }));
    } catch (error) {
        if (ctx.logger) ctx.logger.warn("searchTmdbIdsByTitle error: " + error.message);
        return [];
    }
}

async function getTitleFromTmdbId(tmdbId, type, ctx = {}) {
    const auth = tmdbAuth(ctx.tmdbApiKey);
    if (!auth.enabled || !tmdbId) return null;
    const httpGet = ctx.httpGet || defaultHttpGet;
    const endpoint = type === "movie" ? "movie" : "tv";
    try {
        const resp = await httpGet(TMDB_BASE_URL + "/" + endpoint + "/" + tmdbId, {
            headers: auth.authHeaders,
            params: Object.assign({}, auth.authParams, {
                language: ctx.tmdbLanguage || "he-IL"
            })
        });
        const data = resp && resp.data;
        if (!data) return null;
        return data.name || data.title || data.original_name || data.original_title || null;
    } catch (error) {
        if (ctx.logger) ctx.logger.warn("getTitleFromTmdbId error for " + tmdbId + ": " + error.message);
        return null;
    }
}

function catalogEntries(catalog) {
    if (!catalog) return [];
    if (typeof catalog.getList === "function") {
        return Object.values(catalog.getList() || {});
    }
    if (Array.isArray(catalog)) return catalog;
    return Object.values(catalog);
}

function seriesTmdbId(entry) {
    if (!entry) return null;
    if (entry.meta && entry.meta.tmdbId != null) return entry.meta.tmdbId;
    if (entry.tmdbId != null) return entry.tmdbId;
    return null;
}

function findSeriesByTmdbId(catalog, tmdbId) {
    if (!tmdbId) return null;
    if (catalog && typeof catalog.findSeriesByTmdbId === "function") {
        const found = catalog.findSeriesByTmdbId(tmdbId);
        if (found) return found;
    }
    for (const entry of catalogEntries(catalog)) {
        if (tmdbIdsEqual(seriesTmdbId(entry), tmdbId)) return entry;
    }
    return null;
}

function findSeriesByTitles(catalog, titles) {
    let best = null;
    let bestScore = 0;
    for (const entry of catalogEntries(catalog)) {
        const localName = entry && (entry.name || (entry.meta && entry.meta.name));
        for (const title of titles || []) {
            const score = scoreTitleMatch(localName, title);
            if (score > bestScore && score >= 75) {
                bestScore = score;
                best = entry;
                if (score === 100) return best;
            }
        }
    }
    return best;
}

function videoSeasonEpisode(video) {
    const season = (video && video.season != null && video.season !== "") ? parseInt(video.season, 10) : 1;
    let episode = 1;
    if (video && video.episode) episode = parseInt(video.episode, 10);
    else if (video && video.number) episode = parseInt(video.number, 10);
    else if (video && video.id) {
        const parts = String(video.id).split(":");
        episode = parseInt(parts[parts.length - 1], 10);
    }
    return { season, episode };
}

function findEpisodeInSeries(series, season, episode) {
    const videos = (series && series.meta && series.meta.videos) || (series && series.videos) || [];
    return videos.find(video => {
        if (!hasNumberedSeason(video)) return false;
        const se = videoSeasonEpisode(video);
        return se.season === season && se.episode === episode;
    }) || null;
}

async function videosForSeries(catalog, series) {
    if (!series) return [];
    if (catalog && typeof catalog.getMetaById === "function") {
        const meta = await catalog.getMetaById(series.id);
        if (meta && Array.isArray(meta.videos) && meta.videos.length) return meta.videos;
    }
    return (series.meta && series.meta.videos) || series.videos || [];
}

/**
 * Map a parsed external id onto a local series, then to an episode when
 * the request is episode-level or when purpose is "stream".
 *
 * purpose "meta" + series-level id -> local series id (all episodes).
 * purpose "stream" or episode-level id -> local episode id.
 */
async function resolveExternalId(id, type, ctx = {}) {
    const parsed = parseExternalId(id);
    if (!parsed) return null;

    const purpose = ctx.purpose || "meta";
    let tmdbId = parsed.tmdbId;
    let titles = [];

    if (parsed.kind === "imdb") {
        const lookup = await lookupImdb(parsed.imdbId, type, ctx);
        if (!lookup) return null;
        tmdbId = lookup.tmdbId;
        titles = lookup.titles || [];
        if (!tmdbId && titles.length && ctx.tmdbApiKey) {
            for (const title of titles) {
                const hits = await searchTmdbIdsByTitle(title, type, ctx);
                const match = hits.find(hit => hit.titles.some(t => titles.some(want => scoreTitleMatch(t, want) >= 75)));
                if (match && match.tmdbId) {
                    tmdbId = match.tmdbId;
                    titles = uniqueStrings(titles.concat(match.titles));
                    break;
                }
            }
        }
    }

    let series = tmdbId ? findSeriesByTmdbId(ctx.catalog, tmdbId) : null;

    if (!series && tmdbId) {
        const tmdbTitle = ctx.getTitleFromTmdbId
            ? await ctx.getTitleFromTmdbId(tmdbId, type)
            : await getTitleFromTmdbId(tmdbId, type, ctx);
        if (tmdbTitle) titles = uniqueStrings(titles.concat([tmdbTitle]));
    }

    if (!series && titles.length) {
        series = findSeriesByTitles(ctx.catalog, titles);
    }

    if (!series) return null;

    const seriesLevelRequest = parsed.seriesLevel && purpose !== "stream";
    if (seriesLevelRequest) {
        return {
            localId: series.id,
            seriesId: series.id,
            seriesLevel: true,
            tmdbId: tmdbId || seriesTmdbId(series),
            parsed
        };
    }

    const season = parsed.season || 1;
    const episode = parsed.episode || 1;

    if (tmdbId && ctx.catalog && typeof ctx.catalog.findEpisodeByTmdbSeriesAndSeEp === "function") {
        const direct = ctx.catalog.findEpisodeByTmdbSeriesAndSeEp(Number(tmdbId), season, episode);
        if (direct && direct.video && direct.video.id) {
            return {
                localId: direct.video.id,
                seriesId: series.id,
                seriesLevel: false,
                tmdbId: tmdbId,
                parsed
            };
        }
    }

    const videos = await videosForSeries(ctx.catalog, series);
    const matched = findEpisodeInSeries({ meta: { videos } }, season, episode);
    if (matched && matched.id) {
        return {
            localId: matched.id,
            seriesId: series.id,
            seriesLevel: false,
            tmdbId: tmdbId || seriesTmdbId(series),
            parsed
        };
    }

    return null;
}

/**
 * Series meta helper used by tests and by the addon: resolve an external
 * id and return the videos Stremio should see.
 */
async function videosForExternalMeta(id, type, ctx = {}) {
    const resolved = await resolveExternalId(id, type, Object.assign({}, ctx, { purpose: "meta" }));
    if (!resolved) return { resolved: null, videos: [] };
    const videos = await videosForSeries(ctx.catalog, { id: resolved.seriesId, meta: {} });
    if (resolved.seriesLevel) {
        return { resolved, videos };
    }
    const parsed = resolved.parsed;
    const season = parsed.season || 1;
    const episode = parsed.episode || 1;
    return {
        resolved,
        videos: videos.filter(video => {
            const se = videoSeasonEpisode(video);
            return se.season === season && se.episode === episode;
        })
    };
}

module.exports = {
    parseExternalId,
    tmdbIdsEqual,
    normalizeTitle,
    scoreTitleMatch,
    lookupImdb,
    searchTmdbIdsByTitle,
    getTitleFromTmdbId,
    findSeriesByTmdbId,
    findSeriesByTitles,
    resolveExternalId,
    videosForExternalMeta,
    defaultHttpGet
};
