const { addonBuilder } = require("stremio-addon-sdk");
const AdmZip = require("adm-zip");
const axios = require('axios');
const log4js = require("./classes/logger");

const srList = require("./classes/srList");
const {fetchData, resolveStreamUrl} = require("./classes/utilities.js");
const databaseManager = require("./classes/DatabaseManager");
const { loadStatus } = require("./classes/loadStatus");
const { createCatalogRefresh } = require("./classes/catalogRefresh");

const { URL_JSON_BASE, MAKO } = require("./classes/constants.js");
const { zipFilesToLoad, seriesEntriesFromZipJson, seriesArtwork, applyZipSubtype } = require("./classes/zipSources");
const { podcastSubtypesForCatalog, usesOnDemandStreams } = require("./classes/podcastCatalogs");
const { ensureLiveChannels, shapeLiveGuideMeta, liveChannelIdFromRequest } = require("./classes/liveChannels");
const { isLiveChannelId, resolveLiveStreams } = require("./classes/liveStreamResolver");
const { ensureEpg, parseGuideDate, EPG_CACHE_HINTS } = require("./classes/liveEpg");
const { repairTitle } = require("./classes/repairTitle");
const { currentOrigin } = require("./classes/requestOrigin");
const { orderedMakoStreams, cdnForStream, hasMakoToken } = require("./classes/makoCdn");
const { parseExternalId, resolveExternalId } = require("./classes/externalIds");
const { filterByGenre, pageMetas, metasMatchingIds, sortMetasByName } = require("./classes/catalogOrder");
const {
	newCatalogManifestEntries,
	newCatalogById,
	selectNewCatalog,
	loadOverrides,
	NEW_CATALOG_SUBTYPES
} = require("./classes/contentClass");

require("dotenv").config({ path: require("path").join(__dirname, ".env") });

var logger = log4js.getLogger("addon");

const genreOverrides = loadOverrides();
if (genreOverrides.error) {
	logger.warn("content class overrides were not applied: " + genreOverrides.error.message);
}

const listSeries = new srList();
listSeries.setDatabaseManager(databaseManager);  // Enable lazy loading

// Data loading promise - resolves when all ZIP data is downloaded and parsed.
// In serverless (Vercel), request handlers await this before responding.
const dataReady = getJSONFile().catch(error => {
    logger.error("Failed to load data: " + error.message);
    logger.error("Stack: " + error.stack);
});

// Docs: https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/manifest.md
const manifest = {
	"id": "community.StremioIsraeliTV",
	"version": "1.4.0",
    "logo": "https://raw.githubusercontent.com/tomartsh/Stremio-KanBoxAddon/main/assets/IdanPlus.jpg",
		"catalogs": [
			// סדרות חדשות and ריאליטי חדש, ahead of the per-channel catalogs.
			...newCatalogManifestEntries(),
		{
			type: "tv",
			id: "TV_Broadcast",
			name: "שידורים חיים",
			extra: [
				{ name: "search", isRequired: false },
				{ name: "skip", isRequired: false },
				{ name: "date", isRequired: false }
			]
		},
		{
			type: "series",
			id: "kanDigital",
			name: "כאן 11 דיגיטל",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false},
				{name: "skip", isRequired: false}
			]
		},
        {
			type: "series",
			id: "MakoVOD",
			name: "תוכניות ערוץ 12",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false},
				{name: "skip", isRequired: false}
			]
		},
        {
			type: "series",
			id: "ReshetVOD",
			name: "תוכניות ערוץ 13",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false},
				{name: "skip", isRequired: false}
			]
		},
        {
			type: "series",
			id: "Sport5VOD",
			name: "תוכניות ספורט 5",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false},
				{name: "skip", isRequired: false}
			]
		},
        {
			type: "series",
			id: "Sport1VOD",
			name: "תוכניות ספורט 1",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false},
				{name: "skip", isRequired: false}
			]
		},
        {
			type: "series",
			id: "i24NewsVOD",
			name: "i24NEWS",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false, options: ["Hebrew", "English", "French", "Arabic"]},
				{name: "skip", isRequired: false}
			]
		},
        {
			type: "series",
			id: "ch9VOD",
			name: "Channel 9 VOD",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false, options: ["9 канал", "Детективы и мистика", "Истории про любовь"]},
				{name: "skip", isRequired: false}
			]
		},
		{
			type: "series",
			id: "KanArchive",
			name: "כאן 11 ארכיב",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false},
				{name: "skip", isRequired: false}
			]
		},
		{
			type: "series",
			id: "KanKids",
			name: "כאן 11 ילדים",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false},
				{name: "skip", isRequired: false}
			]
		},
        {
			type: "series",
			id: "KanTeens",
			name: "כאן 11 נוער",
			extra: [
				{name: "search", isRequired: false},
				{name: "genre", isRequired: false},
				{name: "skip", isRequired: false}
			]
		},
        {
            type: "Podcasts",
            id: "Kan88",
            name: "כאן 88 הסכתים",
            extra: [
                { name: "search", isRequired: false },
                { name: "skip",   isRequired: false },
                { name: "sort",   isRequired: false, options: [
                    "name",
                    "name_desc"
                ]}
            ]
        },
        {
            type: "Podcasts",
            id: "KanPodcasts",
            name: "כאן הסכתים",
            extra: [
                { name: "search", isRequired: false },
                { name: "skip",   isRequired: false },
                { name: "sort",   isRequired: false, options: [
                    "name",        // A-Z
                    "name_desc"    // Z-A
                ]}
            ]
        },
        {
            type: "Podcasts",
            id: "KanKidsPods",
            name: "הסכתים לילדים",
            extra: [
                { name: "search", isRequired: false },
                { name: "skip",   isRequired: false },
                { name: "sort",   isRequired: false, options: [
                    "name",
                    "name_desc"
                ]}
            ]
        }
	],
	"resources": [
		"catalog",
		"stream",
		"meta"
	],
	"idPrefixes": [
		"il_",
		"tmdb:",
		"tt"
	],
	"types": [
		"series",
		"tv",
        "Podcasts"
	],
	"name": "Israeli Channels",
	"description": "Israeli channels live and VOD",
	"behaviorHints": {
		"epgProvider": true
	}
}

loadStatus.setVersion(manifest.version);

const builder = new addonBuilder(manifest)

// TMDB-based search integration (optional).
// We query TMDB for the user's query, then match returned (localized) titles back to
// your existing locally-scraped metas so that stream resolution still works.
const TMDB_API_KEY = process.env.TMDB_API_KEY || "";
const authHeaders = {};
const authParams = {};

if (TMDB_API_KEY) {
	let rawKey = TMDB_API_KEY.trim();
	// TMDB v4 access tokens are JWTs starting with eyJ
	if (rawKey.startsWith("Bearer ")) {
		authHeaders["Authorization"] = rawKey;
	} else if (rawKey.startsWith("eyJ")) {
		authHeaders["Authorization"] = `Bearer ${rawKey}`;
	} else {
		authParams["api_key"] = rawKey;
	}
}

const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const TMDB_LANGUAGE = process.env.TMDB_LANGUAGE || "he-IL";
const tmdbSearchCache = new Map(); // key => { ts, titles }
const TMDB_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

function normalizeTitle(input) {
	let title = repairTitle(input);
	return (title || "")
		.toString()
		.normalize('NFKC') // Normalize Unicode (e.g., Hebrew final letters, nikkud)
		.toLowerCase()
		// Remove common prefixes like od-keshet/, kan-digital/, etc.
		.replace(/^[a-z0-9\-]+\//, "")
		// Keep letters/numbers/spaces (works for Hebrew too)
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function scoreTitleMatch(localName, tmdbTitle) {
	const a = normalizeTitle(localName);
	const b = normalizeTitle(tmdbTitle);
	if (!a || !b) return 0;
	if (a === b) return 100;
	// Substring match gives strong signal
	if (a.includes(b) || b.includes(a)) return 75;

	// Token overlap (Jaccard-ish)
	const tokensA = new Set(a.split(" ").filter(Boolean));
	const tokensB = new Set(b.split(" ").filter(Boolean));
	if (tokensA.size === 0 || tokensB.size === 0) return 0;

	let intersection = 0;
	for (const t of tokensA) {
		if (tokensB.has(t)) intersection++;
	}
	const union = new Set([...tokensA, ...tokensB]).size;
	if (union === 0) return 0;

	const j = intersection / union; // 0..1
	return Math.round(j * 70); // cap at 70-ish (substring already handled above)
}

function externalIdContext(purpose) {
	return {
		purpose: purpose,
		catalog: listSeries,
		tmdbApiKey: TMDB_API_KEY,
		tmdbLanguage: TMDB_LANGUAGE,
		logger: logger
	};
}

/**
 * Search TMDB for a query and return both titles and TMDB IDs.
 * @returns {Object} { titles: string[], tmdbIds: number[] } or empty arrays on failure
 */
async function getTmdbTitlesForQuery(query) {
	if (!TMDB_API_KEY) return { titles: [], tmdbIds: [] };
	const normalizedQuery = normalizeTitle(query);
	if (!normalizedQuery) return { titles: [], tmdbIds: [] };

	const cacheKey = normalizedQuery;
	const cached = tmdbSearchCache.get(cacheKey);
	if (cached && (Date.now() - cached.ts) < TMDB_CACHE_TTL_MS) {
		return cached;
	}

	try {
		const resp = await axios.get(`${TMDB_BASE_URL}/search/multi`, {
			timeout: 15000,
			headers: authHeaders,
			params: {
				...authParams,
				query,
				language: TMDB_LANGUAGE,
				include_adult: false,
				page: 1
			}
		});

		const results = (resp && resp.data && Array.isArray(resp.data.results)) ? resp.data.results : [];
		const titles = [];
		const tmdbIds = [];
		const seen = new Set();
		for (const r of results) {
			const t = r && (r.name || r.title || r.original_name || r.original_title);
			if (!t) continue;
			const nt = normalizeTitle(t);
			if (!nt || seen.has(nt)) continue;
			seen.add(nt);
			titles.push(t);
			// Collect TMDB ID for cross-referencing with local metas
			if (r.id) tmdbIds.push(r.id);
			if (titles.length >= 15) break;
		}

		const result = { titles, tmdbIds };
		tmdbSearchCache.set(cacheKey, { ts: Date.now(), ...result });
		return result;
	} catch (e) {
		logger.warn("TMDB search failed, falling back to local search: " + e.message);
		return { titles: [], tmdbIds: [] };
	}
}

async function searchMetasByTmdb(subtype, localMetas, search, limit) {
		logger.debug(`searchMetasByTmdb => Called with subtype=${subtype}, search="${search}", TMDB_API_KEY=${TMDB_API_KEY ? 'SET' : 'NOT SET'}`);
		// Guardrails: only engage TMDB for a real query (not wildcard / not missing key)
		if (!TMDB_API_KEY) {
			logger.debug("searchMetasByTmdb => Returning null: No TMDB_API_KEY");
			return null;
		}
		if (!search || search === "*" || search === "undefined") {
			logger.debug(`searchMetasByTmdb => Returning null: Invalid search "${search}"`);
			return null;
		}
		const tmdbResult = await getTmdbTitlesForQuery(search);
		const tmdbTitles = tmdbResult.titles || [];
		const tmdbIds = tmdbResult.tmdbIds || [];
	if (!tmdbTitles || tmdbTitles.length === 0) return null;
		logger.debug(`searchMetasByTmdb => TMDB returned ${tmdbTitles.length} titles, ${tmdbIds.length} IDs`);


	// Build a Set of TMDB IDs for O(1) lookup
	const tmdbIdSet = new Set(tmdbIds);

	// Score each local meta against all TMDB titles, keep the best score per meta.
	// localMetas are objects like { id, name, type, videos, ... }.
	const scored = localMetas
		.map(meta => {
			// FIRST: Exact TMDB ID match (most reliable)
			const metaTmdbId = meta.tmdbId;
			if (metaTmdbId && tmdbIdSet.has(metaTmdbId)) {
				return { meta, score: 100 };
			}

			// SECOND: Fallback to fuzzy title matching
			const localName = meta && meta.name ? meta.name : "";
			let best = 0;
			for (const t of tmdbTitles) {
				best = Math.max(best, scoreTitleMatch(localName, t));
				if (best >= 100) break;
			}
			return { meta, score: best };
		})
		// Keep only strong matches: exact TMDB ID (100) or title substring (75).
		// Loose token-overlap (< 75) pulls in unrelated shows for generic queries.
		.filter(x => x.score >= 75);
		logger.debug(`searchMetasByTmdb => Filtered to ${scored.length} matches with score >= 75`);


	scored.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score;
		const nameA = (a.meta && a.meta.name ? a.meta.name : "").toLowerCase();
		const nameB = (b.meta && b.meta.name ? b.meta.name : "").toLowerCase();
		return nameA.localeCompare(nameB);
	});

	const ret = scored.slice(0, limit).map(x => x.meta);
	return ret;
}

// Keep catalog order: local name hits and TMDB hits are a filter over the
// already-sorted list, not a new ranking.
async function matchesInCatalogOrder(sortedMetas, subtype, search, limit) {
	const ids = new Set();
	const searchTerm = repairTitle(search).normalize("NFKC").toLowerCase();
	for (const meta of sortedMetas) {
		const name = meta && meta.name ? repairTitle(meta.name).normalize("NFKC").toLowerCase() : "";
		if (name.includes(searchTerm) && meta.id) ids.add(meta.id);
	}
	const tmdbMetas = await searchMetasByTmdb(subtype, sortedMetas, search, limit);
	if (tmdbMetas && tmdbMetas.length > 0) {
		for (const meta of tmdbMetas) {
			if (meta && meta.id) ids.add(meta.id);
		}
	}
	return metasMatchingIds(sortedMetas, ids);
}

	builder.defineCatalogHandler(async (args) => {
		const { type, id } = args;
		const extra = args.extra || {};
		logger.debug(
	        "request for catalogs RAW: " + JSON.stringify(args)
	    );
		logger.debug(
	        "parsed: type=" + type + " id=" + id + " search=" + (extra?.search)
	    );

	var metas = [];
    var search;

    if ((extra.search == "undefined") || (extra.search == null)){
        search = "*";
    } else {
        search = extra.search.trim();
    }

	switch(type) {
		case "tv":
			// Keep existing behavior: live TV browsing (no TMDB search).
			// The daily guide is cached; a failed fetch leaves descriptions unchanged.
			await ensureEpg({ logger });
			metas = listSeries.getMetasByType("tv");
			break;
	       case "series":
			// Cross-source catalogs: Kan Digital, Mako, and Reshet, newest
			// episode within 180 days. Drama and suspense, reality, then lifestyle.
			const newCatalog = newCatalogById(id);
			if (newCatalog) {
				const pool = listSeries.getMetasBySubtypes(NEW_CATALOG_SUBTYPES);
				const selected = selectNewCatalog(pool, newCatalog.contentClass, {
					overrides: genreOverrides
				});
				if (search === "*" || search === "undefined") {
					metas = selected;
				} else {
					metas = await matchesInCatalogOrder(selected, newCatalog.id, search, 200);
				}
				break;
			}
			// Map Stremio catalog id -> your dataset subtype
			let seriesSubtype = null;
			if (id == "kanDigital"){
				seriesSubtype = "d";
			} else if (id == "MakoVOD"){
				seriesSubtype = "m";
			} else if (id == "ReshetVOD"){
				seriesSubtype = "r";
			} else if (id == "Sport5VOD"){
				seriesSubtype = "s";
			} else if (id == "Sport1VOD"){
				seriesSubtype = "1";
			} else if (id == "i24NewsVOD"){
				seriesSubtype = "i";
			} else if (id == "ch9VOD"){
				seriesSubtype = "9";
			} else if (id == "KanArchive"){
				seriesSubtype = "a";
			} else if (id == "KanKids"){
				seriesSubtype = "k";
			} else if (id == "KanTeens"){
				seriesSubtype = "`n";
			}

			// Catalog order is fixed at load time. Search widens the match set
			// (local name, then TMDB) and keeps that order.
			if (!seriesSubtype) {
				metas = [];
			} else {
				const sorted = listSeries.getMetasBySubtype(seriesSubtype);
				if (search === "*" || search === "undefined") {
					metas = sorted;
				} else {
					metas = await matchesInCatalogOrder(sorted, seriesSubtype, search, 200);
				}
			}
            break;
        case "Podcasts":
			// Stremio catalog id -> dataset subtypes (classes/podcastCatalogs.js).
			const podcastsSubtypes = podcastSubtypesForCatalog(id);

			if (!podcastsSubtypes) {
				metas = [];
			} else {
				const sorted = listSeries.getMetasBySubtypes(podcastsSubtypes);
				if (search === "*" || search === "undefined") {
					metas = sorted;
				} else {
					metas = await matchesInCatalogOrder(sorted, podcastsSubtypes[0], search, 1000);
				}
			}
            break;

    }
	if (metas == undefined){
		logger.debug("defineCatalogHandler => empty metas object!");
		metas = [];
	}

	// Genre narrows the already-ordered list. Podcast name sorting is only
	// applied when the client asks for it; the loaded order is newest-first.
	// Skip then takes a page of that list. A missing skip is the first page,
	// so a later skip does not repeat items already returned.
	if (type === "series" || type === "Podcasts") {
		if (extra && extra.genre != null) {
			metas = filterByGenre(metas, extra.genre);
		}
		if (type === "Podcasts" && extra && (extra.sort === "name" || extra.sort === "name_desc")) {
			metas = sortMetasByName(metas, extra.sort);
		}
		metas = pageMetas(metas, extra && extra.skip);
	}

	if (type === "tv") {
		const skip = extra && extra.skip;
		const parsedSkip = parseInt(skip || 0, 10);
		const start = Number.isFinite(parsedSkip) && parsedSkip > 0 ? parsedSkip : 0;
		if (extra && extra.date) {
			// Native EPG guide page. `date` is a UTC calendar day. Pagination
			// ends only when skip is past the channel list: a short page is
			// not treated as the last one.
			if (!parseGuideDate(extra.date) || start >= metas.length) {
				return Promise.resolve(Object.assign({ metasDetailed: [] }, EPG_CACHE_HINTS));
			}
			const page = pageMetas(metas, skip);
			const metasDetailed = page.map(meta => {
				const guide = shapeLiveGuideMeta(meta, extra.date);
				if (guide && guide.name) guide.name = repairTitle(guide.name);
				if (guide && guide.description) guide.description = repairTitle(guide.description);
				if (guide && Array.isArray(guide.videos)) {
					guide.videos.forEach(video => {
						if (video.title) video.title = repairTitle(video.title);
						if (video.overview) video.overview = repairTitle(video.overview);
					});
				}
				return guide;
			});
			return Promise.resolve(Object.assign({ metasDetailed: metasDetailed }, EPG_CACHE_HINTS));
		}
		metas = pageMetas(metas, skip);
	}

	// BANDWIDTH OPTIMIZATION: Strip videos from catalog responses
	// Catalog responses should only contain metadata, not full video lists.
	// This reduces catalog size by ~95%% (from 1MB to ~50KB for podcasts).
	// Stremio will fetch videos separately via defineMetaHandler when needed.
	metas = metas.map(meta => {
		const { videos, ...metaWithoutVideos } = meta;
		return metaWithoutVideos;
	});

	// Fix Hebrew text issues in metadata before returning
	if (metas && Array.isArray(metas)) {
		metas.forEach(item => {
			if (item.name) item.name = repairTitle(item.name);
			if (item.description) item.description = repairTitle(item.description);
		});
	}

	if (type === "tv") {
		return Promise.resolve(Object.assign({ metas: metas }, EPG_CACHE_HINTS));
	}

	return Promise.resolve({metas});
})

builder.defineMetaHandler(async ({type, id}) => {
	const originalRequestId = id;
	logger.debug("defineMetaHandler=> request for meta: "+type+" "+id);

	// Handle IMDb (tt) and TMDB ids. Series-level requests stay series-level
	// so meta returns every episode; episode-level requests map to one video.
	if (parseExternalId(id)) {
		const resolved = await resolveExternalId(id, type, externalIdContext("meta"));
		if (resolved && resolved.localId) {
			id = resolved.localId;
			logger.debug("defineMetaHandler => External ID mapped to local ID: " + id);
		} else if (id.startsWith("tt")) {
			logger.debug("defineMetaHandler => Could not convert IMDb ID: " + originalRequestId);
			return Promise.resolve({ meta: { id: originalRequestId, type: type, videos: [] } });
		} else {
			logger.debug("defineMetaHandler => No local mapping found for TMDB ID: " + originalRequestId);
			return Promise.resolve({ meta: null });
		}
	}

	const liveMetaId = liveChannelIdFromRequest(id);
	if (liveMetaId) {
		id = liveMetaId;
	}

	if (isLiveChannelId(id) || liveMetaId) {
		await ensureEpg({ logger });
	}

	var meta = await listSeries.getMetaById(id);

	// Episode-level ID fallback: getMetaById may fail because series is stored under base ID
	if ((!meta || !meta.id) && id.includes(":") && !liveChannelIdFromRequest(id)) {
		const seriesId = id.split(":")[0];
		logger.debug("defineMetaHandler => Episode-level ID, trying series: " + seriesId);
		meta = await listSeries.getMetaById(seriesId);
		if (meta && meta.id) {
			meta = Object.assign({}, meta, { id: id });
			const season = parseInt(id.split(":")[1], 10);
			const episodeNum = id.split(":")[2] ? parseInt(id.split(":")[2], 10) : null;
			if (meta.videos && Array.isArray(meta.videos)) {
				meta.videos = meta.videos.filter(v => {
					const vSeason = (v.season != null && v.season !== "") ? parseInt(v.season, 10) : 1;
					const vEp = (v.episode != null && v.episode !== "") ? parseInt(v.episode, 10) : null;
					return vSeason === season && (episodeNum === null || vEp === episodeNum);
				});
			}
		}
	}

	logger.debug("defineMetaHandler => meta subtype: " + (meta ? meta.subtype : "undefined"));

	// For Mako content, remove embedded streams from video objects.
	// Mako streams need runtime token resolution via the stream handler,
	// so embedded (tokenless) streams would show as broken duplicates.
	if (id.startsWith("il_mako_") && meta.videos) {
		meta = Object.assign({}, meta);
		meta.videos = meta.videos.map(v => {
			if (v.streams) {
				var copy = Object.assign({}, v);
				delete copy.streams;
				return copy;
			}
			return v;
		});
	}

	// Fix Hebrew text issues in metadata before returning

	// Return all episodes: meta requests have no paging (Stremio/Nuvio never fetch
	// more), so trimming the list hid every episode past the 50th.

	if (meta && meta.name) meta.name = repairTitle(meta.name);
	if (meta && meta.description) meta.description = repairTitle(meta.description);
	if (meta && meta.videos && Array.isArray(meta.videos)) {
		meta.videos.forEach(v => {
			if (!v) return;
			if (v.name) v.name = repairTitle(v.name);
			if (v.title) v.title = repairTitle(v.title);
			if (v.description) v.description = repairTitle(v.description);
			if (v.overview) v.overview = repairTitle(v.overview);
			if (v.streams) delete v.streams;
		});
	}

    	// Preserve original request ID so Stremio can correlate our addon to this content
 if (meta && meta.id && originalRequestId !== meta.id) {
  meta = Object.assign({}, meta, { id: originalRequestId });
 }

 // PRE-WARM STREAM CACHE: For kanDigital series, proactively resolve the first
 // few episode streams in the background while the user browses the episode list.
 // By the time they click play, the stream is already cached — instant playback.
 if (meta && meta.videos && Array.isArray(meta.videos) && meta.videos.length > 0) {
  const seriesId = id.split(":")[0];
  const isKanDigital = seriesId.startsWith("il_kan_digital_");
  if (isKanDigital) {
   // Fire-and-forget: resolve first 3 episodes in the background
   const episodesToPreWarm = meta.videos.slice(0, 3);
   for (const video of episodesToPreWarm) {
    if (video.episodeLink && video.id) {
    	// Don't await — run in background
    	resolveStreamUrl(video.episodeLink).catch(err => {
    		logger.debug(`defineMetaHandler => Pre-warm failed for ${video.id}: ${err.message}`);
    	});
    }
   }
  }
 }

 if (meta && (meta.type === "tv" || isLiveChannelId(meta.id) || liveChannelIdFromRequest(originalRequestId))) {
  if (meta.behaviorHints) {
   delete meta.behaviorHints.defaultVideoId;
  }
  return Promise.resolve(Object.assign({ meta: meta }, EPG_CACHE_HINTS));
 }

 return Promise.resolve({ meta: meta })
});

/**
 * Resolve Mako stream URLs by fetching entitlement tokens and resolving sub-stream URLs.
 * Stremio's HLS player can't handle token-protected relative sub-stream paths,
 * so we fetch the master m3u8 and return direct absolute sub-stream URLs.
 * CDN is detected from the stream URL host so Akamai gets an hdnea token
 * and AWS/CloudFront gets a token= ticket, regardless of database order.
 */
// In-memory cache for pre-fetched and rewritten m3u8 playlists
const m3u8Cache = new Map();
let m3u8Counter = 0;

/**
 * Load stored (untokened) Mako streams for a video id from memory, or from
 * the database when lazy loading has not filled them in yet. CDN is taken
 * from the URL host so Supabase rows, which do not store CDN, are not all
 * treated as Akamai.
 */
async function loadMakoStreams(id) {
	var baseStreams = await listSeries.getStreamsById(id);

	if (!baseStreams || baseStreams.length === 0) {
		logger.debug("loadMakoStreams => Streams not in memory, querying database...");
		try {
			if (databaseManager.supabase) {
				const { data: streams } = await databaseManager.supabase
					.from('streams')
					.select('*')
					.eq('video_id', id);

				if (streams && streams.length > 0) {
					baseStreams = streams.map(s => ({
						url: s.url,
						name: s.title || 'Stream'
					}));
					logger.debug(`loadMakoStreams => Found ${baseStreams.length} streams in database`);
				}
			} else {
				logger.debug("loadMakoStreams => Database not available (ZIP fallback mode)");
			}
		} catch (error) {
			logger.error(`loadMakoStreams => Database query failed: ${error.message}`);
		}
	}

	if (!baseStreams || baseStreams.length === 0) {
		logger.warn("loadMakoStreams => No streams found for: " + id);
		return [];
	}

	return orderedMakoStreams(baseStreams);
}

/**
 * Preferred stored Mako stream: Akamai when present, otherwise AWS.
 */
async function findMakoEntry(id) {
	const ordered = await loadMakoStreams(id);
	return ordered[0] || null;
}

/**
 * Resolve a Mako VOD stream to a master playlist URL carrying a fresh
 * entitlement token. The token expires about 15 minutes after it is issued.
 * Returns { url, tokened } or null when the id has no stream.
 */
async function resolveMakoMasterUrl(id) {
	logger.debug("resolveMakoMasterUrl => resolving master URL for: " + id);

	var candidates = await loadMakoStreams(id);
	if (!candidates.length) {
		return null;
	}

	var lastFallback = null;
	for (var i = 0; i < candidates.length; i++) {
		var entry = candidates[i];
		var cdnName = cdnForStream(entry);
		lastFallback = { url: entry.url, tokened: false };

		try {
			var ticketUrl = MAKO.URL_ENTITLEMENT_SERVICES + "?et=gt&lp=" + encodeURIComponent(entry.url) + "&rv=" + cdnName;
			logger.debug("resolveMakoMasterUrl => Fetching " + cdnName + " ticket from: " + ticketUrl);
			var ticketObj = await fetchData(ticketUrl, true);

			if (!ticketObj || !ticketObj.tickets || ticketObj.tickets.length === 0) {
				logger.warn("resolveMakoMasterUrl => No " + cdnName + " ticket returned");
				continue;
			}

			var ticketRaw = ticketObj.tickets[0].ticket;
			var ticket = decodeURIComponent(ticketRaw);
			var resolvedUrl = ticketObj.tickets[0].url;
			if (!resolvedUrl || resolvedUrl.startsWith("/")) {
				resolvedUrl = entry.url;
			}
			var joiner = resolvedUrl.includes("?") ? "&" : "?";
			var masterUrl = resolvedUrl + joiner + ticket;

			logger.info("resolveMakoMasterUrl => Master URL: " + masterUrl);
			logger.info("resolveMakoMasterUrl => URL has token: " + hasMakoToken(masterUrl));
			if (hasMakoToken(masterUrl)) {
				return { url: masterUrl, tokened: true };
			}
		} catch (e) {
			logger.error("resolveMakoMasterUrl => " + cdnName + " error: " + e.message);
		}
	}

	return lastFallback;
}

/**
 * Mako VOD streams. A tokened master URL is only valid for about 15 minutes,
 * but clients keep stream responses longer than that (they cache them, and
 * reopen a saved stream to resume). So the stream points at this addon's
 * /play/mako/ route, which fetches a fresh token each time it is opened, and
 * no token is fetched here. Without a known public origin (no HTTP request),
 * the tokened URL is returned as before.
 */
async function resolveMakoStreams(id) {
	logger.debug("resolveMakoStreams => resolving streams for: " + id);

	var origin = currentOrigin();
	if (origin) {
		if (!(await findMakoEntry(id))) {
			return [];
		}
		var playUrl = origin + "/play/mako/" + encodeURIComponent(id) + ".m3u8";
		logger.info("resolveMakoStreams => Stream URL: " + playUrl);
		return [{ url: playUrl, name: "ערוץ 12", title: "Mako VOD" }];
	}

	var master = await resolveMakoMasterUrl(id);
	if (!master) {
		return [];
	}
	if (!master.tokened) {
		return [{ url: master.url, name: "Mako", title: "ערוץ 12" }];
	}
	return [{ url: master.url, name: "ערוץ 12", title: "Mako VOD" }];
}


builder.defineStreamHandler(async ({type, id}) => {
	logger.debug("defineStreamHandler => request for streams: " + type + " " + id);

	var streams = [];

	// Handle IMDb (tt) and TMDB ids. Stream requests are episode-level;
	// a series-level id still maps to S1E1 so a play without S/E can start.
	if (parseExternalId(id)) {
		const resolved = await resolveExternalId(id, type, externalIdContext("stream"));
		if (resolved && resolved.localId) {
			id = resolved.localId;
		} else {
			return Promise.resolve({ streams: [] });
		}
	}

	const liveChannelId = liveChannelIdFromRequest(id) || (isLiveChannelId(id) ? id : null);
	if (liveChannelId) {
		// Live TV URLs are resolved per request. Keshet tokens expire in minutes
		// and were never stored in Supabase. Native EPG playback uses the
		// channel id (`type === "tv"`); `channel` is kept for older clients.
		// A programme id maps back to that channel.
		streams = await resolveLiveStreams(liveChannelId, { logger });

	} else if (id.startsWith("il_mako_")) {
		// Mako VOD: resolve entitlement tokens for CDN-protected streams
		streams = await resolveMakoStreams(id);

	} else if (usesOnDemandStreams(id)) {
		// Kan Kids Podcasts publish stored Omny MP3 URLs. Prefer those when
		// present so playback skips episode-page scraping and video tokens.
		// Kan Digital, adult Kan podcasts, and Kan88 still resolve on demand
		// when no stream was stored.
		const stored = await listSeries.getStreamsById(id);
		if (stored && stored.length > 0) {
			streams = stored;
		} else {
			const video = await listSeries.getVideoById(id);
			if (video && video.episodeLink) {
				logger.info("defineStreamHandler => Resolving stream on-demand from: " + video.episodeLink);
				const resolvedStream = await resolveStreamUrl(video.episodeLink);
				if (resolvedStream && resolvedStream.url) {
					streams = [{
						url: resolvedStream.url,
						name: "Israeli Channels",
						title: resolvedStream.title || video.title || video.name,
						behaviorHints: {
							default: true,          // Mark as preferred stream
							bingeGroup: "kanDigital" // Group episodes for seamless binge-watching
						}
					}];
					logger.info("defineStreamHandler => Resolved stream for: " + (video.title || video.name));
				} else {
					logger.warn("defineStreamHandler => Failed to resolve stream for: " + id);
				}
			} else {
				logger.warn("defineStreamHandler => No episodeLink found for video: " + id);
			}
		}

	} else {
		// Sources with pre-fetched streams (kanarchive, kankids, kanteens,
		// reshet, sport5, sport1, i24news, ch9, etc.) keep the stored URL.
		// Sport 5, i24NEWS, and Channel 9 episode streams are direct HLS
		// playlists. Sport 1 episode streams are direct Walla HLS or MP4
		// URLs. None of these need a token or DRM step.
		streams = await listSeries.getStreamsById(id);
	}

	logger.debug("defineStreamHandler => Returning " + streams.length + " streams for: " + id);
	if (streams.length > 0) {
		logger.info("defineStreamHandler => stream found");
		logger.debug("defineStreamHandler => Stream URL: " + (streams[0].url || "MISSING"));
		logger.debug("defineStreamHandler => Full stream object: " + JSON.stringify(streams[0]));
	}
	return Promise.resolve({ streams: streams });
})

// New function to load data from database
async function loadDataFromDatabase(targetList = listSeries) {
    logger.info("loadDataFromDatabase => Attempting to load from database...");

    try {
        // Test database connection
        const connected = await databaseManager.testConnection();
        if (!connected) {
            throw new Error("Database connection failed");
        }

        // Get database stats
        const stats = await databaseManager.getStats();
        logger.info(`loadDataFromDatabase => Database stats: ${JSON.stringify(stats)}`);

        // Load all series metadata only (no videos/streams - lazy loaded on demand)
        logger.info("loadDataFromDatabase => Loading series metadata from database (lazy loading mode)...");
        const allSeries = await databaseManager.loadSeries({
            sort: 'latest_episode_date',
            order: 'desc',
            includeVideos: false  // Don't load videos/streams - will be lazy-loaded
        });

        if (allSeries.length === 0) {
            throw new Error("No series found in database");
        }

        let releaseDates = new Map();
        try {
            releaseDates = await databaseManager.loadNewestReleasedBySeries();
        } catch (dateError) {
            logger.warn(`loadDataFromDatabase => Could not load episode dates: ${dateError.message}`);
        }

        logger.info(`loadDataFromDatabase => Retrieved ${allSeries.length} series from database, adding to list...`);

        // Add each series to listSeries
        let loadedCount = 0;
        let errorCount = 0;
        const subtypeCounts = {};

        for (const series of allSeries) {
            try {
                // Count subtypes for debugging
                subtypeCounts[series.subtype] = (subtypeCounts[series.subtype] || 0) + 1;
                const newestReleased = releaseDates.get(series.id);
                if (newestReleased) series.latestEpisodeDate = newestReleased;

                targetList.addItemByDetails(
                    series.id,
                    series.name,
                    series.poster,
                    series.description,
                    series.link,
                    series.background,
                    series.genres,
                    series.meta,
                    series.type,
                    series.subtype,
                    series.latestEpisodeDate
                );
                loadedCount++;
                if (loadedCount <= 20) { // Only log first 20 to reduce noise
                    logger.debug(`loadDataFromDatabase => Loaded series: ${series.name} (subtype: ${series.subtype})`);
                }
            } catch (error) {
                errorCount++;
                logger.error(`loadDataFromDatabase => Error loading series ${series.id} (${series.name}): ${error.message}`);
            }
        }

        // Log subtype distribution
        logger.info(`loadDataFromDatabase => Subtype distribution: ${JSON.stringify(subtypeCounts)}`);
        logger.info(`loadDataFromDatabase => Successfully loaded ${loadedCount} series, ${errorCount} errors`);

        // Verify series are accessible by subtype
        const debugSubtypes = ['d', 'm', 'r', 's', '1', 'i', '9', 'a', 'k', '`n', '8', 'p', 'h'];
        for (const st of debugSubtypes) {
            const count = targetList.getMetasBySubtype(st).length;
            logger.info(`loadDataFromDatabase => Verified subtype '${st}': ${count} series available`);
        }
    } catch (error) {
        logger.error(`loadDataFromDatabase => Fatal error: ${error.message}`);
        logger.error(`loadDataFromDatabase => Stack: ${error.stack}`);
        throw error; // Re-throw to trigger fallback
    }
}

// Recording must not change catalog loading or logging.
function recordLoadStatus(record) {
    try {
        record();
    } catch {
        // Ignore recorder failures.
    }
}

async function getJSONFile(){
    logger.info("getJSONFile => Starting data load...");
    recordLoadStatus(() => loadStatus.noteAttempt());

    // TRY DATABASE FIRST
    try {
        await loadDataFromDatabase();
        logger.info("getJSONFile => Successfully loaded all data from database");
        recordLoadStatus(() => loadStatus.noteDatabaseSuccess());
        ensureLiveChannels(listSeries);
        listSeries.sortLoadedCatalogs();
        ensureEpg({ logger }).catch(() => {});
        return;
    } catch (error) {
        logger.warn(`getJSONFile => Database load failed: ${error.message}`);
        logger.info("getJSONFile => Falling back to ZIP files...");
        recordLoadStatus(() => loadStatus.noteFallback(error));
    }

    // FALLBACK TO ZIP FILES
    logger.trace("getJSONFile => Loading from ZIP files");
    var jsonStr;
    var filesArray = zipFilesToLoad();
    for (var urlIndex in filesArray) {
        logger.debug("getJSONFile => Handling file " + filesArray[urlIndex]);
        var zipFileName = URL_JSON_BASE + filesArray[urlIndex];
        var jsonFileName = filesArray[urlIndex].split(".")[0] + ".json";
        try {
            var body = await axios.get(zipFileName, {
                responseType: 'arraybuffer'
            });
            const data = body.data;
            const zip = new AdmZip(data);
            jsonStr = zip.readAsText(jsonFileName);
            if ((jsonStr != undefined) && (jsonStr != '')){
                var jsonObj = JSON.parse(jsonStr);

                // Determine expected subtype/type from ZIP filename (e.g., "stremio-kandigital" -> "d"/"series")
                // Overrides incorrect values that may exist in scraped ZIP data
                var zipBaseName = filesArray[urlIndex].split(".")[0];
                // `{ timestamp, data: {} }` is a published empty archive. Kan 88
                // is in that state; loading it adds nothing. Supabase is the
                // primary source and is also empty for subtype 8 until
                // Stremio-KanBoxRepos republishes the scrape.
                var entries = seriesEntriesFromZipJson(jsonObj);
                if (entries.length === 0) {
                    logger.warn("getJSONFile => " + filesArray[urlIndex] + " has no series. The ZIP data object is empty.");
                    continue;
                }

                for (var value of entries) {

                    // Sanitize meta fields that may cause Stremio to reject data
                    if (value.meta) {
                        if (!Array.isArray(value.meta.genres)) {
                            value.meta.genres = [];
                        }
                        if (value.meta.videos) {
                            for (var v of value.meta.videos) {
                                if (v.released === "") delete v.released;
                                if (typeof v.season === "string") v.season = parseInt(v.season, 10) || 1;
                            }
                        }
                    }

                    // Subtype/type from the ZIP filename mapping fix incorrect scraped data.
                    // stremio-kanpodcasts keeps each series' own "p" or leftover "h".
                    // stremio-kankidspodcasts maps every series to "h".
                    applyZipSubtype(value, zipBaseName);

                    const artwork = seriesArtwork(value);
                    listSeries.addItemByDetails(value.id, value.name, artwork.poster, value.meta.description, value.link, artwork.background, value.meta.genres, value.meta, value.type, value.subtype, null);
                    logger.info(`getJSONFile => Writing series. Id: ${value.id} Subtype: ${value.subtype} link: ${value.link} name: ${value.name}`);
                }
            } else {
                logger.error(`getJSONFile => Cannot find the JSON data ${jsonFileName}. Please report this issue.`);
            }
        } catch (e) {
            logger.error("getJSONFile => Something went wrong. " + e);
        }
    }
    logger.info("getJSONFile => Completed loading from ZIP files (fallback mode)");
    ensureLiveChannels(listSeries);
    listSeries.sortLoadedCatalogs();
    ensureEpg({ logger }).catch(() => {});
}

async function reloadCatalogFromDatabase() {
    const pending = new srList();
    pending.setDatabaseManager(databaseManager);
    await loadDataFromDatabase(pending);
    ensureLiveChannels(pending);
    pending.sortLoadedCatalogs();
    ensureEpg({ logger }).catch(() => {});
    listSeries.replaceSeriesList(pending.getList());
    recordLoadStatus(() => loadStatus.noteDatabaseSuccess());
}

function startDailyCatalogCheck(options = {}) {
    const refresh = createCatalogRefresh({
        readSignal: () => databaseManager.readCatalogSignal(),
        reloadCatalog: reloadCatalogFromDatabase,
        status: loadStatus,
        logger,
        now: options.now
    });
    const afterLoad = dataReady.then(async () => {
        const result = await refresh.seed();
        return result;
    }).catch((error) => {
        logger.error("startDailyCatalogCheck => seed failed: " + error.message);
    });
    const task = refresh.start(options.schedule);
    return { refresh, task, afterLoad };
}

const addonInterface = builder.getInterface();
module.exports = addonInterface;
module.exports.m3u8Cache = m3u8Cache;
module.exports.dataReady = dataReady;
module.exports.resolveMakoMasterUrl = resolveMakoMasterUrl;
module.exports.reloadCatalogFromDatabase = reloadCatalogFromDatabase;
module.exports.startDailyCatalogCheck = startDailyCatalogCheck;
