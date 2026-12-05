const test = require("node:test");
const assert = require("node:assert/strict");
const {
    TIME_ZONE,
    zonedParts,
    zonedTimeToUtcMs,
    nextNoonInTimeZone
} = require("../classes/jerusalemNoon");

test("noon in Asia/Jerusalem is 10:00 UTC in winter and 09:00 UTC in summer", () => {
    const winter = zonedTimeToUtcMs(2026, 1, 15, 12, 0, 0, TIME_ZONE);
    const summer = zonedTimeToUtcMs(2026, 7, 15, 12, 0, 0, TIME_ZONE);
    assert.equal(new Date(winter).toISOString(), "2026-01-15T10:00:00.000Z");
    assert.equal(new Date(summer).toISOString(), "2026-07-15T09:00:00.000Z");
    assert.equal(zonedParts(winter, TIME_ZONE).hour, 12);
    assert.equal(zonedParts(summer, TIME_ZONE).hour, 12);
});

test("next noon before 12:00 is later the same local day", () => {
    // 10:00 IST on 15 Jan 2026 (winter, UTC+2) is 08:00 UTC.
    const next = nextNoonInTimeZone("2026-01-15T08:00:00.000Z", TIME_ZONE);
    assert.equal(new Date(next).toISOString(), "2026-01-15T10:00:00.000Z");
});

test("next noon at or after 12:00 is the following local day", () => {
    const atNoon = nextNoonInTimeZone("2026-01-15T10:00:00.000Z", TIME_ZONE);
    const afterNoon = nextNoonInTimeZone("2026-01-15T10:00:00.001Z", TIME_ZONE);
    assert.equal(new Date(atNoon).toISOString(), "2026-01-16T10:00:00.000Z");
    assert.equal(new Date(afterNoon).toISOString(), "2026-01-16T10:00:00.000Z");
});

test("next noon crosses the 2026 spring-forward and the UTC hour changes", () => {
    // Israel DST starts 27 March 2026 at 02:00 IST -> 03:00 IDT.
    // 13:00 IST on 26 March is after noon, so the next noon is 27 March
    // 12:00 IDT (UTC+3), not 12:00 UTC or a fixed UTC hour.
    const afterNoonWinter = nextNoonInTimeZone("2026-03-26T11:00:00.000Z", TIME_ZONE);
    assert.equal(new Date(afterNoonWinter).toISOString(), "2026-03-27T09:00:00.000Z");
    const parts = zonedParts(afterNoonWinter, TIME_ZONE);
    assert.deepEqual({ year: parts.year, month: parts.month, day: parts.day, hour: parts.hour }, {
        year: 2026, month: 3, day: 27, hour: 12
    });
    // The previous day's noon was still UTC+2.
    const sameDayWinterNoon = nextNoonInTimeZone("2026-03-26T08:00:00.000Z", TIME_ZONE);
    assert.equal(new Date(sameDayWinterNoon).toISOString(), "2026-03-26T10:00:00.000Z");
    assert.notEqual(
        new Date(sameDayWinterNoon).getUTCHours(),
        new Date(afterNoonWinter).getUTCHours()
    );
});

test("next noon crosses the 2026 fall-back and the UTC hour changes", () => {
    // Israel DST ends 25 October 2026 at 02:00 IDT -> 01:00 IST.
    // 13:30 IDT on 24 October is after noon, so the next noon is 25 October
    // 12:00 IST (UTC+2).
    const afterNoonSummer = nextNoonInTimeZone("2026-10-24T10:30:00.000Z", TIME_ZONE);
    assert.equal(new Date(afterNoonSummer).toISOString(), "2026-10-25T10:00:00.000Z");
    const parts = zonedParts(afterNoonSummer, TIME_ZONE);
    assert.deepEqual({ year: parts.year, month: parts.month, day: parts.day, hour: parts.hour }, {
        year: 2026, month: 10, day: 25, hour: 12
    });
    const sameDaySummerNoon = nextNoonInTimeZone("2026-10-24T08:00:00.000Z", TIME_ZONE);
    assert.equal(new Date(sameDaySummerNoon).toISOString(), "2026-10-24T09:00:00.000Z");
    assert.notEqual(
        new Date(sameDaySummerNoon).getUTCHours(),
        new Date(afterNoonSummer).getUTCHours()
    );
});
