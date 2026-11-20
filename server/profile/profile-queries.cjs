// profile-queries.cjs — ProfileQueries: {t:"profile"} -> {t:"profile", p}
// — the asking account's own profile view, null for a guest.
/* containers-login Task 5. The view goes only to the socket that asks, and
   only for its own cid; the reply is data, never player text. */
"use strict";

class ProfileQueries {
  constructor({ profiles }) {
    this.profiles = profiles;       // ProfileBook (view)
  }

  onProfile(ws) {
    const p = ws.kind === "account" ? this.profiles.view(ws.cid) : null;
    ws.send(JSON.stringify({ t: "profile", p }));
  }
}

module.exports = { ProfileQueries };
