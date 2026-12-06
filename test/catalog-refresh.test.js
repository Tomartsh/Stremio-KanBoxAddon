const test = require("node:test");
const assert = require("node:assert/strict");
const { createLoadStatus } = require("../classes/loadStatus");
const { createCatalogRefresh } = require("../classes/catalogRefresh");
const { CRON_EXPRESSION, TIME_ZONE } = require("../classes/jerusalemNoon");

const BASE = {
    seriesCount: 2,
    videosCount: 10,
    seriesUpdatedAt: "2026-12-03T14:36:00.000Z",
    videosUpdatedAt: "2026-12-03T14:36:00.000Z",
    videosMaxId: "ep10",
    seriesHash: "hash-adult"
};

function makeRefresh(overrides) {
    const state = {
        reads: 0,
        reloads: 0,
        signal: overrides.signal,
        reloadImpl: overrides.reloadImpl,
        catalog: overrides.catalog || ["old-show"]
    };
    let t = overrides.nowMs;
    const status = createLoadStatus({ now: () => t, version: "1.1.0", startedAt: t });
    if (overrides.sourceSupabase) {
        status.noteAttempt();
        status.noteDatabaseSuccess();
    }
    const refresh = createCatalogRefresh({
        now: () => t,
        status,
        logger: { info() {}, error() {} },
        initialSignal: overrides.initialSignal,
        readSignal: async () => {
            state.reads += 1;
            if (typeof state.signal === "function") return state.signal();
            if (state.signal && state.signal.then) return state.signal;
            return state.signal;
        },
        reloadCatalog: async () => {
            state.reloads += 1;
            if (state.reloadImpl) return state.reloadImpl(state);
        },
        timeZone: TIME_ZONE
    });
    return { state, status, refresh, setNow(ms) { t = ms; } };
}

test("unchanged signal means no reload", async () => {
    const { state, status, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T09:00:00.000Z"),
        initialSignal: BASE,
        signal: { ...BASE },
        sourceSupabase: true
    });
    const result = await refresh.check();
    assert.equal(result.action, "unchanged");
    assert.equal(state.reloads, 0);
    assert.equal(state.reads, 1);
    const snap = status.snapshot();
    assert.deepEqual(snap.catalogSignal, BASE);
    assert.equal(snap.lastCatalogCheckError, null);
    assert.equal(snap.nextCatalogCheckAt, "2026-01-15T11:00:00.000Z");
    assert.ok(snap.lastCatalogCheckAt);
});

test("a changed series or videos count triggers a reload", async () => {
    const { state, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T09:00:00.000Z"),
        initialSignal: BASE,
        signal: { ...BASE, seriesCount: 3 },
        reloadImpl: (state) => { state.catalog = ["old-show", "new-show"]; }
    });
    const result = await refresh.check();
    assert.equal(result.action, "reloaded");
    assert.equal(state.reloads, 1);
    assert.deepEqual(state.catalog, ["old-show", "new-show"]);
    assert.deepEqual(refresh.getLoadedSignal(), { ...BASE, seriesCount: 3 });
});

test("a changed updated_at timestamp triggers a reload", async () => {
    const { state, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T09:00:00.000Z"),
        initialSignal: BASE,
        signal: { ...BASE, seriesUpdatedAt: "2026-12-04T04:00:00.000Z" }
    });
    const result = await refresh.check();
    assert.equal(result.action, "reloaded");
    assert.equal(state.reloads, 1);
});

test("a subtype swap with equal counts and timestamps triggers a reload", async () => {
    const swapped = { ...BASE, seriesHash: "hash-kids-subtype" };
    const { state, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T09:00:00.000Z"),
        initialSignal: BASE,
        signal: swapped,
        reloadImpl: (state) => { state.catalog = ["kids-show"]; }
    });
    const result = await refresh.check();
    assert.equal(result.action, "reloaded");
    assert.equal(state.reloads, 1);
    assert.equal(swapped.seriesCount, BASE.seriesCount);
    assert.equal(swapped.videosCount, BASE.videosCount);
    assert.equal(swapped.seriesUpdatedAt, BASE.seriesUpdatedAt);
    assert.deepEqual(state.catalog, ["kids-show"]);
    const second = await refresh.check();
    assert.equal(second.action, "unchanged");
    assert.equal(state.reloads, 1);
});

test("a new episode with an equal series count triggers a reload", async () => {
    const { state, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T09:00:00.000Z"),
        initialSignal: BASE,
        signal: { ...BASE, videosCount: 11, videosMaxId: "ep11", seriesHash: "hash-new-episode" }
    });
    const result = await refresh.check();
    assert.equal(result.action, "reloaded");
    assert.equal(result.signal.seriesCount, BASE.seriesCount);
    assert.equal(state.reloads, 1);
});

test("a failed check keeps the previous catalog and records the error", async () => {
    const { state, status, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T09:00:00.000Z"),
        initialSignal: BASE,
        signal: async () => { throw new Error("head count failed https://database.example/rest"); },
        sourceSupabase: true
    });
    const result = await refresh.check();
    assert.equal(result.action, "error");
    assert.equal(state.reloads, 0);
    assert.deepEqual(state.catalog, ["old-show"]);
    assert.deepEqual(refresh.getLoadedSignal(), BASE);
    const snap = status.snapshot();
    assert.equal(snap.source, "supabase");
    assert.equal(snap.lastCatalogCheckError, "head count failed [redacted]");
    assert.equal(snap.lastCatalogCheckError.includes("database.example"), false);
    assert.equal(snap.nextCatalogCheckAt, "2026-01-15T11:00:00.000Z");
});

test("a failed reload keeps serving the previous catalog and records the error", async () => {
    const { state, status, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T09:00:00.000Z"),
        initialSignal: BASE,
        signal: { ...BASE, seriesHash: "hash-new" },
        sourceSupabase: true,
        reloadImpl: async () => {
            throw new Error("Connection failed https://database.example/rest");
        }
    });
    const result = await refresh.check();
    assert.equal(result.action, "error");
    assert.equal(state.reloads, 1);
    assert.deepEqual(state.catalog, ["old-show"]);
    assert.deepEqual(refresh.getLoadedSignal(), BASE);
    const snap = status.snapshot();
    assert.equal(snap.source, "supabase");
    assert.equal(snap.lastCatalogCheckError, "Connection failed [redacted]");
    assert.equal(snap.lastCatalogCheckError.includes("database.example"), false);
    assert.equal(snap.nextCatalogCheckAt, "2026-01-15T11:00:00.000Z");
});

test("scheduled check uses the Asia/Jerusalem 13:00 expression and timezone", () => {
    let expression;
    let options;
    const { refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T09:00:00.000Z"),
        initialSignal: BASE,
        signal: BASE
    });
    refresh.start((expr, _fn, opts) => {
        expression = expr;
        options = opts;
        return { stop() {} };
    });
    assert.equal(expression, CRON_EXPRESSION);
    assert.equal(CRON_EXPRESSION, "0 13 * * *");
    assert.deepEqual(options, { timezone: TIME_ZONE });
});
