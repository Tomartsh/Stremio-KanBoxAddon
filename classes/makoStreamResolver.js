const { v1: uuidv1 } = require('uuid');
const log4js = require("log4js");
const { fetchData } = require("./utilities.js");
const { URL_MAKO_ENTITLEMENT_SERVICES } = require("./constants");
const { cdnForStream, orderedMakoStreams } = require("./makoCdn");

const logger = log4js.getLogger("MakoStreamResolver");

function generateDeviceID() {
    const uuidStr = uuidv1().toUpperCase();
    return `W${uuidStr.slice(0, 8)}${uuidStr.slice(9)}`;
}

async function getTicketForStream(streamUrl, cdn) {
    const deviceId = generateDeviceID();
    logger.debug(`getTicketForStream => Generated device ID: ${deviceId}`);
    
    const link = `${URL_MAKO_ENTITLEMENT_SERVICES}?et=gt&lp=${streamUrl}&rv=${cdn}`;
    
    try {
        const ticketPage = await fetchData(link, true);
        
        if (!ticketPage?.tickets?.[0]) {
            logger.warn(`getTicketForStream => No tickets found for ${cdn}`);
            return null;
        }

        const ticket = ticketPage.tickets[0].ticket;
        const ticketUrl = ticketPage.tickets[0].url;
        
        // Build final playable URL
        let finalUrl = streamUrl;
        if (ticketUrl && !ticketUrl.startsWith('/')) {
            finalUrl = ticketUrl;
        }
        
        // Add ticket to URL
        if (finalUrl.includes('?')) {
            finalUrl = `${finalUrl}&${ticket}`;
        } else {
            finalUrl = `${finalUrl}?${ticket}`;
        }
        
        logger.debug(`getTicketForStream => Successfully got ticket for ${cdn}`);
        return finalUrl;
        
    } catch (error) {
        logger.error(`getTicketForStream => Error getting ticket: ${error.message}`);
        return null;
    }
}

async function resolveStreams(episodeStreams) {
    logger.debug(`resolveStreams => Resolving ${episodeStreams.length} streams`);
    
    const resolvedStreams = [];
    
    // Prefer Akamai, then AWS. CDN comes from the URL host so a missing
    // or wrong stored cdn field cannot request the other CDN's token.
    const sortedStreams = orderedMakoStreams(episodeStreams);

    for (const stream of sortedStreams) {
        const cdnName = cdnForStream(stream);
        const playableUrl = await getTicketForStream(stream.url, cdnName);
        if (playableUrl) {
            resolvedStreams.push({
                name: `Mako ${cdnName}`,
                title: `${cdnName} CDN`,
                url: playableUrl,
                behaviorHints: {
                    notWebReady: false,
                    bingeGroup: `mako-${cdnName.toLowerCase()}`
                }
            });
        }
    }
    
    return resolvedStreams;
}

module.exports = {
    generateDeviceID,
    getTicketForStream,
    resolveStreams
};