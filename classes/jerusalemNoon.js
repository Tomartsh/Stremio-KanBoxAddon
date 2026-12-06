/**
 * Convert a wall-clock time in a named time zone to a UTC instant, and find
 * the next 13:00 in that zone. This uses the zone's current DST rules, so the
 * UTC hour of 13:00 changes when Asia/Jerusalem moves between UTC+2 and UTC+3.
 * Do not hard-code a UTC hour.
 */

const TIME_ZONE = "Asia/Jerusalem";
const CHECK_HOUR = 13;
const CRON_EXPRESSION = "0 13 * * *";

function zonedParts(date, timeZone = TIME_ZONE) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
    }).formatToParts(new Date(date));
    const map = {};
    for (const part of parts) {
        if (part.type !== "literal") map[part.type] = part.value;
    }
    return {
        year: Number(map.year),
        month: Number(map.month),
        day: Number(map.day),
        hour: Number(map.hour),
        minute: Number(map.minute),
        second: Number(map.second)
    };
}

function addCalendarDays(year, month, day, days) {
    const utc = new Date(Date.UTC(year, month - 1, day + days));
    return {
        year: utc.getUTCFullYear(),
        month: utc.getUTCMonth() + 1,
        day: utc.getUTCDate()
    };
}

function zonedTimeToUtcMs(year, month, day, hour, minute, second, timeZone = TIME_ZONE) {
    const guess = Date.UTC(year, month - 1, day, hour, minute, second);
    const parts = zonedParts(guess, timeZone);
    const asIfUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    let shifted = guess + (guess - asIfUtc);
    const matches = (ms) => {
        const current = zonedParts(ms, timeZone);
        return current.year === year
            && current.month === month
            && current.day === day
            && current.hour === hour
            && current.minute === minute
            && current.second === second;
    };
    if (matches(shifted)) return shifted;
    for (const delta of [-3600000, 3600000, -7200000, 7200000]) {
        if (matches(shifted + delta)) return shifted + delta;
    }
    return shifted;
}

/**
 * UTC epoch milliseconds of the next 13:00:00 in `timeZone`.
 * A time that is exactly 13:00:00.000 returns tomorrow's check, so a check
 * that runs at 13:00 points at the following day.
 * @param {Date|number|string} [now]
 * @param {string} [timeZone]
 * @param {number} [hour]
 * @returns {number}
 */
function nextCheckInTimeZone(now = Date.now(), timeZone = TIME_ZONE, hour = CHECK_HOUR) {
    const nowMs = new Date(now).getTime();
    const current = zonedParts(nowMs, timeZone);
    const todayCheck = zonedTimeToUtcMs(current.year, current.month, current.day, hour, 0, 0, timeZone);
    if (nowMs < todayCheck) return todayCheck;
    const tomorrow = addCalendarDays(current.year, current.month, current.day, 1);
    return zonedTimeToUtcMs(tomorrow.year, tomorrow.month, tomorrow.day, hour, 0, 0, timeZone);
}

module.exports = {
    TIME_ZONE,
    CHECK_HOUR,
    CRON_EXPRESSION,
    zonedParts,
    addCalendarDays,
    zonedTimeToUtcMs,
    nextCheckInTimeZone,
    // Alias kept so older tests or notes that say "noon" still resolve.
    nextNoonInTimeZone: nextCheckInTimeZone,
    NOON_HOUR: CHECK_HOUR
};
