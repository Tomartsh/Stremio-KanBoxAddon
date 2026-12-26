/**
 * Live TV stream resolver.
 *
 * Playback URLs come from Fishenzon's Idan Plus (plugin.video.idanplus
 * channels.json). Keshet 12, Channel 24, and the Mako /evrideo/ channels
 * need a fresh entitlementsServicesV2.jsp et=ngt token on every request.
 *
 * These playlists return 200 with no Referer and no special User-Agent.
 * Stremio applies proxyHeaders only when notWebReady is also set, and that
 * flag sends HLS through the local streaming server. That server applies
 * headers to the first request only and mishandles root-absolute segment
 * URLs, so the streams are returned as plain HTTPS URLs.
 */

const axios = require("axios");

const MAKO_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36";
const MAKO_HOST = "https://mako-streaming.akamaized.net";
const MAKO_ENTITLEMENT = "https://mass.mako.co.il/ClicksStatistics/entitlementsServicesV2.jsp";
const MAKO_REFERER = "https://www.mako.co.il/";
const CHANNEL14_API = "https://insight-api-channel14.univtec.com/cms/interface/channels/play?relations=true&filter=guid||$eq||b676b906-5625-48af-a331-11a5d22e151b";
const SPORT5_DATA_URL = "https://radio.sport5.co.il/data/data.json";
const SPORT5_STUDIO_FALLBACK = "https://rgelive.akamaized.net/hls/live/2043151/radiolive/playlist.m3u8";
const SPORT5_CACHE_MS = 10 * 60 * 1000;

let sport5StudioCache = { url: null, fetchedAt: 0 };

function direct(name, links) {
    return { kind: "direct", name, links };
}

function mako(name, variants) {
    return { kind: "mako", name, variants };
}

/**
 * One entry per live channel id the addon publishes.
 * The first link is the one Stremio desktop and mobile should play:
 * an HTTPS HLS playlist whose child playlists and segments are relative.
 */
const LIVE_STREAM_SOURCES = {
    il_kanTV_04: direct("כאן 11", [
        { title: "כאן 11", url: "https://r.il.cdn-redge.media/livehls/oil/kancdn-live/live/kan11/live.livx/playlist.m3u8?dvr=21600000" },
        { title: "כאן 11 - גיבוי", url: "https://r.il.cdn-redge.media/livedash/oil/kancdn-live/live/kan11/live.livx?dvr=14400000" },
        { title: "כאן 11 - לקויי שמיעה", url: "https://r.il.cdn-redge.media/livehls/oil/kancdn-live/live/kan11_subs/live.livx/playlist.m3u8?dvr=21600000" }
    ]),
    il_kanTV_05: direct("חינוכית", [
        { title: "כאן חינוכית 23", url: "https://r.il.cdn-redge.media/livehls/oil/kancdn-live/live/kan_edu/live.livx/playlist.m3u8?dvr=21600000" },
        { title: "כאן חינוכית 23 - גיבוי", url: "https://r.il.cdn-redge.media/livedash/oil/kancdn-live/live/kan_edu/live.livx?dvr=14400000" }
    ]),
    il_kanTV_07: direct("מכאן", [
        { title: "מכאן 33", url: "https://r.il.cdn-redge.media/livehls/oil/kancdn-live/live/makan/live.livx/playlist.m3u8?dvr=21600000" },
        { title: "מכאן 33 - גיבוי", url: "https://r.il.cdn-redge.media/livedash/oil/kancdn-live/live/makan/live.livx?dvr=14400000" }
    ]),
    il_kan_TV_06: direct("כנסת 99", [
        { title: "כנסת 99", url: "https://kneset.gostreaming.tv/p2-kneset/_definst_/myStream/index.m3u8" },
        { title: "כנסת 99 - לקויי שמיעה", url: "https://kneset.gostreaming.tv/p2-Accessibility/_definst_/myStream/index.m3u8" }
    ]),
    il_makoTV_01: mako("קשת 12", [
        { title: "קשת 12", path: "/stream/hls/live/2033791/k12/index.m3u8" },
        { title: "קשת 12 - גיבוי", path: "/stream/hls/live/2033791/k12n12wad/index.m3u8" },
        { title: "קשת 12 - גיבוי 2", path: "/stream/hls/live/2033791/k12dvr/index.m3u8" },
        { title: "קשת 12 - גיבוי 3", path: "/n12/hls/live/20000821/k12rh/index.m3u8" },
        { title: "קשת 12 - גיבוי 4", path: "/stream/hls/live/20000821/k12rh-dvr/index.m3u8" },
        { title: "קשת 12 - גיבוי 5", path: "/k12dvr/index.m3u8?b-in-range=0-5600", host: "https://d2249b6f08tjt0.cloudfront.net", cdn: "AWS" },
        { title: "קשת 12 - לקויי שמיעה", path: "/k12cc/index.m3u8?b-in-range=0-1800", host: "https://d2249b6f08tjt0.cloudfront.net", cdn: "AWS" }
    ]),
    il_24_01: mako("ערוץ 24", [
        { title: "ערוץ 24", path: "/direct/hls/live/2035340/ch24live/index.m3u8?as=1" },
        { title: "ערוץ 24 - גיבוי", path: "/evrideo/hls/live/20001278/ch24live/index.m3u8" }
    ]),
    il_makoTV_erets: mako("ערוץ ארץ נהדרת", [
        { title: "ערוץ ארץ נהדרת", path: "/evrideo/hls/live/20001278/erets/index.m3u8" }
    ]),
    il_makoTV_savri: mako("ערוץ סברי מרנן", [
        { title: "ערוץ סברי מרנן", path: "/evrideo/hls/live/20001278/savri/index.m3u8" }
    ]),
    il_makoTV_comedy: mako("ערוץ הקומדיה", [
        { title: "ערוץ הקומדיה", path: "/evrideo/hls/live/20001278/free_comedy/index.m3u8" }
    ]),
    il_makoTV_drama: mako("ערוץ הדרמה", [
        { title: "ערוץ הדרמה", path: "/evrideo/hls/live/20001278/free_drama/index.m3u8" }
    ]),
    il_makoTV_music: mako("ערוץ המוזיקה", [
        { title: "ערוץ המוזיקה", path: "/evrideo/hls/live/20001278/free_music/index.m3u8" }
    ]),
    il_makoTV_food: mako("ערוץ האוכל", [
        { title: "ערוץ האוכל", path: "/evrideo/hls/live/20001278/free_food/index.m3u8" }
    ]),
    // The Idan Plus primary (dsk76kvc9kie6 mainManifest) is a master whose
    // media playlist uses root-absolute segment paths (/out/v1/...). With
    // notWebReady, Stremio's streaming server requests those from the wrong
    // host. The CloudFront index below uses relative segment names and plays
    // with no Referer, so it is listed first. The old primary stays as a
    // later choice for players that resolve root-absolute URLs themselves.
    // The g-mana accessibility manifest answers 403 and is omitted.
    il_reshetTV_01: direct("רשת 13", [
        { title: "רשת 13", url: "https://d18b0e6mopany4.cloudfront.net/out/v1/2f2bc414a3db4698a8e94b89eaf2da2a/index.m3u8" },
        { title: "רשת 13 - גיבוי", url: "https://d2xg1g9o5vns8m.cloudfront.net/out/v1/0855d703f7d5436fae6a9c7ce8ca5075/index.m3u8" },
        { title: "רשת 13 - גיבוי 2", url: "https://dsk76kvc9kie6.cloudfront.net/media/87f59c77-03f6-4bad-a648-897e095e7360/mainManifest.m3u8" }
    ]),
    il_14TV_01: {
        kind: "channel14",
        name: "עכשיו 14",
        api: CHANNEL14_API,
        links: [
            { title: "עכשיו 14", url: "https://ch14channel14-cdn.encoders.immergo.tv/2/streamPlaylist.m3u8" },
            { title: "עכשיו 14 - גיבוי", url: "https://ch14channel14.encoders.immergo.tv/app/2/streamPlaylist.m3u8" },
            { title: "עכשיו 14 - גיבוי 2", url: "https://r.il.cdn-redge.media/livehls/oil/ch14/live/ch14/live.livx/playlist.m3u8?dvr=21600000&bitrate=5692000&audioId=1&videoId=0" }
        ]
    },
    il_10_live_01: direct("ערוץ 10", [
        { title: "כלכלה 10", url: "https://r.il.cdn-redge.media/livehls/oil/calcala-live/live/channel10/live.livx/playlist.m3u8?dvr=21600000" }
    ]),
    // The master only points at this 720p media playlist. Playing the media
    // playlist directly avoids a client that attaches a User-Agent hint and
    // then fails the master. Segments are relative and need no Referer.
    il_ynetTv_01: direct("ynet", [
        { title: "Ynet Live", url: "https://ynet-live-01.ynet-pic1.yit.co.il/ynet/live_720.m3u8" },
        { title: "Ynet Live - גיבוי", url: "https://ynet-live-01.ynet-pic1.yit.co.il/ynet/live.m3u8" },
        { title: "Ynet Live - גיבוי 2", url: "https://ynet-live-02.ynet-pic1.yit.co.il/ynet/live_720.m3u8" }
    ]),
    il_walla_live_01: direct("וואלה", [
        { title: "וואלה NEWS", url: "https://live.wcdn.co.il/news/prog_index.m3u8" }
    ]),
    il_24newsHeb_01: direct("i24 עברית", [
        { title: "i24 עברית", url: "https://i24newshebrew-cdn.encoders.immergo.tv/master.m3u8" }
    ]),
    il_24newsEng_01: direct("i24 English", [
        { title: "i24 English", url: "https://i24newsenglish-cdn.encoders.immergo.tv/master.m3u8" }
    ]),
    il_24newsFrn_01: direct("i24 Français", [
        { title: "i24 Français", url: "https://i24newsfrench-cdn.encoders.immergo.tv/master.m3u8" }
    ]),
    il_24newsArb_01: direct("i24 العربية", [
        { title: "i24 العربية", url: "https://i24newsarabic-cdn.encoders.immergo.tv/master.m3u8" }
    ]),
    il_13comedy_01: direct("13 קומדיות", [
        { title: "13 ערוץ הקומדיות", url: "https://d15ds134q59udk.cloudfront.net/out/v1/fbba879221d045598540ee783b140fe2/index.m3u8" }
    ]),
    il_13nofesh_01: direct("ערוץ הנופש", [
        { title: "ערוץ הנופש", url: "https://d1yd8hohnldm33.cloudfront.net/out/v1/19dee23c2cc24f689bd4e1288661ee0c/index.m3u8" }
    ]),
    il_13reality_01: direct("ערוץ הריאליטי", [
        { title: "ערוץ הריאליטי", url: "https://d2dffl3588mvfk.cloudfront.net/out/v1/d8e15050ca4148aab0ee387a5e2eb46b/index.m3u8" }
    ]),
    il_9TV_01: direct("ערוץ 9", [
        { title: "ערוץ 9", url: "https://contact.gostreaming.tv/Con-11/index.m3u8" }
    ]),
    il_16TV_01: direct("ערוץ 16", [
        { title: "ערוץ 16", url: "https://ch16israel-cdn.encoders.immergo.tv/2/streamPlaylist.m3u8" },
        { title: "ערוץ 16 - גיבוי", url: "https://r.il.cdn-redge.media/livehls/oil/freetv/live/channel16/live.livx/playlist.m3u8" }
    ]),
    il_sport5_studio_01: {
        kind: "sport5",
        name: "ספורט 5 אולפן",
        dataUrl: SPORT5_DATA_URL,
        fallbackUrl: SPORT5_STUDIO_FALLBACK,
        links: [
            { title: "ספורט 5 אולפן - גיבוי", url: "https://r.il.cdn-redge.media/livehls/oil/freetv/live/sport_5/live.livx/playlist.m3u8" }
        ]
    }
};

function isLiveChannelId(id) {
    return Object.prototype.hasOwnProperty.call(LIVE_STREAM_SOURCES, id);
}

function toStream({ url, name, title }) {
    return {
        url: url,
        name: name,
        title: title || name
    };
}

/**
 * Stremio has no flag that skips the stream list on the first play.
 * bingeGroup is the hook that makes a later play of the same title pick
 * this stream without asking. It is only set when the channel has one
 * stream, so a multi-source channel still shows the picker.
 */
function withSingleStreamHint(id, streams) {
    if (!streams || streams.length !== 1) return streams || [];
    return [Object.assign({}, streams[0], {
        behaviorHints: Object.assign({}, streams[0].behaviorHints, {
            bingeGroup: "kanbox-" + id
        })
    })];
}

function parseMaybeJson(value) {
    if (value == null) return value;
    if (typeof value === "object") return value;
    if (typeof value !== "string") return value;
    const trimmed = value.trim();
    if (!trimmed) return value;
    if (trimmed[0] !== "{" && trimmed[0] !== "[") return value;
    try {
        return JSON.parse(trimmed);
    } catch (error) {
        return value;
    }
}

async function defaultHttpGet(url, options = {}) {
    // Mako's entitlement host answers axios with a Radware HTML block page.
    // got-scraping already fetches Kan episode pages in this addon and
    // receives the ticket JSON, so live Mako / Channel 14 / Sport 5 lookups
    // use it first and keep axios as a fallback.
    try {
        const { gotScraping } = await import("got-scraping");
        const response = await gotScraping({
            url: url,
            headers: options.headers,
            timeout: { request: options.timeout || 15000 },
            responseType: "text",
            throwHttpErrors: false
        });
        return { status: response.statusCode, data: parseMaybeJson(response.body) };
    } catch (error) {
        const response = await axios.get(url, {
            headers: options.headers,
            timeout: options.timeout || 15000,
            validateStatus: () => true,
            responseType: "text",
            transformResponse: [(body) => body]
        });
        return { status: response.status, data: parseMaybeJson(response.data) };
    }
}

async function resolveMakoVariant(variant, channelName, httpGet) {
    const host = variant.host || MAKO_HOST;
    const cdn = variant.cdn || "AKAMAI";
    const ticketUrl = MAKO_ENTITLEMENT
        + "?et=ngt&lp=" + encodeURIComponent(variant.path)
        + "&rv=" + encodeURIComponent(cdn);
    const request = {
        headers: {
            "User-Agent": MAKO_UA,
            Accept: "application/json, text/plain, */*",
            Referer: MAKO_REFERER,
            Origin: "https://www.mako.co.il"
        }
    };
    // A single ticket miss drops the only playlist some FAST channels have.
    // Retry once before treating the variant as unavailable.
    for (let attempt = 0; attempt < 2; attempt++) {
        const response = await httpGet(ticketUrl, request);
        const data = response && response.data;
        const ticketRaw = data && data.tickets && data.tickets[0] && data.tickets[0].ticket;
        if (!data || String(data.caseId) !== "1" || !ticketRaw) {
            continue;
        }
        const ticket = decodeURIComponent(String(ticketRaw).replace(/\+/g, "%20"));
        const playPath = data.tickets[0].url || variant.path;
        const joiner = String(playPath).includes("?") ? "&" : "?";
        return toStream({
            url: host + playPath + joiner + ticket,
            name: channelName,
            title: variant.title
        });
    }
    return null;
}

function resetSport5Cache() {
    sport5StudioCache = { url: null, fetchedAt: 0 };
}

function cleanSport5StudioUrl(value) {
    if (!value || typeof value !== "string") return null;
    const cleaned = value.replace("https://nekot.sport5.co.il:10000?", "").trim();
    return cleaned.startsWith("http") ? cleaned : null;
}

async function resolveSport5StudioUrl(source, httpGet, now) {
    if (sport5StudioCache.url && (now - sport5StudioCache.fetchedAt) < SPORT5_CACHE_MS) {
        return sport5StudioCache.url;
    }
    try {
        const response = await httpGet(source.dataUrl, {
            headers: {
                "User-Agent": BROWSER_UA,
                Accept: "application/json, text/plain, */*",
                Referer: "https://radio.sport5.co.il"
            }
        });
        const studio = cleanSport5StudioUrl(response && response.data && response.data.studioUrl);
        if (studio) {
            sport5StudioCache = { url: studio, fetchedAt: now };
            return studio;
        }
    } catch (error) {
        // The static fallback below still plays when the radio JSON is down.
    }
    return sport5StudioCache.url || source.fallbackUrl;
}

async function resolveSport5(source, httpGet, now) {
    const streams = [];
    const studio = await resolveSport5StudioUrl(source, httpGet, now);
    if (studio) {
        streams.push(toStream({
            url: studio,
            name: source.name,
            title: source.name
        }));
    }
    for (const link of source.links) {
        if (streams.some(stream => stream.url === link.url)) continue;
        streams.push(toStream({
            url: link.url,
            name: source.name,
            title: link.title
        }));
    }
    return streams;
}

async function resolveChannel14(source, httpGet) {
    const streams = [];
    try {
        const response = await httpGet(source.api, {
            headers: {
                "User-Agent": BROWSER_UA,
                "x-tenant-id": "channel14"
            }
        });
        const hls = response && response.data && response.data.vod && response.data.vod.hlsStream;
        if (typeof hls === "string" && hls.startsWith("http")) {
            streams.push(toStream({
                url: hls,
                name: source.name,
                title: "עכשיו 14"
            }));
        }
    } catch (error) {
        // The direct links below still play when the channel API is down.
    }

    for (const link of source.links) {
        if (streams.some(stream => stream.url === link.url)) continue;
        streams.push(toStream({
            url: link.url,
            name: source.name,
            title: link.title
        }));
    }
    return streams;
}

/**
 * @param {string} id live channel id, for example il_kanTV_04
 * @param {{ httpGet?: Function, logger?: object, now?: number }} [deps]
 * @returns {Promise<object[]>} Stremio stream objects
 */
async function resolveLiveStreams(id, deps = {}) {
    const source = LIVE_STREAM_SOURCES[id];
    if (!source) return [];
    const httpGet = deps.httpGet || defaultHttpGet;
    const logger = deps.logger;
    const now = deps.now != null ? deps.now : Date.now();
    let streams = [];

    try {
        if (source.kind === "direct") {
            streams = source.links.map(link => toStream({
                url: link.url,
                name: source.name,
                title: link.title
            }));
        } else if (source.kind === "mako") {
            for (const variant of source.variants) {
                try {
                    const stream = await resolveMakoVariant(variant, source.name, httpGet);
                    if (stream) streams.push(stream);
                } catch (error) {
                    if (logger) logger.warn("resolveLiveStreams => Mako " + variant.title + ": " + error.message);
                }
            }
        } else if (source.kind === "channel14") {
            streams = await resolveChannel14(source, httpGet);
        } else if (source.kind === "sport5") {
            streams = await resolveSport5(source, httpGet, now);
        }
    } catch (error) {
        if (logger) logger.error("resolveLiveStreams => " + id + ": " + error.message);
        streams = [];
    }

    return withSingleStreamHint(id, streams);
}

module.exports = {
    LIVE_STREAM_SOURCES,
    MAKO_ENTITLEMENT,
    MAKO_HOST,
    MAKO_UA,
    SPORT5_DATA_URL,
    SPORT5_STUDIO_FALLBACK,
    isLiveChannelId,
    resolveLiveStreams,
    resetSport5Cache
};
