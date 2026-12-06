const cron = require("node-cron");
const { TIME_ZONE, CRON_EXPRESSION, nextCheckInTimeZone } = require("./jerusalemNoon");
const { signalsEqual } = require("./catalogSignal");

/**
 * Daily catalog refresh: compare a cheap read-only Supabase signal and
 * reload the in-memory catalog only when that signal has changed.
 *
 * @param {object} options
 * @param {() => Promise<object>} options.readSignal
 * @param {() => Promise<void>} options.reloadCatalog
 * @param {object} options.status
 * @param {object} [options.logger]
 * @param {() => number|Date} [options.now]
 * @param {string} [options.timeZone]
 * @param {object|null} [options.initialSignal]
 */
function createCatalogRefresh(options) {
    const readSignal = options.readSignal;
    const reloadCatalog = options.reloadCatalog;
    const status = options.status;
    const logger = options.logger;
    const now = options.now || (() => Date.now());
    const timeZone = options.timeZone || TIME_ZONE;
    let loadedSignal = options.initialSignal != null ? options.initialSignal : null;

    function setNextCheck(fromMs) {
        const next = nextCheckInTimeZone(fromMs, timeZone);
        const iso = new Date(next).toISOString();
        if (status && typeof status.setNextCatalogCheckAt === "function") {
            status.setNextCatalogCheckAt(iso);
        }
        return iso;
    }

    function setSignal(value) {
        if (status && typeof status.setCatalogSignal === "function") {
            status.setCatalogSignal(value);
        }
    }

    async function seed() {
        const at = now();
        try {
            const signal = await readSignal();
            loadedSignal = signal;
            setSignal(signal);
            return { action: "seeded", signal, nextCatalogCheckAt: setNextCheck(at) };
        } catch (error) {
            if (status && typeof status.noteCatalogCheckError === "function") {
                status.noteCatalogCheckError(error);
            }
            if (logger && logger.error) {
                logger.error("catalogRefresh => seed failed: " + error.message);
            }
            return { action: "error", error, nextCatalogCheckAt: setNextCheck(at) };
        }
    }

    async function check() {
        const at = now();
        if (status && typeof status.noteCatalogCheck === "function") {
            status.noteCatalogCheck();
        }
        try {
            const signal = await readSignal();
            setSignal(signal);
            const nextCatalogCheckAt = setNextCheck(at);

            if (signalsEqual(signal, loadedSignal)) {
                if (logger && logger.info) {
                    logger.info("catalogRefresh => signal unchanged; skipping reload");
                }
                return { action: "unchanged", signal, nextCatalogCheckAt };
            }

            await reloadCatalog();
            loadedSignal = signal;
            setSignal(signal);
            if (logger && logger.info) {
                logger.info("catalogRefresh => signal changed; catalog reloaded");
            }
            return { action: "reloaded", signal, nextCatalogCheckAt };
        } catch (error) {
            if (status && typeof status.noteCatalogCheckError === "function") {
                status.noteCatalogCheckError(error);
            }
            if (logger && logger.error) {
                logger.error("catalogRefresh => check failed: " + (error && error.message));
            }
            return { action: "error", error, nextCatalogCheckAt: setNextCheck(at) };
        }
    }

    function start(schedule) {
        const run = schedule || cron.schedule;
        return run(CRON_EXPRESSION, () => {
            Promise.resolve(check()).catch((error) => {
                if (logger && logger.error) {
                    logger.error("catalogRefresh => scheduled check failed: " + error.message);
                }
            });
        }, { timezone: timeZone });
    }

    return {
        check,
        seed,
        start,
        setLoadedSignal(value) {
            loadedSignal = value == null ? null : value;
        },
        getLoadedSignal() {
            return loadedSignal;
        }
    };
}

module.exports = {
    createCatalogRefresh
};
