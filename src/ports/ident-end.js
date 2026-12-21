// src/ports/ident-end.js — the relay's {t:"ident", k} replies that end a
// line for good: no reconnect, and nothing held is sent. Each maps to the
// text key the room's net dies with. "elsewhere": a newer tab of this id
// took over. "banned": the owner banned this id or connection (players-admin
// T8). This is the ONE list. The adapters (relay-presence, relay-inbox,
// relay-ident) and the app's account line import it from here.
export const IDENT_END = Object.freeze({ elsewhere: "net.elsewhere", banned: "net.banned" });
export const endsLine = (m) => !!m && typeof m.k === "string" && Object.hasOwn(IDENT_END, m.k);
