// web-config.cjs — webConfigOf: PAC_FIREBASE_WEB, the page's public Firebase
// config that GET /auth-config hands out. "" = no login. Anything else must
// be a JSON object, or the relay does not start (final fix wave M8): a typo
// would otherwise reach every page as a broken login. The error does not
// echo the value.
"use strict";

function webConfigOf(text) {
  if (!text) return "";
  let o = null;
  try { o = JSON.parse(text); } catch (e) { o = null; }
  if (!o || typeof o !== "object" || Array.isArray(o)) {
    throw new Error("PAC_FIREBASE_WEB is not a JSON object: refusing to start");
  }
  return text;
}

module.exports = { webConfigOf };
