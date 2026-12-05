const test = require("node:test");
const assert = require("node:assert/strict");
const { createLoadStatus } = require("../classes/loadStatus");
const { createDbVersionRefresh } = require("../classes/dbVersionRefresh");
const { CRON_EXPRESSION, TIME_ZONE } = require("../classes/jerusalemNoon");

function makeRefresh(overrides) {
    const state = {
        reads: 0,
        reloads: 0,
        marker: overrides.marker,
        reloadImpl: overrides.reloadImpl
    };
    let t = overrides.nowMs;
    const status = createLoadStatus({ now: () => t, version: "1.1.0", startedAt: t });
    const refresh = createDbVersionRefresh({
        now: () => t,
        status,
        logger: { info() {}, error() {} },
        initialMarker: overrides.initialMarker,
        readMarker: async () => {
            state.reads += 1;
            if (typeof state.marker === "function") return state.marker();
            return state.marker;
        },
        reloadCatalog: async () => {
            state.reloads += 1;
            if (state.reloadImpl) return state.reloadImpl();
        },
        timeZone: TIME_ZONE
    });
    return { state, status, refresh, setNow(ms) { t = ms; } };
}

test("unchanged marker means no reload", async () => {
    const { state, status, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T08:00:00.000Z"),
        initialMarker: "4",
        marker: { version: "4", updatedAt: "2026-01-14T22:00:00.000Z", source: "mako" }
    });
    const result = await refresh.check();
    assert.equal(result.action, "unchanged");
    assert.equal(result.version, "4");
    assert.equal(state.reloads, 0);
    assert.equal(state.reads, 1);
    const snap = status.snapshot();
    assert.equal(snap.databaseVersion, "4");
    assert.equal(snap.lastVersionCheckError, null);
    assert.equal(snap.nextVersionCheckAt, "2026-01-15T10:00:00.000Z");
    assert.ok(snap.lastVersionCheckAt);
});

test("changed marker reloads and keeps the new version", async () => {
    const { state, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T08:00:00.000Z"),
        initialMarker: "4",
        marker: { version: "5", updatedAt: "2026-01-15T04:00:00.000Z", source: "kanpodcasts" }
    });
    const result = await refresh.check();
    assert.equal(result.action, "reloaded");
    assert.equal(result.version, "5");
    assert.equal(state.reloads, 1);
    const second = await refresh.check();
    assert.equal(second.action, "unchanged");
    assert.equal(state.reloads, 1);
});

test("a failed reload keeps serving the previous catalog and records the error", async () => {
    let catalog = ["old-show"];
    const { state, status, refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T08:00:00.000Z"),
        initialMarker: "4",
        marker: { version: "5" },
        reloadImpl: async () => {
            throw new Error("Connection failed https://database.example/rest");
        }
    });
    const result = await refresh.check();
    assert.equal(result.action, "error");
    assert.equal(state.reloads, 1);
    assert.deepEqual(catalog, ["old-show"]);
    assert.equal(refresh.getLoadedMarker(), "4");
    const snap = status.snapshot();
    assert.equal(snap.lastVersionCheckError, "Connection failed [redacted]");
    assert.equal(snap.lastVersionCheckError.includes("database.example"), false);
    assert.equal(snap.source, "loading");
    assert.equal(snap.nextVersionCheckAt, "2026-01-15T10:00:00.000Z");
});

test("scheduled check uses the Asia/Jerusalem noon expression and timezone", () => {
    let expression;
    let options;
    const { refresh } = makeRefresh({
        nowMs: Date.parse("2026-01-15T08:00:00.000Z"),
        initialMarker: "1",
        marker: { version: "1" }
    });
    refresh.start((expr, _fn, opts) => {
        expression = expr;
        options = opts;
        return { stop() {} };
    });
    assert.equal(expression, CRON_EXPRESSION);
    assert.equal(CRON_EXPRESSION, "0 12 * * *");
    assert.deepEqual(options, { timezone: TIME_ZONE });
});
