const cron = require("node-cron");
const { TIME_ZONE, CRON_EXPRESSION, nextNoonInTimeZone } = require("./jerusalemNoon");
const { markerValue } = require("./dbVersion");

/**
 * Daily catalog refresh: read the dedicated db_version marker and reload
 * only when it has changed since the last successful load.
 *
 * @param {object} options
 * @param {() => Promise<object|null>} options.readMarker
 * @param {() => Promise<void>} options.reloadCatalog
 * @param {object} options.status
 * @param {object} [options.logger]
 * @param {() => number|Date} [options.now]
 * @param {string} [options.timeZone]
 * @param {string|null} [options.initialMarker]
 */
function createDbVersionRefresh(options) {
    const readMarker = options.readMarker;
    const reloadCatalog = options.reloadCatalog;
    const status = options.status;
    const logger = options.logger;
    const now = options.now || (() => Date.now());
    const timeZone = options.timeZone || TIME_ZONE;
    let loadedMarker = options.initialMarker != null ? String(options.initialMarker) : null;

    function setNextCheck(fromMs) {
        const next = nextNoonInTimeZone(fromMs, timeZone);
        const iso = new Date(next).toISOString();
        if (status && typeof status.setNextVersionCheckAt === "function") {
            status.setNextVersionCheckAt(iso);
        }
        return iso;
    }

    function setVersion(value) {
        if (status && typeof status.setDatabaseVersion === "function") {
            status.setDatabaseVersion(value);
        }
    }

    async function seed() {
        const at = now();
        try {
            const marker = await readMarker();
            const value = markerValue(marker);
            loadedMarker = value;
            setVersion(value);
            return { action: "seeded", version: value, nextVersionCheckAt: setNextCheck(at) };
        } catch (error) {
            if (status && typeof status.noteVersionCheckError === "function") {
                status.noteVersionCheckError(error);
            }
            if (logger && logger.error) {
                logger.error("dbVersionRefresh => seed failed: " + error.message);
            }
            return { action: "error", error, nextVersionCheckAt: setNextCheck(at) };
        }
    }

    async function check() {
        const at = now();
        if (status && typeof status.noteVersionCheck === "function") {
            status.noteVersionCheck();
        }
        try {
            const marker = await readMarker();
            const value = markerValue(marker);
            setVersion(value);
            const nextVersionCheckAt = setNextCheck(at);

            if (value == null) {
                if (logger && logger.info) {
                    logger.info("dbVersionRefresh => marker missing; skipping reload");
                }
                return { action: "missing", version: null, nextVersionCheckAt };
            }
            if (value === loadedMarker) {
                if (logger && logger.info) {
                    logger.info("dbVersionRefresh => version " + value + " unchanged; skipping reload");
                }
                return { action: "unchanged", version: value, nextVersionCheckAt };
            }

            await reloadCatalog();
            loadedMarker = value;
            if (logger && logger.info) {
                logger.info("dbVersionRefresh => version " + value + "; catalog reloaded");
            }
            return { action: "reloaded", version: value, nextVersionCheckAt };
        } catch (error) {
            if (status && typeof status.noteVersionCheckError === "function") {
                status.noteVersionCheckError(error);
            }
            if (logger && logger.error) {
                logger.error("dbVersionRefresh => check failed: " + (error && error.message));
            }
            return { action: "error", error, nextVersionCheckAt: setNextCheck(at) };
        }
    }

    function start(schedule) {
        const run = schedule || cron.schedule;
        return run(CRON_EXPRESSION, () => {
            Promise.resolve(check()).catch((error) => {
                if (logger && logger.error) {
                    logger.error("dbVersionRefresh => scheduled check failed: " + error.message);
                }
            });
        }, { timezone: timeZone });
    }

    return {
        check,
        seed,
        start,
        setLoadedMarker(value) {
            loadedMarker = value == null ? null : String(value);
        },
        getLoadedMarker() {
            return loadedMarker;
        }
    };
}

module.exports = {
    createDbVersionRefresh
};
