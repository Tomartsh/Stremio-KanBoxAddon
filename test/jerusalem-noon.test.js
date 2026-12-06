const test = require("node:test");
const assert = require("node:assert/strict");
const {
    TIME_ZONE,
    CHECK_HOUR,
    zonedParts,
    zonedTimeToUtcMs,
    nextCheckInTimeZone
} = require("../classes/jerusalemNoon");

test("13:00 in Asia/Jerusalem is 11:00 UTC in winter and 10:00 UTC in summer", () => {
    const winter = zonedTimeToUtcMs(2026, 1, 15, 13, 0, 0, TIME_ZONE);
    const summer = zonedTimeToUtcMs(2026, 7, 15, 13, 0, 0, TIME_ZONE);
    assert.equal(CHECK_HOUR, 13);
    assert.equal(new Date(winter).toISOString(), "2026-01-15T11:00:00.000Z");
    assert.equal(new Date(summer).toISOString(), "2026-07-15T10:00:00.000Z");
    assert.equal(zonedParts(winter, TIME_ZONE).hour, 13);
    assert.equal(zonedParts(summer, TIME_ZONE).hour, 13);
});

test("next check before 13:00 is later the same local day", () => {
    // 11:00 IST on 15 Jan 2026 (winter, UTC+2) is 09:00 UTC.
    const next = nextCheckInTimeZone("2026-01-15T09:00:00.000Z", TIME_ZONE);
    assert.equal(new Date(next).toISOString(), "2026-01-15T11:00:00.000Z");
});

test("next check at or after 13:00 is the following local day", () => {
    const atCheck = nextCheckInTimeZone("2026-01-15T11:00:00.000Z", TIME_ZONE);
    const afterCheck = nextCheckInTimeZone("2026-01-15T11:00:00.001Z", TIME_ZONE);
    assert.equal(new Date(atCheck).toISOString(), "2026-01-16T11:00:00.000Z");
    assert.equal(new Date(afterCheck).toISOString(), "2026-01-16T11:00:00.000Z");
});

test("next check crosses the 2026 spring-forward and the UTC hour changes", () => {
    // Israel DST starts 27 March 2026 at 02:00 IST -> 03:00 IDT.
    // 14:00 IST on 26 March is after 13:00, so the next check is 27 March
    // 13:00 IDT (UTC+3), not a fixed UTC hour.
    const afterCheckWinter = nextCheckInTimeZone("2026-03-26T12:00:00.000Z", TIME_ZONE);
    assert.equal(new Date(afterCheckWinter).toISOString(), "2026-03-27T10:00:00.000Z");
    const parts = zonedParts(afterCheckWinter, TIME_ZONE);
    assert.deepEqual({ year: parts.year, month: parts.month, day: parts.day, hour: parts.hour }, {
        year: 2026, month: 3, day: 27, hour: 13
    });
    const sameDayWinterCheck = nextCheckInTimeZone("2026-03-26T08:00:00.000Z", TIME_ZONE);
    assert.equal(new Date(sameDayWinterCheck).toISOString(), "2026-03-26T11:00:00.000Z");
    assert.notEqual(
        new Date(sameDayWinterCheck).getUTCHours(),
        new Date(afterCheckWinter).getUTCHours()
    );
});

test("next check crosses the 2026 fall-back and the UTC hour changes", () => {
    // Israel DST ends 25 October 2026 at 02:00 IDT -> 01:00 IST.
    // 14:30 IDT on 24 October is after 13:00, so the next check is 25 October
    // 13:00 IST (UTC+2).
    const afterCheckSummer = nextCheckInTimeZone("2026-10-24T11:30:00.000Z", TIME_ZONE);
    assert.equal(new Date(afterCheckSummer).toISOString(), "2026-10-25T11:00:00.000Z");
    const parts = zonedParts(afterCheckSummer, TIME_ZONE);
    assert.deepEqual({ year: parts.year, month: parts.month, day: parts.day, hour: parts.hour }, {
        year: 2026, month: 10, day: 25, hour: 13
    });
    const sameDaySummerCheck = nextCheckInTimeZone("2026-10-24T08:00:00.000Z", TIME_ZONE);
    assert.equal(new Date(sameDaySummerCheck).toISOString(), "2026-10-24T10:00:00.000Z");
    assert.notEqual(
        new Date(sameDaySummerCheck).getUTCHours(),
        new Date(afterCheckSummer).getUTCHours()
    );
});
