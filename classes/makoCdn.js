/**
 * Mako VOD streams are stored as bare CDN URLs. The database does not keep
 * which CDN a URL belongs to, and Supabase may return the AWS/CloudFront
 * copy before the Akamai copy. Token signing has to follow the host:
 * Akamai tickets are hdnea=..., CloudFront tickets are token=JWT, and each
 * CDN rejects the other CDN's token with HTTP 403.
 */

const AKAMAI = "AKAMAI";
const AWS = "AWS";

function hostnameOf(url) {
    if (!url || typeof url !== "string") return "";
    try {
        return new URL(url).hostname.toLowerCase();
    } catch (error) {
        return "";
    }
}

/**
 * CDN name for a Mako stream URL, from the host. Returns null when the
 * host is not a known Mako CDN.
 */
function cdnFromUrl(url) {
    const host = hostnameOf(url);
    if (!host) return null;
    if (host === "akamaized.net" || host.endsWith(".akamaized.net") || host.includes("akamai")) {
        return AKAMAI;
    }
    if (host === "cloudfront.net" || host.endsWith(".cloudfront.net") || host.endsWith(".amazonaws.com")) {
        return AWS;
    }
    return null;
}

/**
 * CDN used to request an entitlement ticket. The URL host wins over a
 * stored or defaulted cdn field, because database rows have no CDN and
 * were previously treated as Akamai.
 */
function cdnForStream(stream) {
    if (!stream) return AKAMAI;
    return cdnFromUrl(stream.url) || stream.cdn || AKAMAI;
}

function annotateMakoStream(stream) {
    if (!stream || typeof stream !== "object") return stream;
    return Object.assign({}, stream, { cdn: cdnForStream(stream) });
}

function annotateMakoStreams(streams) {
    if (!Array.isArray(streams)) return [];
    return streams.map(annotateMakoStream);
}

/**
 * Playback order: Akamai first (the addon play route already rewrites
 * those masters), then AWS, then anything else. Order in the database
 * or ZIP does not matter.
 */
function orderedMakoStreams(streams) {
    const annotated = annotateMakoStreams(streams).filter(stream => stream && stream.url);
    const rank = { AKAMAI: 0, AWS: 1 };
    return annotated.slice().sort((a, b) => {
        const ra = rank[a.cdn] != null ? rank[a.cdn] : 2;
        const rb = rank[b.cdn] != null ? rank[b.cdn] : 2;
        return ra - rb;
    });
}

function selectMakoStream(streams) {
    const ordered = orderedMakoStreams(streams);
    return ordered[0] || null;
}

/**
 * Akamai tickets use hdnea=. AWS/CloudFront tickets use token=<JWT>.
 * hdntl= appears on variant paths after the master is fetched.
 */
function hasMakoToken(url) {
    if (!url || typeof url !== "string") return false;
    return /(?:^|[?&])(?:hdnea|token|hdntl)=/i.test(url);
}

module.exports = {
    AKAMAI,
    AWS,
    hostnameOf,
    cdnFromUrl,
    cdnForStream,
    annotateMakoStream,
    annotateMakoStreams,
    orderedMakoStreams,
    selectMakoStream,
    hasMakoToken
};
