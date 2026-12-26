/**
 * Live TV channel catalog.
 *
 * Supabase stores these channels, but several posters were saved from a
 * broken scraper expression (NaN / doubled asset URLs). This module is the
 * source of the ids Stremio already uses, plus posters that actually exist.
 * Stream URLs are resolved separately and are not stored here.
 *
 * `epgId` is the key in the daily fishenzon-epg JSON. Catalog and meta
 * descriptions pick up Now Playing / Up Next from that guide when it is
 * cached. A missing guide leaves the original description unchanged.
 */

const {
    enrichLiveDescription,
    programmesForEpgId,
    programmesOverlappingUtcDay,
    nearbyProgrammes
} = require("./liveEpg");

const ASSET_BASE = "https://raw.githubusercontent.com/tomartsh/Stremio-KanBoxAddon/main/assets/";
const IDAN_IMAGE_BASE = "https://raw.githubusercontent.com/Fishenzon/repo/master/plugin.video.idanplus/images/";

const LIVE_CHANNELS = [
    {
        id: "il_kanTV_04",
        name: "כאן 11",
        poster: ASSET_BASE + "kan.jpg",
        description: "Kan 11 Live Stream From Israel",
        genres: ["actuality", "news", "חדשות", "אקטואליה"],
        epgId: "11"
    },
    {
        id: "il_kanTV_05",
        name: "חינוכית",
        poster: ASSET_BASE + "hinuchit.jpg",
        description: "שידורי הטלויזיה החינוכית",
        genres: ["Kids", "ילדים ונוער"],
        epgId: "23"
    },
    {
        id: "il_kanTV_07",
        name: "שידורי ערוץ השידור הערבי",
        poster: ASSET_BASE + "makan.png",
        description: "שידורי ערוץ השידור הערבי",
        genres: ["Actuality", "אקטואליה"],
        epgId: "33"
    },
    {
        id: "il_kan_TV_06",
        name: "שידורי ערוץ הכנסת 99",
        poster: ASSET_BASE + "knesset.png",
        description: "שידורי ערוץ הכנסת - 99",
        genres: ["Actuality", "אקטואליה"],
        epgId: "99"
    },
    {
        id: "il_makoTV_01",
        name: "קשת 12",
        poster: ASSET_BASE + "LIVE_push_mako_tv.jpg",
        description: "שידור חי קשת 12",
        genres: ["Actuality", "אקטואליה"],
        epgId: "12"
    },
    {
        id: "il_reshetTV_01",
        name: "רשת ערוץ 13",
        poster: ASSET_BASE + "13.jpg",
        description: "שידור חי רשת ערוץ 13",
        genres: ["Actuality", "אקטואליה"],
        epgId: "13"
    },
    {
        id: "il_14TV_01",
        name: "ערוץ 14",
        poster: ASSET_BASE + "14square.png",
        description: "שידור חי ערוץ 14",
        genres: ["Actuality", "אקטואליה"],
        epgId: "14"
    },
    {
        id: "il_24_01",
        name: "ערוץ 24 חדשות",
        poster: ASSET_BASE + "channel_24_square.jpg",
        description: "שידור חי ערוץ 24 חדשות",
        genres: ["Actuality", "אקטואליה", "news"],
        epgId: "24"
    },
    {
        id: "il_makoTV_erets",
        name: "ערוץ ארץ נהדרת",
        poster: IDAN_IMAGE_BASE + "12eretz.jpg",
        description: "שידור חי ערוץ ארץ נהדרת",
        genres: ["Actuality", "אקטואליה"]
    },
    {
        id: "il_makoTV_savri",
        name: "ערוץ סברי מרנן",
        poster: IDAN_IMAGE_BASE + "12savri.jpg",
        description: "שידור חי ערוץ סברי מרנן",
        genres: ["Actuality", "אקטואליה"]
    },
    {
        id: "il_makoTV_comedy",
        name: "ערוץ הקומדיה",
        poster: IDAN_IMAGE_BASE + "12comedy.jpg",
        description: "שידור חי ערוץ הקומדיה",
        genres: ["Actuality", "אקטואליה"]
    },
    {
        id: "il_makoTV_drama",
        name: "ערוץ הדרמה",
        poster: IDAN_IMAGE_BASE + "12drama.jpg",
        description: "שידור חי ערוץ הדרמה",
        genres: ["Actuality", "אקטואליה"]
    },
    {
        id: "il_makoTV_music",
        name: "ערוץ המוזיקה",
        poster: IDAN_IMAGE_BASE + "12music.jpg",
        description: "שידור חי ערוץ המוזיקה",
        genres: ["Actuality", "אקטואליה"]
    },
    {
        id: "il_makoTV_food",
        name: "ערוץ האוכל",
        poster: IDAN_IMAGE_BASE + "12food.jpg",
        description: "שידור חי ערוץ האוכל",
        genres: ["Actuality", "אקטואליה"]
    },
    {
        id: "il_10_live_01",
        name: "ערוץ עשר",
        poster: ASSET_BASE + "10.png",
        description: "שידור חי ערוץ עשר",
        genres: ["Actuality", "אקטואליה"],
        epgId: "10"
    },
    {
        id: "il_ynetTv_01",
        name: "שידור חי ynet",
        poster: ASSET_BASE + "ynet.jpg",
        description: "שידור חי ynet",
        genres: ["Actuality", "אקטואליה", "news"]
    },
    {
        id: "il_walla_live_01",
        name: "שידור חי וואלה",
        poster: ASSET_BASE + "logo-walla-blue.png",
        description: "שידור חי וואלה",
        genres: ["Actuality", "אקטואליה", "news"]
    },
    {
        id: "il_24newsHeb_01",
        name: "i24 עברית",
        poster: ASSET_BASE + "i24news_hebrew_square.png",
        description: "שידור חי i24 עברית",
        genres: ["Actuality", "אקטואליה", "news"],
        epgId: "i24news"
    },
    {
        id: "il_24newsEng_01",
        name: "i24 English",
        poster: ASSET_BASE + "i24new_english_square.png",
        description: "i24 News English live",
        genres: ["Actuality", "אקטואליה", "news"]
    },
    {
        id: "il_24newsFrn_01",
        name: "i24 Français",
        poster: ASSET_BASE + "i24news.png",
        description: "i24 News Français en direct",
        genres: ["Actuality", "אקטואליה", "news"]
    },
    {
        id: "il_24newsArb_01",
        name: "i24 العربية",
        poster: ASSET_BASE + "i24news_arabic_square.png",
        description: "بث مباشر i24 بالعربية",
        genres: ["Actuality", "אקטואליה", "news"]
    },
    {
        id: "il_13comedy_01",
        name: "13 ערוץ הקומדיות",
        poster: IDAN_IMAGE_BASE + "13comedy.jpg",
        description: "שידור חי ערוץ הקומדיות של רשת 13",
        genres: ["Actuality", "אקטואליה"],
        epgId: "13comedy"
    },
    {
        id: "il_13nofesh_01",
        name: "ערוץ הנופש",
        poster: IDAN_IMAGE_BASE + "13nofesh.jpg",
        description: "שידור חי ערוץ הנופש של רשת 13",
        genres: ["Actuality", "אקטואליה"],
        epgId: "13nofesh"
    },
    {
        id: "il_13reality_01",
        name: "ערוץ הריאליטי",
        poster: IDAN_IMAGE_BASE + "13reality.jpg",
        description: "שידור חי ערוץ הריאליטי של רשת 13",
        genres: ["Actuality", "אקטואליה"],
        epgId: "13reality"
    },
    {
        id: "il_9TV_01",
        name: "ערוץ 9",
        poster: IDAN_IMAGE_BASE + "9tv.png",
        description: "שידור חי ערוץ 9",
        genres: ["Actuality", "אקטואליה"],
        epgId: "9"
    },
    {
        id: "il_16TV_01",
        name: "ערוץ 16",
        poster: IDAN_IMAGE_BASE + "16tv.jpg",
        description: "שידור חי ערוץ 16",
        genres: ["Actuality", "אקטואליה"],
        epgId: "16tv"
    },
    {
        id: "il_sport5_studio_01",
        name: "ספורט 5 אולפן",
        poster: ASSET_BASE + "Sport5.png",
        description: "שידור חי ספורט 5 אולפן",
        genres: ["Actuality", "אקטואליה", "sport"],
        epgId: "5radio"
    }
];

const CHANNELS_BY_ID = new Map(LIVE_CHANNELS.map(channel => [channel.id, channel]));

function isBrokenPoster(url) {
    if (!url || typeof url !== "string") return true;
    if (!/^https?:\/\//i.test(url)) return true;
    if (url.includes("NaN") || url.includes("undefined")) return true;
    // Stored paths that 404. The files that exist use different names.
    if (url.endsWith("/channel24_square.png")) return true;
    if (url.endsWith("/i24new_french_square.png")) return true;
    return false;
}

/**
 * Keep a stored poster when it is a real URL. Replace scraper garbage
 * (NaN, doubled prefixes, known 404s) with the channel's asset.
 */
function repairLivePoster(id, url) {
    const channel = CHANNELS_BY_ID.get(id);
    if (!channel) return url;
    if (isBrokenPoster(url)) return channel.poster;
    return url;
}

function liveDescription(channel, storedDescription) {
    const base = storedDescription || channel.description || "";
    return enrichLiveDescription(channel.epgId, base);
}

/**
 * Catalog and meta use these names even when Supabase still has the old
 * label (for example "מאקו ערוץ 12" instead of "קשת 12").
 */
function shapeLiveCatalogMeta(meta) {
    if (!meta || meta.type !== "tv" || !CHANNELS_BY_ID.has(meta.id)) return meta;
    const channel = CHANNELS_BY_ID.get(meta.id);
    const preview = Object.assign({}, meta, {
        name: channel.name,
        posterShape: "square",
        description: liveDescription(channel, meta.description),
        behaviorHints: Object.assign({}, meta.behaviorHints, { isLive: true })
    });
    delete preview.videos;
    return preview;
}

function liveChannelById(id) {
    return CHANNELS_BY_ID.get(id) || null;
}

/**
 * Playback identity is the channel id. A programme id such as
 * `il_kanTV_04:epg:2026-09-12T18:00:00.000Z` maps back to that channel so a
 * client that asks for streams on a guide row still gets the live playlist.
 */
function liveChannelIdFromRequest(id) {
    if (!id || typeof id !== "string") return null;
    if (CHANNELS_BY_ID.has(id)) return id;
    const marker = ":epg:";
    const index = id.indexOf(marker);
    if (index <= 0) return null;
    const channelId = id.slice(0, index);
    return CHANNELS_BY_ID.has(channelId) ? channelId : null;
}

function programmesForLiveChannel(channelId, data) {
    const channel = CHANNELS_BY_ID.get(channelId);
    if (!channel || !channel.epgId) return [];
    return programmesForEpgId(channelId, channel.epgId, data);
}

function stripProgrammeStreams(videos) {
    return (videos || []).map(video => {
        if (!video || typeof video !== "object") return video;
        if (!Object.prototype.hasOwnProperty.call(video, "streams")) return video;
        const copy = Object.assign({}, video);
        delete copy.streams;
        return copy;
    });
}

/**
 * Guide row for `GET /catalog/tv/{id}/date=YYYY-MM-DD.json`.
 * `date` is a UTC calendar day. Programmes that overlap that day are kept.
 */
function shapeLiveGuideMeta(meta, dateValue, data) {
    const shaped = shapeLiveCatalogMeta(meta);
    if (!shaped || shaped.type !== "tv" || !CHANNELS_BY_ID.has(shaped.id)) return meta;
    const videos = stripProgrammeStreams(
        programmesOverlappingUtcDay(programmesForLiveChannel(shaped.id, data), dateValue)
    );
    const detail = Object.assign({}, shaped, { videos: videos });
    delete detail.defaultVideoId;
    detail.behaviorHints = {
        isLive: true,
        hasScheduledVideos: true
    };
    return detail;
}

/**
 * Channel details for Native EPG. `videos` are scheduled programmes with
 * `startTime` / `endTime`. Playback uses the channel id, so this object
 * does not set `defaultVideoId` and does not attach `video.streams`.
 */
function shapeLiveDetailMeta(meta, options = {}) {
    const shaped = shapeLiveCatalogMeta(meta);
    if (!shaped || shaped.type !== "tv" || !CHANNELS_BY_ID.has(shaped.id)) return meta;
    const nowMs = options.nowMs != null ? options.nowMs : Date.now();
    const videos = stripProgrammeStreams(
        nearbyProgrammes(programmesForLiveChannel(shaped.id, options.data), nowMs)
    );
    const detail = Object.assign({}, shaped, { videos: videos });
    delete detail.defaultVideoId;
    const hints = Object.assign({}, detail.behaviorHints, {
        isLive: true,
        hasScheduledVideos: videos.length > 0
    });
    delete hints.defaultVideoId;
    detail.behaviorHints = hints;
    return detail;
}

/**
 * Add any live channel the database (or ZIP fallback) did not load.
 * Existing ids keep their stored poster. Display names are applied later
 * by shapeLiveCatalogMeta so an old Supabase name cannot hide the channel.
 */
function ensureLiveChannels(listSeries) {
    for (const channel of LIVE_CHANNELS) {
        if (listSeries.isValueExistById(channel.id)) continue;
        listSeries.addItemByDetails(
            channel.id,
            channel.name,
            channel.poster,
            channel.description,
            null,
            channel.poster,
            channel.genres,
            {
                description: channel.description,
                genres: channel.genres,
                name: channel.name,
                poster: channel.poster,
                posterShape: "square",
                background: channel.poster
            },
            "tv",
            "tv",
            null
        );
    }
}

function liveEpgIds() {
    return LIVE_CHANNELS.map(channel => channel.epgId).filter(Boolean);
}

module.exports = {
    ASSET_BASE,
    LIVE_CHANNELS,
    isBrokenPoster,
    repairLivePoster,
    shapeLiveCatalogMeta,
    shapeLiveGuideMeta,
    shapeLiveDetailMeta,
    ensureLiveChannels,
    liveEpgIds,
    liveChannelById,
    liveChannelIdFromRequest,
    programmesForLiveChannel
};
