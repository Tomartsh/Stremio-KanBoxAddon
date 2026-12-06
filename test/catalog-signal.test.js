const test = require("node:test");
const assert = require("node:assert/strict");
const {
    hashSeriesRows,
    normalizeSignal,
    signalsEqual,
    readCatalogSignal
} = require("../classes/catalogSignal");

const TS = "2026-12-03T14:36:00.000Z";

function seriesRow(id, subtype, extras) {
    return Object.assign({
        id,
        subtype,
        type: "Podcasts",
        genres: [],
        video_count: 1,
        latest_episode_date: TS
    }, extras);
}

function fakeSupabase({ series, videos }) {
    function maxOf(rows, column) {
        let best = null;
        for (const row of rows) {
            const value = row[column];
            if (value == null) continue;
            if (best == null || String(value) > String(best)) best = value;
        }
        return best;
    }

    return {
        from(table) {
            const rows = table === "series" ? series.slice() : table === "videos" ? videos.slice() : [];
            return {
                select(columns, options) {
                    if (options && options.head && options.count === "exact") {
                        return Promise.resolve({ count: rows.length, error: null });
                    }
                    const query = {
                        _column: String(columns).split(",")[0].trim(),
                        _ascending: true,
                        order(column, opts) {
                            query._column = column;
                            query._ascending = !opts || opts.ascending !== false;
                            return query;
                        },
                        limit() {
                            return query;
                        },
                        maybeSingle() {
                            const sorted = rows.slice().sort((a, b) => {
                                const av = a[query._column] == null ? "" : String(a[query._column]);
                                const bv = b[query._column] == null ? "" : String(b[query._column]);
                                return query._ascending ? av.localeCompare(bv) : bv.localeCompare(av);
                            });
                            const top = sorted[0] || null;
                            const value = top ? { [query._column]: top[query._column] } : null;
                            return Promise.resolve({ data: value, error: null });
                        },
                        range(from, to) {
                            const sorted = rows.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
                            return Promise.resolve({ data: sorted.slice(from, to + 1), error: null });
                        }
                    };
                    return query;
                }
            };
        }
    };
}

test("a subtype swap with equal counts and timestamps changes the series hash", () => {
    const adult = [seriesRow("il_kan_podcasts_8270", "p"), seriesRow("il_kan_podcasts_8171", "p")];
    const swapped = [seriesRow("il_kan_podcasts_8270", "h"), seriesRow("il_kan_podcasts_8171", "p")];
    assert.equal(adult.length, swapped.length);
    assert.notEqual(hashSeriesRows(adult), hashSeriesRows(swapped));
    const adultSorted = adult.slice().sort((a, b) => a.id.localeCompare(b.id));
    const adultAgain = adult.slice().sort((a, b) => a.id.localeCompare(b.id));
    assert.equal(hashSeriesRows(adultSorted), hashSeriesRows(adultAgain));
});

test("readCatalogSignal changes when a subtype swaps and every count and timestamp stays the same", async () => {
    const videos = [{ id: "ep1", updated_at: TS }];
    const before = await readCatalogSignal(fakeSupabase({
        series: [seriesRow("il_kan_podcasts_8270", "p")],
        videos
    }));
    const after = await readCatalogSignal(fakeSupabase({
        series: [seriesRow("il_kan_podcasts_8270", "h")],
        videos
    }));
    assert.equal(before.seriesCount, after.seriesCount);
    assert.equal(before.videosCount, after.videosCount);
    assert.equal(before.seriesUpdatedAt, after.seriesUpdatedAt);
    assert.equal(before.videosUpdatedAt, after.videosUpdatedAt);
    assert.equal(before.videosMaxId, after.videosMaxId);
    assert.notEqual(before.seriesHash, after.seriesHash);
    assert.equal(signalsEqual(before, after), false);
});

test("readCatalogSignal changes when a new episode is added and the series count stays the same", async () => {
    const series = [seriesRow("il_kan_podcasts_8270", "p", { video_count: 1 })];
    const before = await readCatalogSignal(fakeSupabase({
        series,
        videos: [{ id: "ep1", updated_at: TS }]
    }));
    const after = await readCatalogSignal(fakeSupabase({
        series: [seriesRow("il_kan_podcasts_8270", "p", { video_count: 2, latest_episode_date: "2026-12-04T10:00:00.000Z" })],
        videos: [{ id: "ep1", updated_at: TS }, { id: "ep2", updated_at: "2026-12-04T10:00:00.000Z" }]
    }));
    assert.equal(before.seriesCount, after.seriesCount);
    assert.equal(before.videosCount + 1, after.videosCount);
    assert.notEqual(before.seriesHash, after.seriesHash);
    assert.equal(signalsEqual(before, after), false);
});

test("signalsEqual is true only when every field matches", () => {
    const base = normalizeSignal({
        seriesCount: 2,
        videosCount: 5,
        seriesUpdatedAt: TS,
        videosUpdatedAt: TS,
        videosMaxId: "ep2",
        seriesHash: "abc"
    });
    assert.equal(signalsEqual(base, { ...base }), true);
    assert.equal(signalsEqual(base, { ...base, videosCount: 6 }), false);
    assert.equal(signalsEqual(base, { ...base, seriesUpdatedAt: "2026-12-05T00:00:00.000Z" }), false);
    assert.equal(signalsEqual(base, null), false);
});
