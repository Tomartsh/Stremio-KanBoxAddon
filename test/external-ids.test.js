const test = require("node:test");
const assert = require("node:assert/strict");

const srList = require("../classes/srList");
const {
    parseExternalId,
    lookupImdb,
    resolveExternalId,
    videosForExternalMeta
} = require("../classes/externalIds");

function episode(seriesId, season, episodeNumber) {
    return {
        id: seriesId + ":" + season + ":" + episodeNumber,
        name: "פרק " + episodeNumber,
        season: season,
        episode: episodeNumber
    };
}

function dannyHollywoodVideos() {
    const videos = [];
    for (let season = 1; season <= 2; season++) {
        const count = season === 1 ? 40 : 158;
        for (let ep = 1; ep <= count; ep++) {
            videos.push(episode("il_mako_170", season, ep));
        }
    }
    return videos;
}

function catalogWithDannyHollywood() {
    const list = new srList();
    const videos = dannyHollywoodVideos();
    list.addItemByDetails("il_mako_170", "דני הוליווד", "", "", "", "", [], {
        id: "il_mako_170",
        name: "דני הוליווד",
        tmdbId: 93237,
        videos: videos
    }, "series", "m");
    list.addItemByDetails("il_mako_125", "מאסטר שף", "", "", "", "", [], {
        id: "il_mako_125",
        name: "מאסטר שף",
        tmdbId: 40308,
        videos: [episode("il_mako_125", 11, 1)]
    }, "series", "m");
    return list;
}

function mockHttpGet(routes) {
    return async function httpGet(url) {
        for (const route of routes) {
            if (url.includes(route.match)) {
                return { status: 200, data: route.data };
            }
        }
        return { status: 404, data: {} };
    };
}

const dannyFallbackRoutes = [
    { match: "/find/tt35671929", data: { tv_results: [], movie_results: [] } },
    { match: "cinemeta", data: {} },
    {
        match: "media-imdb.com/suggestion",
        data: { d: [{ id: "tt35671929", l: "Danny Hollywood", y: 2008, q: "TV series" }] }
    },
    {
        match: "query.wikidata.org/sparql",
        data: {
            results: {
                bindings: [{
                    item: { value: "http://www.wikidata.org/entity/Q11084345" },
                    heLabel: { value: "דני הוליווד" },
                    enLabel: { value: "Danny Hollywood" }
                }]
            }
        }
    },
    {
        match: "/search/tv",
        data: { results: [{ id: 93237, name: "דני הוליווד", original_name: "Danny Hollywood", first_air_date: "2008-01-06" }] }
    }
];

test("series-level and episode-level external ids are parsed separately", () => {
    assert.deepEqual(parseExternalId("tmdb:93237"), {
        kind: "tmdb",
        raw: "tmdb:93237",
        imdbId: null,
        tmdbId: 93237,
        season: null,
        episode: null,
        seriesLevel: true
    });
    assert.equal(parseExternalId("tmdb:93237:1:1").seriesLevel, false);
    assert.equal(parseExternalId("tmdb:93237:1:1").season, 1);
    assert.equal(parseExternalId("tmdb:93237:1:1").episode, 1);
    assert.equal(parseExternalId("tt35671929").seriesLevel, true);
    assert.equal(parseExternalId("tt35671929:2:4").seriesLevel, false);
    assert.equal(parseExternalId("tt35671929:2:4").season, 2);
    assert.equal(parseExternalId("tt35671929:2:4").episode, 4);
    assert.equal(parseExternalId("il_mako_170"), null);
});

test("TMDB find still resolves an IMDb id when TMDB stores the link", async () => {
    const lookup = await lookupImdb("tt0903747", "series", {
        tmdbApiKey: "test-key",
        httpGet: mockHttpGet([
            { match: "/find/tt0903747", data: { tv_results: [{ id: 1396, name: "שובר שורות", original_name: "Breaking Bad" }] } }
        ])
    });
    assert.equal(lookup.tmdbId, 1396);
    assert.ok(lookup.titles.includes("Breaking Bad") || lookup.titles.includes("שובר שורות"));
});

test("IMDb lookup falls back when TMDB has no IMDb external id", async () => {
    const lookup = await lookupImdb("tt35671929", "series", {
        tmdbApiKey: "test-key",
        httpGet: mockHttpGet(dannyFallbackRoutes)
    });
    assert.equal(lookup.tmdbId, null);
    assert.ok(lookup.titles.includes("Danny Hollywood"));
    assert.ok(lookup.titles.includes("דני הוליווד"));
});

test("tt35671929 resolves to דני הוליווד when TMDB 93237 has no IMDb link", async () => {
    const catalog = catalogWithDannyHollywood();
    const resolved = await resolveExternalId("tt35671929", "series", {
        purpose: "meta",
        catalog: catalog,
        tmdbApiKey: "test-key",
        httpGet: mockHttpGet(dannyFallbackRoutes)
    });
    assert.equal(resolved.localId, "il_mako_170");
    assert.equal(resolved.seriesLevel, true);
    assert.equal(resolved.tmdbId, 93237);
});

test("tt35671929 resolves from the Hebrew Wikidata title when TMDB is unavailable", async () => {
    const catalog = catalogWithDannyHollywood();
    const resolved = await resolveExternalId("tt35671929", "series", {
        purpose: "meta",
        catalog: catalog,
        tmdbApiKey: "",
        httpGet: mockHttpGet(dannyFallbackRoutes)
    });
    assert.equal(resolved.localId, "il_mako_170");
    assert.equal(resolved.seriesLevel, true);
});

test("series-level tmdb:93237 meta returns every episode of דני הוליווד", async () => {
    const catalog = catalogWithDannyHollywood();
    const result = await videosForExternalMeta("tmdb:93237", "series", {
        catalog: catalog,
        tmdbApiKey: "test-key",
        httpGet: mockHttpGet([])
    });
    assert.equal(result.resolved.localId, "il_mako_170");
    assert.equal(result.resolved.seriesLevel, true);
    assert.equal(result.videos.length, 198);
    assert.equal(result.videos[0].id, "il_mako_170:1:1");
    assert.equal(result.videos[result.videos.length - 1].id, "il_mako_170:2:158");
});

test("series-level tt35671929 meta returns every episode of דני הוליווד", async () => {
    const catalog = catalogWithDannyHollywood();
    const result = await videosForExternalMeta("tt35671929", "series", {
        catalog: catalog,
        tmdbApiKey: "test-key",
        httpGet: mockHttpGet(dannyFallbackRoutes)
    });
    assert.equal(result.resolved.localId, "il_mako_170");
    assert.equal(result.videos.length, 198);
});

test("episode-level tmdb and tt requests still map to one episode", async () => {
    const catalog = catalogWithDannyHollywood();
    const tmdbEpisode = await resolveExternalId("tmdb:93237:1:4", "series", {
        purpose: "stream",
        catalog: catalog,
        httpGet: mockHttpGet([])
    });
    assert.equal(tmdbEpisode.localId, "il_mako_170:1:4");
    assert.equal(tmdbEpisode.seriesLevel, false);

    const imdbEpisode = await resolveExternalId("tt35671929:2:4", "series", {
        purpose: "stream",
        catalog: catalog,
        tmdbApiKey: "test-key",
        httpGet: mockHttpGet(dannyFallbackRoutes)
    });
    assert.equal(imdbEpisode.localId, "il_mako_170:2:4");

    const meta = await videosForExternalMeta("tmdb:93237:1:1", "series", {
        catalog: catalog,
        httpGet: mockHttpGet([])
    });
    assert.equal(meta.videos.length, 1);
    assert.equal(meta.videos[0].id, "il_mako_170:1:1");
});

test("findSeriesByTmdbId matches numeric and string TMDB ids", () => {
    const catalog = catalogWithDannyHollywood();
    assert.equal(catalog.findSeriesByTmdbId(93237).id, "il_mako_170");
    assert.equal(catalog.findSeriesByTmdbId("93237").id, "il_mako_170");
    assert.equal(catalog.findSeriesByTmdbId(1), null);
});
