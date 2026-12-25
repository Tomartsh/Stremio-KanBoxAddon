/**
 * Podcast catalogs and on-demand streams.
 */

// Stremio catalog id -> dataset subtypes.
// Kan 88 is subtype "8" (DatabaseManager scraper kan88). Also accept
// "kan88" and "88" in case rows were stored under the database key.
// KanKidsPods (הסכתים לילדים) is subtype "h", published by the
// kankidspodcasts scraper. KanPodcasts is "p".
const PODCAST_CATALOG_SUBTYPES = {
    KanPodcasts: ["p"],
    Kan88: ["8", "kan88", "88"],
    KanKidsPods: ["h"]
};

/** Dataset subtypes for a podcast catalog id, or null for an unknown id. */
function podcastSubtypesForCatalog(catalogId) {
    return Object.prototype.hasOwnProperty.call(PODCAST_CATALOG_SUBTYPES, catalogId)
        ? PODCAST_CATALOG_SUBTYPES[catalogId].slice()
        : null;
}

// The kanpodcasts scraper now publishes "p". Older rows and ZIP exports may
// still carry "h" for kids podcasts. A stored value outside these two, or
// none, is "p". Kids podcasts from the kankidspodcasts scraper map to "h".
const KAN_PODCASTS_SUBTYPES = ["p", "h"];

function kanPodcastsSubtype(stored) {
    return KAN_PODCASTS_SUBTYPES.includes(stored) ? stored : "p";
}

// Series whose episode pages are scraped without streams. The stream is
// read from the episode page when someone plays it.
const ON_DEMAND_STREAM_PREFIXES = [
    "il_kan_digital_",
    "il_kan_podcasts_",
    "il_kan_kidspodcasts_", // a kids show with no Kan podcast, scraped from kankids.org.il
    "il_kan_kan88_"
];

function usesOnDemandStreams(id) {
    const value = String(id || "");
    return ON_DEMAND_STREAM_PREFIXES.some((prefix) => value.startsWith(prefix));
}

module.exports = {
    PODCAST_CATALOG_SUBTYPES,
    KAN_PODCASTS_SUBTYPES,
    kanPodcastsSubtype,
    ON_DEMAND_STREAM_PREFIXES,
    podcastSubtypesForCatalog,
    usesOnDemandStreams
};
