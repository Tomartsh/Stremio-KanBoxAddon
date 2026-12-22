const { repairLivePoster, shapeLiveCatalogMeta, shapeLiveDetailMeta } = require("./liveChannels");
const { repairTitle } = require("./repairTitle");
const { hasNumberedSeason } = require("./tmdbSeason");
const { keepsSourceOrder, sortSeriesNewestFirst } = require("./catalogOrder");

class srList {
    constructor() {
        this._seriesList = {};    // Private list to store items
        this._databaseManager = null;  // Database manager for lazy loading
    }

    // Set database manager for lazy loading
    setDatabaseManager(dbManager) {
        this._databaseManager = dbManager;
    }


    // Getter for the list
    get seriesList() {
        return this._seriesList;
    }

    // Add an item to the list (each item is an object with an id and key-value pair)
    // values are stated seperately
    addItemByDetails(id, name, poster, description, link, background, genres, metas, type, subType, latestEpisodeDate) {
        var item = {
            id: id,
            type: type,
            subtype: subType,
            name: name,
            poster: poster,
            link: link,
            background: background,
            genres: genres,
            meta: metas,
            latestEpisodeDate: latestEpisodeDate
        }

        if (description != undefined) {
            item.description = description;
        } else {
            item.description = "";
        }
        this._addItem(item);
    }

    getList(){
        return this._seriesList;
    }

    /**
     * Shallow copy of the current in-memory catalog. Used to keep serving
     * the previous list if a mid-day reload fails.
     */
    snapshotSeriesList() {
        return Object.assign({}, this._seriesList);
    }

    /**
     * Replace the in-memory catalog in one step after a successful reload.
     * @param {object} nextList
     */
    replaceSeriesList(nextList) {
        this._seriesList = nextList && typeof nextList === "object" ? nextList : {};
    }
    getMetasByType(type) {
        var metas = [];
        for (var [key, value] of Object.entries(this._seriesList)) {
            if (value.type == type){
                // Database rows keep id/type/name/poster on the series object.
                // The nested meta is only description, genres, poster and tmdbId,
                // so returning it raw makes Stremio drop the catalog item.
                metas.push(this._formatCatalogMeta(value));
            }
        }
        return metas;
    }

    _formatCatalogMeta(value) {
        if (value && value.meta && value.id && value.type) {
            const poster = value.type === "tv"
                ? repairLivePoster(value.id, value.poster || value.meta.poster)
                : (value.poster || value.meta.poster);
            const background = value.type === "tv"
                ? repairLivePoster(value.id, value.background || value.meta.background || poster)
                : (value.background || value.meta.background || poster);
            return shapeLiveCatalogMeta({
                id: value.id,
                type: value.type,
                name: value.name || value.meta.name,
                poster: poster,
                posterShape: value.meta.posterShape || value.posterShape || "poster",
                background: background,
                description: value.description || value.meta.description || "",
                genres: value.genres || value.meta.genres || [],
                subtype: value.subtype,
                link: value.link,
                tmdbId: value.meta.tmdbId || value.tmdbId
            });
        }
        return value;
    }

    getMetasBySubtypes(subtypes) {
        return this._metasForSubtypes(subtypes, null);
    }

    getMetasBySubtypesAndName(subtypes, nameToSearch) {
        if (nameToSearch != null && String(nameToSearch).trim() === "*") {
            return this.getMetasBySubtypes(subtypes);
        }
        return this._metasForSubtypes(subtypes, nameToSearch);
    }

    /**
     * Newest-first order is fixed when the catalog is loaded. Reading a
     * subtype (or several, for Kan 88's alias keys) keeps that order.
     * A name search filters it and does not reshuffle the remaining series.
     */
    _metasForSubtypes(subtypes, nameToSearch) {
        const wanted = new Set(subtypes || []);
        const searchTerm = nameToSearch == null
            ? null
            : repairTitle(String(nameToSearch).trim()).normalize("NFKC").toLowerCase();
        const metas = [];
        const seen = new Set();
        for (const value of Object.values(this._seriesList)) {
            if (!value || !wanted.has(value.subtype) || !value.id || seen.has(value.id)) continue;
            if (searchTerm != null) {
                const seriesName = value.name ? repairTitle(value.name).normalize("NFKC").toLowerCase() : "";
                if (!seriesName.includes(searchTerm)) continue;
            }
            seen.add(value.id);
            metas.push(this._vodCatalogMeta(value));
        }
        return metas;
    }

    getMetasBySubtype(subtype) {
        return this._metasForSubtypes([subtype], null);
    }

    getMetasBySubtypeAndName(subtype, nameToSearch) {
        if (nameToSearch != null && String(nameToSearch).trim() === "*") {
            return this.getMetasBySubtype(subtype);
        }
        return this._metasForSubtypes([subtype], nameToSearch);
    }

    _vodCatalogMeta(value) {
        if (value.meta && value.id && value.type) {
            return {
                id: value.id,
                type: value.type,
                name: value.name,
                poster: value.poster,
                posterShape: value.meta.posterShape || "poster",
                background: value.background,
                description: value.description,
                genres: value.genres,
                subtype: value.subtype,
                link: value.link,
                tmdbId: value.meta.tmdbId || value.tmdbId,
                latestEpisodeDate: value.latestEpisodeDate,
                videos: value.meta.videos || []
            };
        }
        return value;
    }

    /**
     * Order every loaded catalog once. kanArchive and live TV stay in the
     * order they were loaded. Every other subtype is newest-first, with the
     * loaded order kept for series that have no date.
     */
    sortLoadedCatalogs() {
        const sourceOrder = [];
        const sortable = [];
        for (const item of Object.values(this._seriesList)) {
            if (!item) continue;
            if (keepsSourceOrder(item.subtype)) sourceOrder.push(item);
            else sortable.push(item);
        }
        const sorted = sortSeriesNewestFirst(sortable);
        const next = {};
        for (const item of sourceOrder) {
            if (item.id) next[item.id] = item;
        }
        for (const item of sorted) {
            if (item.id) next[item.id] = item;
        }
        this._seriesList = next;
    }

    async getMetaById(id){
        const log4js = require("./logger");
        const logger = log4js.getLogger("srList");

        if (this._seriesList[id] == undefined){
            logger.debug("getMetaById => id not found in memory: " + id);

            // Try to load from database if not in memory
            if (this._databaseManager) {
                try {
                    logger.debug("getMetaById => Attempting to load series from database: " + id);
                    const seriesFromDb = await this._databaseManager.loadSeriesById(id);
                    if (seriesFromDb) {
                        // Add to memory for future access
                        this._seriesList[id] = seriesFromDb;
                        logger.debug("getMetaById => Loaded series from database: " + id + " (" + seriesFromDb.name + ")");
                        // Continue to return the loaded series
                    } else {
                        logger.debug("getMetaById => Series not found in database: " + id);
                        return {};
                    }
                } catch (error) {
                    logger.error("getMetaById => Failed to load series from database: " + error.message);
                    return {};
                }
            } else {
                return {};
            }
        }

        // At this point, the series is either in memory or was just loaded from database
        const item = this._seriesList[id];

        // For database-loaded items, we need to merge top-level and nested meta fields
            // DatabaseManager creates: {id, name, poster, background, link, type, subtype, genres, meta: {videos, description, genres, tmdbId, name, poster, background}}
            if (item.meta) {
                // Check if videos need to be lazy-loaded (empty or undefined)
                const needsLazyLoad = !item.meta.videos || item.meta.videos.length === 0;

                if (needsLazyLoad && this._databaseManager) {
                    logger.debug("getMetaById => Lazy-loading videos for: " + id);
                    try {
                        const videos = await this._databaseManager.loadVideosForSeries(id);
                        if (videos && videos.length > 0) {
                            item.meta.videos = videos;
                            logger.debug("getMetaById => Loaded " + videos.length + " videos for " + id);
                        }
                    } catch (error) {
                        logger.error("getMetaById => Failed to lazy-load videos: " + error.message);
                    }
                }

                const poster = item.type === "tv"
                    ? repairLivePoster(item.id, item.poster)
                    : item.poster;
                const background = item.type === "tv"
                    ? repairLivePoster(item.id, item.background || poster)
                    : item.background;
                const result = {
                    // Top-level required fields
                    id: item.id,
                    type: item.type,
                    subtype: item.subtype,
                    name: item.name,
                    poster: poster,
                    posterShape: item.meta.posterShape || "poster",
                    background: background,
                    link: item.link,
                    genres: item.genres,

                    // Nested meta fields
                    videos: item.meta.videos || [],
                    description: item.meta.description || item.description,
                    tmdbId: item.meta.tmdbId || item.tmdbId
                };
                logger.debug("getMetaById => returning database item with id: " + result.id + " name: " + result.name + " videos: " + (result.videos ? result.videos.length : 0));
                return shapeLiveDetailMeta(result);
            } else {
                // For ZIP-loaded items (legacy structure)
                logger.debug("getMetaById => returning ZIP item with id: " + item.id);
                return shapeLiveDetailMeta(item);
            }
    }
    
    async getStreamsById(id){
        var seriesId = id;
        var seasonId;
        var episodeId;
        if (seriesId.indexOf(":") > 0){
            var tempId = id.split(":")
            seriesId = tempId[0];
            seasonId = tempId[1];
            episodeId = tempId[2];
        }

        var meta = await this.getMetaById(seriesId);
        if (meta == undefined){ return [];}

        // For live TV, streams are directly on the meta object
        if (meta.streams) {
            return meta.streams;
        }

        // For on-demand content, streams are within the videos array
        var videos = meta["videos"];
        var streams = [];
        if (videos == undefined){ return [];}
        for (var i = 0; i < videos.length; i++){
            if (videos[i].id == id) {streams = videos[i].streams;}
        }
        return streams || [];
    }

    /**
     * Get the full video object by ID (includes episodeLink for on-demand stream resolution)
     * @param {string} id - The video ID in format "seriesId:seasonId:episodeId"
     * @returns {Promise<Object|null>} - The video object or null if not found
     */
    async getVideoById(id) {
	    const log4js = require("./logger");
	    const logger = log4js.getLogger("srList");
	    logger.info("getVideoById => Looking for video ID: " + id);
        var seriesId = id;
        if (seriesId.indexOf(":") > 0) {
            seriesId = id.split(":")[0];
        }

        var meta = await this.getMetaById(seriesId);
        if (!meta || !meta.videos) { return null; }

        for (var i = 0; i < meta.videos.length; i++) {
            if (meta.videos[i].id == id) {
                return meta.videos[i];
            }
        }
        return null;
    }

    setVideosById(id, videos){
        if ((id == undefined) || (id == "")){
            return;
       }
       var meta = this.getMetaById(id);
       meta.videos = videos;
       //console.log("Added videos to meta. No of Videos: " + meta.videos);
    }

    setStreamsById(id, streams){
        var seriesId = id.substring(0,id.indexOf(":"));
        var meta = this.getMetaById(seriesId);
        var videos = meta.videos;
        for (var i = 0; i < videos.length; i++){
            if (videos[i].id == id){
                videos[i].streams = streams;
            }

        }
    }

    /**
     * Find a series by TMDB ID
     * @param {number} tmdbId - The TMDB series ID
     * @returns {Object|null} - The series object or null if not found
     */
    findSeriesByTmdbId(tmdbId) {
        if (tmdbId == null || tmdbId === "") return null;
        const wanted = Number(tmdbId);
        if (!Number.isFinite(wanted)) return null;

        for (var [key, value] of Object.entries(this._seriesList)) {
            const stored = (value.meta && value.meta.tmdbId != null) ? value.meta.tmdbId : value.tmdbId;
            if (stored != null && Number(stored) === wanted) {
                return value;
            }
        }
        return null;
    }

    /**
     * Find a video (episode) by TMDB episode ID
     * @param {number} tmdbEpisodeId - The TMDB episode ID
     * @returns {Object|null} - Object with {seriesId, video} or null if not found
     */
    findVideoByTmdbEpisodeId(tmdbEpisodeId) {
        if (!tmdbEpisodeId) return null;

        for (var [seriesId, value] of Object.entries(this._seriesList)) {
            if (value.meta && value.meta.videos) {
                for (var i = 0; i < value.meta.videos.length; i++) {
                    if (value.meta.videos[i].tmdbEpisodeId === tmdbEpisodeId) {
                        return {
                            seriesId: seriesId,
                            video: value.meta.videos[i]
                        };
                    }
                }
            }
        }
        return null;
    }

    /**
     * Find a specific episode by TMDB series ID, season, and episode number
     * @param {number} tmdbSeriesId - The TMDB series ID
     * @param {number} season - Season number
     * @param {number} episode - Episode number
     * @returns {Object|null} - Object with {seriesId, video} or null if not found
     */
    findEpisodeByTmdbSeriesAndSeEp(tmdbSeriesId, season, episode) {
        if (!tmdbSeriesId) return null;

        const series = this.findSeriesByTmdbId(tmdbSeriesId);
        if (!series || !series.meta || !series.meta.videos) {
            return null;
        }

        for (var i = 0; i < series.meta.videos.length; i++) {
            var video = series.meta.videos[i];
            if (!hasNumberedSeason(video)) continue;
            var videoSeason = (video.season != null) ? parseInt(video.season, 10) : 1;
            var videoEpisode = (video.episode != null) ? parseInt(video.episode, 10) : 1;

            if (videoSeason === season && videoEpisode === episode) {
                return {
                    seriesId: series.id,
                    video: video
                };
            }
        }
        return null;
    }

    isValueExistById(id){
        if (this._seriesList[id] == undefined){
            return false; 
        }
        return true;
        
    }

    // Add an item to the list (each item is an object with an id and key-value pair)
    _addItem(item) {
        var errObj = this._validateSeriesEntryDetailed(item.id);
        if (errObj.errorStatus == true ) {
            return errObj.errorMessage + " Ignoring..."
        }
        this._seriesList[item.id] = item;
        
    }
    _validateSeriesEntryDetailed(id){
        var errObj ={
            errorStatus: false,
            errorMessage: ""
        }
        //make sure we do not have entries with null or empty id
        if (id == null || id == ""){
            errObj.errorStatus = true;
           errObj.errorStatus = true;
            errObj.errorMessage = "Series ID is either empty or null. Cannot add series.";
        }
        //prevent duplicate entries
        if (this.isValueExistById(id)){
            errObj.errorStatus = true;
            errObj.errorMessage = "Series Id " + id + " already exit.";
            return true;
        }
        return errObj;
    }

    _validateSeriesEntry(item){
        var errObj ={
            errorStatus: false,
            errorMessage: ""
        }
        //make sure we do not have entries with null or empty id
        if (item.id == null || item.id == ""){
            errObj.errorStatus = true;
           errObj.errorStatus = true;
            errObj.errorMessage = "Series ID is either empty or null. Cannot add series.";
        }
        //prevent duplicate entries
        if (this.isValueExistById(item.id)){
            errObj.errorStatus = true;
            errObj.errorMessage ="Series Id " + item.id + " already exit.";
            return true;
        }
        return errObj;
    }
}

module.exports = srList;