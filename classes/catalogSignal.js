/**
 * Cheap read-only fingerprint of the Supabase catalog.
 *
 * The daily check compares this signal to the one from the last successful
 * load and reloads only when it differs. It must catch a subtype swap
 * (for example p -> h) and new episodes even when series counts stay the same.
 *
 * max(updated_at) is included because BEFORE UPDATE triggers on series and
 * videos set updated_at to NOW(), and inserts use DEFAULT NOW(). It is not
 * enough on its own: the bulk video path upserts with ignoreDuplicates,
 * which is ON CONFLICT DO NOTHING and does not fire the update trigger.
 * So the signal also hashes a narrow series projection (id, subtype, type,
 * genres, video_count, latest_episode_date) plus the videos row count and
 * max(id). All of that is read-only and much smaller than a full reload.
 */

const { createHash } = require("crypto");

const SERIES_PAGE_SIZE = 1000;
const SERIES_HASH_COLUMNS = "id, subtype, type, genres, video_count, latest_episode_date";

function stabilizeGenres(genres) {
    if (Array.isArray(genres)) return JSON.stringify(genres);
    if (genres == null) return "";
    return JSON.stringify(genres);
}

function seriesRowLine(row) {
    return [
        row && row.id != null ? String(row.id) : "",
        row && row.subtype != null ? String(row.subtype) : "",
        row && row.type != null ? String(row.type) : "",
        stabilizeGenres(row && row.genres),
        row && row.video_count != null ? String(row.video_count) : "0",
        row && row.latest_episode_date != null ? String(row.latest_episode_date) : ""
    ].join("\t");
}

function hashSeriesRows(rows) {
    const hash = createHash("sha256");
    for (const row of rows) {
        hash.update(seriesRowLine(row));
        hash.update("\n");
    }
    return hash.digest("hex");
}

async function exactCount(supabase, table) {
    const { count, error } = await supabase
        .from(table)
        .select("*", { count: "exact", head: true });
    if (error) throw new Error(error.message || String(error));
    return Number(count || 0);
}

async function firstOrderedValue(supabase, table, column, ascending) {
    const { data, error } = await supabase
        .from(table)
        .select(column)
        .order(column, { ascending, nullsFirst: false })
        .limit(1)
        .maybeSingle();
    if (error) throw new Error(error.message || String(error));
    if (!data || data[column] == null) return null;
    return data[column];
}

async function hashSeriesProjection(supabase, pageSize = SERIES_PAGE_SIZE) {
    const hash = createHash("sha256");
    let from = 0;
    let rowCount = 0;
    for (;;) {
        const { data, error } = await supabase
            .from("series")
            .select(SERIES_HASH_COLUMNS)
            .order("id", { ascending: true })
            .range(from, from + pageSize - 1);
        if (error) throw new Error(error.message || String(error));
        const rows = data || [];
        for (const row of rows) {
            hash.update(seriesRowLine(row));
            hash.update("\n");
            rowCount += 1;
        }
        if (rows.length < pageSize) break;
        from += pageSize;
    }
    return { seriesHash: hash.digest("hex"), hashedSeriesRows: rowCount };
}

function normalizeSignal(parts) {
    return {
        seriesCount: Number(parts.seriesCount || 0),
        videosCount: Number(parts.videosCount || 0),
        seriesUpdatedAt: parts.seriesUpdatedAt == null ? null : String(parts.seriesUpdatedAt),
        videosUpdatedAt: parts.videosUpdatedAt == null ? null : String(parts.videosUpdatedAt),
        videosMaxId: parts.videosMaxId == null ? null : String(parts.videosMaxId),
        seriesHash: parts.seriesHash == null ? null : String(parts.seriesHash)
    };
}

function signalsEqual(left, right) {
    if (left == null && right == null) return true;
    if (left == null || right == null) return false;
    const a = normalizeSignal(left);
    const b = normalizeSignal(right);
    return a.seriesCount === b.seriesCount
        && a.videosCount === b.videosCount
        && a.seriesUpdatedAt === b.seriesUpdatedAt
        && a.videosUpdatedAt === b.videosUpdatedAt
        && a.videosMaxId === b.videosMaxId
        && a.seriesHash === b.seriesHash;
}

/**
 * @param {object} supabase
 * @returns {Promise<object>}
 */
async function readCatalogSignal(supabase) {
    if (!supabase || typeof supabase.from !== "function") {
        throw new Error("readCatalogSignal requires a supabase client");
    }
    const seriesCount = await exactCount(supabase, "series");
    const videosCount = await exactCount(supabase, "videos");
    const seriesUpdatedAt = await firstOrderedValue(supabase, "series", "updated_at", false);
    const videosUpdatedAt = await firstOrderedValue(supabase, "videos", "updated_at", false);
    const videosMaxId = await firstOrderedValue(supabase, "videos", "id", false);
    const { seriesHash } = await hashSeriesProjection(supabase);
    return normalizeSignal({
        seriesCount,
        videosCount,
        seriesUpdatedAt,
        videosUpdatedAt,
        videosMaxId,
        seriesHash
    });
}

module.exports = {
    SERIES_PAGE_SIZE,
    SERIES_HASH_COLUMNS,
    seriesRowLine,
    hashSeriesRows,
    normalizeSignal,
    signalsEqual,
    readCatalogSignal
};
