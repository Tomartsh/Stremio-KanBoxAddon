const test = require("node:test");
const assert = require("node:assert/strict");

const {
    cdnFromUrl,
    cdnForStream,
    orderedMakoStreams,
    selectMakoStream,
    hasMakoToken
} = require("../classes/makoCdn");

const AKAMAI_S1E1 = "https://mako-vod.akamaized.net/i/VOD/KESHET/Dani_Hollywood/S01/Dani_Hollywood_01_060108_VOD_nncei9/Dani_Hollywood_01_060108_VOD_nncei9_,550,850,1400,2200,.mp4.csmil/master.m3u8";
const AWS_S1E1 = "https://d3par5938i20jq.cloudfront.net/hls/VOD/KESHET/Dani_Hollywood/S01/Dani_Hollywood_01_060108_VOD_nncei9/Dani_Hollywood_01_060108_VOD_nncei9_,550,850,1400,2200,.mp4.csmil/index.m3u8";
const AKAMAI_S1E2 = "https://mako-vod.akamaized.net/i/VOD/KESHET/Dani_Hollywood/S01/Dani_Hollywood_02_070108_VOD_ujn503/Dani_Hollywood_02_070108_VOD_ujn503_,550,850,1400,2200,.mp4.csmil/master.m3u8";
const AWS_S1E2 = "https://d3par5938i20jq.cloudfront.net/hls/VOD/KESHET/Dani_Hollywood/S01/Dani_Hollywood_02_070108_VOD_ujn503/Dani_Hollywood_02_070108_VOD_ujn503_,550,850,1400,2200,.mp4.csmil/index.m3u8";

test("CDN is detected from the stream URL host", () => {
    assert.equal(cdnFromUrl(AKAMAI_S1E1), "AKAMAI");
    assert.equal(cdnFromUrl(AWS_S1E1), "AWS");
    assert.equal(cdnFromUrl("https://makostore-hd.akamaized.net/x/master.m3u8"), "AKAMAI");
    assert.equal(cdnFromUrl("https://d115f0d90gqdzx.cloudfront.net/x/index.m3u8"), "AWS");
    assert.equal(cdnFromUrl("https://example.com/video.m3u8"), null);
    assert.equal(cdnFromUrl(""), null);
});

test("URL host wins over a stored or defaulted AKAMAI cdn field", () => {
    assert.equal(cdnForStream({ url: AWS_S1E1, cdn: "AKAMAI" }), "AWS");
    assert.equal(cdnForStream({ url: AWS_S1E1 }), "AWS");
    assert.equal(cdnForStream({ url: AKAMAI_S1E1, cdn: "AWS" }), "AKAMAI");
    assert.equal(cdnForStream({ url: AKAMAI_S1E2 }), "AKAMAI");
});

test("Akamai is preferred regardless of database or ZIP order", () => {
    const awsFirst = [
        { url: AWS_S1E1, name: "AWS" },
        { url: AKAMAI_S1E1, name: "AKAMAI" }
    ];
    const akamaiFirst = [
        { url: AKAMAI_S1E2, cdn: "AKAMAI" },
        { url: AWS_S1E2, cdn: "AWS" }
    ];

    assert.equal(selectMakoStream(awsFirst).url, AKAMAI_S1E1);
    assert.equal(selectMakoStream(awsFirst).cdn, "AKAMAI");
    assert.equal(cdnForStream(selectMakoStream(awsFirst)), "AKAMAI");

    assert.equal(selectMakoStream(akamaiFirst).url, AKAMAI_S1E2);
    assert.deepEqual(orderedMakoStreams(awsFirst).map(stream => stream.cdn), ["AKAMAI", "AWS"]);
    assert.deepEqual(orderedMakoStreams(akamaiFirst).map(stream => stream.url), [AKAMAI_S1E2, AWS_S1E2]);
});

test("an AWS-only list still selects CloudFront and the AWS ticket name", () => {
    const selected = selectMakoStream([{ url: AWS_S1E1, cdn: "AKAMAI" }]);
    assert.equal(selected.url, AWS_S1E1);
    assert.equal(cdnForStream(selected), "AWS");
});

test("ZIP streams that already carry cdn still follow the URL host", () => {
    const zipAwsFirst = [
        { url: AWS_S1E2, cdn: "AWS" },
        { url: AKAMAI_S1E2, cdn: "AKAMAI" }
    ];
    const selected = selectMakoStream(zipAwsFirst);
    assert.equal(selected.url, AKAMAI_S1E2);
    assert.equal(cdnForStream(selected), "AKAMAI");
    assert.equal(cdnForStream(zipAwsFirst[0]), "AWS");
});

test("Akamai tickets use hdnea and AWS tickets use token", () => {
    assert.equal(hasMakoToken(AKAMAI_S1E1 + "?hdnea=st=1~exp=2~acl=/*~hmac=ab"), true);
    assert.equal(hasMakoToken(AWS_S1E1 + "?token=eyJhbGciOiJIUzI1NiJ9.payload.sig"), true);
    assert.equal(hasMakoToken(AKAMAI_S1E1), false);
    assert.equal(hasMakoToken(AWS_S1E1), false);
});

test("a CloudFront URL labelled AKAMAI still asks for the AWS ticket", () => {
    // One published ZIP row stored a CloudFront host as AKAMAI. Signing
    // must follow the host or CloudFront answers 403.
    const mismatched = {
        url: "https://d115f0d90gqdzx.cloudfront.net/hls/VOD/example/index.m3u8",
        cdn: "AKAMAI"
    };
    assert.equal(cdnForStream(mismatched), "AWS");
});
