/**
 * Read the dedicated catalog version marker written by Stremio-KanBoxRepos.
 * Table name and row id must stay in sync with classes/DbVersion.js there.
 */

const TABLE = "db_version";
const ROW_ID = "catalog";

function normalize(data) {
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return null;
    return {
        version: row.version == null ? null : String(row.version),
        updatedAt: row.updated_at || null,
        source: row.source || null
    };
}

/**
 * Read the current catalog marker. Returns null when the row is missing.
 * @param {object} supabase
 * @returns {Promise<{version: string, updatedAt: string|null, source: string|null}|null>}
 */
async function readDbVersion(supabase) {
    if (!supabase || typeof supabase.from !== "function") {
        throw new Error("readDbVersion requires a supabase client");
    }
    const { data, error } = await supabase
        .from(TABLE)
        .select("version, updated_at, source")
        .eq("id", ROW_ID)
        .maybeSingle();
    if (error) throw error;
    return normalize(data);
}

function markerValue(marker) {
    return marker && marker.version != null ? String(marker.version) : null;
}

module.exports = {
    TABLE,
    ROW_ID,
    readDbVersion,
    normalize,
    markerValue
};
