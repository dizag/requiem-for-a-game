// routes.cjs — HttpRoutes: the relay's HTTP side. /rooms (the lobby's
// list), /room-map (one code's map), /debug and /drop (the inspection,
// behind the admin password unless debugOpen), /export (one page of the
// game database, ALWAYS behind the admin password) and the static files.
/* SOLID split Task 12. A {path: handler} table; a path not in it goes to
   the static files ("/" is the page). Built last of the relay's parts
   (it reads Lockstep, Conquest, the records and the archive); the server's
   "request" listener calls handle. The password comes in through the
   constructor (ADMIN_PASS of net-server.js) and is never logged. */
"use strict";
const path = require("path");
const Admin = require("../../relay-admin.cjs");
const RoomMap = require("../../relay-roommap.cjs");

const { clientKeyOf } = require("./client-key.cjs");
const { sendFile, sendPage } = require("./static-file.cjs");
const { SiteStamps } = require("./stamps.cjs");
const { STATIC_STAMP } = require("../config/relay-limits.cjs");
const { clientLog } = require("./client-log.cjs");

const JSON_HEAD = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const READ_METHODS = new Set(["GET", "HEAD"]);   // final fix wave M8: /auth-config

class HttpRoutes {
  constructor({ root, debugOpen, pass, rooms, records, conquests, lockstep, homes, archive, tagOf,
                mime, fs, clock, idents, authWeb, store, trustProxy, home = "/index.html", clientLogOn = false, stamp = false,
                sections = {}, banned = () => false, stats = null }) {
    this.root = root;               // the directory of the static files
    this.home = home;               // the page `/` serves (PAC_HOME_PAGE)
    this.debugOpen = debugOpen;     // PAC_DEBUG_OPEN=1: /debug and /drop open
    this.pass = pass;               // ADMIN_PASS (Basic auth of /debug and /drop)
    this.rooms = rooms;             // RoomRegistry (values, get, rooms)
    this.records = records;         // MazeRecords (ownedRec)
    this.conquests = conquests;     // Conquest (attackersIn)
    this.lockstep = lockstep;       // Lockstep (joinFeasible)
    this.homes = homes;             // HomeSquares (grid, set at load)
    this.archive = archive;         // ArchiveRing (list)
    this.tagOf = tagOf;             // cid -> its irreversible label
    this.mime = mime;               // extension -> Content-Type
    this.fs = fs;                   // node:fs (existsSync, statSync, createReadStream)
    this.clock = clock;             // { now, ... }
    this.authWeb = authWeb || "";   // PAC_FIREBASE_WEB: the page's public Firebase config (JSON)
    this.banned = banned;           // players-admin Task 8: client address -> true: banned (BanGate.refusesAddr)
    this.clientKey = clientKeyOf(trustProxy);   // PAC_TRUST_PROXY=1: behind nginx (client-key.cjs)
    // owner 2026-12-12: the files go out under names stamped with their content (stamps.cjs)
    this.stamps = stamp ? new SiteStamps({ fs, root, cfg: STATIC_STAMP }) : null;
    this.table = {
      "/rooms": (req, res) => this.roomsList(res),
      "/room-map": (req, res, u) => this.roomMap(res, u),
      "/debug": (req, res, u, p) => this.inspect(req, res, u, p),
      "/drop": (req, res, u, p) => this.inspect(req, res, u, p),
      // containers-login Task 8 (C2): public by design; never the service account
      "/auth-config": (req, res) => this.authConfig(req, res),
      // owner 2026-12-12: what a phone's page reports (PAC_CLIENT_LOG=1 only; client-log.cjs)
      "/client-log": clientLog({ on: clientLogOn }),
    };
    // owner 2027-01-02: stats = WorldStats (read(): counts only), the start screen's numbers
    if (stats) this.table["/stats"] = (req, res) => { res.writeHead(200, JSON_HEAD); res.end(JSON.stringify(stats.read())); };
    // containers-login Task 2: idents = { tickets, limiter } (account-side.cjs)
    if (idents) {
      this.idents = idents;
      this.table["/ident"] = (req, res) => this.ident(req, res);
    }
    // containers-login Task 12 (C5): store = the storage port (exportPage)
    // players-admin Task 7: sections = {section: async ({after, limit, since}) => page}
    // (player-exports.cjs), asked before the store's own sections
    this.sections = sections;
    if (store) {
      this.store = store;
      this.table["/export"] = (req, res, u) => this.exportPage(req, res, u);
    }
  }

  handle(req, res) {
    /* Task 13 fix 1: URL reads "\\" as "/", so "/x/..\\export" would reach
       /export past nginx; a backslash in the path (raw or %5C) is a 400 */
    if (/\\|%5c/i.test(String(req.url || "").split("?")[0])) { res.writeHead(400, JSON_HEAD); res.end('{"error":"path"}'); return; }
    const u = new URL(req.url || "/", "http://x");
    const p = decodeURIComponent(u.pathname);
    if (Object.hasOwn(this.table, p)) { this.table[p](req, res, u, p); return; }
    this.staticFile(req, res, p);
  }

  // Admin Task 2: /debug and /drop need the admin password (Basic auth)
  // unless debugOpen
  debugAllowed(req) {
    return this.debugOpen || this.adminOk(req);
  }

  // the admin password itself, debugOpen or not (/export: the whole database)
  adminOk(req) {
    return Admin.passOk(Admin.basicPass(req.headers.authorization), this.pass);
  }

  unauthorized(res) {
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="pac-admin"', ...JSON_HEAD });
    res.end('{"error":"unauthorized"}');
  }

  /* GET /export?section=&after=&limit=[&since=]: one page, {items: [[key,
     value]], next}; a section of `sections` (the players' part) first, else
     store.exportPage; no after = from the start, no limit = the cap; a
     refused argument (an unknown section) is a 400. Both serve from memory
     (the Firestore adapter's mirror), but visits: visitRecord.since. */
  async exportPage(req, res, u) {
    if (req.method !== "GET") { res.writeHead(405, JSON_HEAD); res.end('{"error":"get"}'); return; }
    if (!this.adminOk(req)) { this.unauthorized(res); return; }
    const q = u.searchParams;
    const args = { after: q.get("after"), ...this.numbersOf(q) };
    let page;
    try {
      page = await this.sectionOf(q.get("section"))(args);
    } catch (e) {
      res.writeHead(400, JSON_HEAD); res.end(JSON.stringify({ error: e.message })); return;
    }
    res.writeHead(200, JSON_HEAD);
    res.end(JSON.stringify(page));
  }

  // limit and since, each only when the query has it (absent = the default)
  numbersOf(q) {
    return Object.fromEntries(["limit", "since"].filter((k) => q.has(k)).map((k) => [k, Number(q.get(k))]));
  }

  // section -> its page function: the sections table first, else the store's
  sectionOf(section) {
    if (Object.hasOwn(this.sections, section)) return this.sections[section];
    return ({ after, limit }) => this.store.exportPage(section, after, ...(limit === undefined ? [] : [limit]));
  }

  // POST /ident: a new guest {id, key}, IDENT_PER_MIN per client (clientKey);
  // players-admin Task 8: a banned client address is a 403, before the limiter counts it
  ident(req, res) {
    if (req.method !== "POST") { res.writeHead(405, JSON_HEAD); res.end('{"error":"post"}'); return; }
    const addr = this.clientKey(req);
    if (this.banned(addr)) { res.writeHead(403, JSON_HEAD); res.end('{"error":"banned"}'); return; }
    if (!this.idents.limiter.allow(addr)) {
      res.writeHead(429, JSON_HEAD); res.end('{"error":"later"}'); return;
    }
    res.writeHead(200, JSON_HEAD);
    res.end(JSON.stringify(this.idents.tickets.issueGuest()));
  }

  // GET /auth-config: the page's Firebase web config, 404 while there is none;
  // final fix wave M8: GET and HEAD only (HEAD: the headers, no body)
  authConfig(req, res) {
    if (!READ_METHODS.has(req.method)) { res.writeHead(405, JSON_HEAD); res.end('{"error":"get"}'); return; }
    if (!this.authWeb) { res.writeHead(404, JSON_HEAD); res.end('{"error":"no login"}'); return; }
    res.writeHead(200, JSON_HEAD);
    res.end(this.authWeb);
  }

  // ---- лоби: списък на стаите (read-only; план A.1) ----
  roomsList(res) {
    const list = [];
    for (const r of this.rooms.values()) {
      /* Siege Task 18 (spec §7.2): a conquered maze of SIEGE_SEATS seats is
         public — listed awake or asleep, with its owner's label and the
         live seats that are not the owner's (the attackers) */
      /* world-map Task 12: every row names the room's map (a square's room
         is built on the square's form), so a page that enters or watches
         by code loads that map, not its URL's; none = the default */
      const mapOf = r.map ? { map: r.map } : {};
      if (r.sieged && this.records.ownedRec(r)) {
        list.push({ code: r.code, kind: "owned", owner: this.records.ownedRec(r).label,
                    attackers: r.sleeping ? 0 : this.conquests.attackersIn(r), ...mapOf });
        continue;
      }
      if (r.kind === "conquest") continue;   // частна: само за създателя (спец §3.5)
      const live = r.players.filter((q) => q && q.readyState === 1).length;
      if (!live) continue;
      const e = { code: r.code, name: r.name || r.code, host: r.host || "",
                  hid: r.hid || "",
                  players: live, N: r.N, ...mapOf,
                  state: r.started ? "тече" : "чака",
                  age: Math.round((this.clock.now() - (r.born || 0)) / 100) / 10 };
      if (r.started) {
        if (!this.lockstep.joinFeasible(r)) { e.join = false; list.push(e); continue; }
        e.join = true;
        if (r.hot) {
          const holes = this.holesOf(r);
          if (holes.length) e.holes = holes;
        }
      }
      list.push(e);
    }
    res.writeHead(200, JSON_HEAD);
    res.end(JSON.stringify(list));
  }
  /* G2: в горещата стая лобито трябва да вижда КОИ места са свободни
     (обявените дупки от r.free), не само че липсват играчи — иначе
     изборът на стол насред рунда е сляп пад върху първата дупка.
     Седалка с пауза-прозорец (pending) не се предлага: тя още
     „принадлежи" на загиналия; заета от жив socket също не. */
  holesOf(r) {
    const holes = [];
    for (let s = 0; s < r.N; s++) {
      if (!r.free || !r.free.has(s)) continue;
      if (r.pending && r.pending.has(s)) continue;
      const q = r.players[s];
      if (q && q.readyState === 1) continue;
      holes.push(s);
    }
    return holes;
  }

  // final fix 3: one code's map (an unlisted starter / grey square too)
  roomMap(res, u) {
    res.writeHead(200, JSON_HEAD);
    res.end(JSON.stringify(RoomMap.roomMapOf(u.searchParams.get("code"),
                                             { rooms: this.rooms.rooms, grid: this.homes.grid })));
  }

  // ---- наблюдение (преди статичните файлове) ----
  inspect(req, res, u, p) {
    if (!this.debugAllowed(req)) { this.unauthorized(res); return; }
    const out = {};
    if (p === "/drop") {
      const code = (u.searchParams.get("room") || "DEFAULT").toUpperCase();
      const r = this.rooms.get(code);
      if (!r) { res.writeHead(404); res.end('{"error":"няма такава стая"}'); return; }
      r.dropTo = Number(u.searchParams.get("to"));
      r.dropLeft = Math.max(0, Number(u.searchParams.get("n") || 0));
      out.ok = true; out.staya = code; out.dropTo = r.dropTo;
      out.dropLeft = r.dropLeft;
    } else {
      const only = u.searchParams.get("room");
      out.стаи = Array.from(this.rooms.values())
        .filter((r) => !only || r.code === only.toUpperCase()).map((r) => this.dump(r, u));
      out.архив = this.archive.list();      // затворени стаи — за оглед ПОСЛЕ
    }
    res.writeHead(200, JSON_HEAD);
    res.end(JSON.stringify(out));
  }
  dump(r, u) {
    return {
      // the private maze's seed is not shown (spec §1.1: others do not see it)
      стая: r.code, seed: r.kind === "conquest" ? undefined : r.seed, N: r.N,
      // CID-ът е единственото удостоверение (foreign()), затова огледът
      // НЕ го показва: само етикет — 8 hex от sha256, необратим.
      kind: r.kind, mode: r.mode, rules: r.rules,
      owner: r.owner ? this.tagOf(r.owner) : undefined, ownedAt: r.ownedAt,
      ownerSeat: r.ownerSeat,
      дупка: { към: r.dropTo, остава: r.dropLeft },
      играчи: r.players.filter(Boolean).map((ws) => ({
        idx: ws.__idx, ник: ws.nick || "", готов: ws.readyState === 1,
        приети: ws.rx || 0, препратени: ws.tx || 0,
        изхвърлени_за_него: ws.dropFor || 0,
      })),
      // fix 2: the X archive (new-core rooms only)
      cmds: r.cmds ? { ticks: r.cmds.size, baseAt: r.baseAt } : undefined,
      // Task 9: the steward, the last accepted snap, the empty maze
      steward: r.rules ? r.stewardSeat : undefined,
      snap: r.snap ? { tick: r.snap.tick, at: r.snap.at, h: r.snap.h } : undefined,
      sleeping: r.rules ? !!r.sleeping : undefined,
      последниКадри: r.log.slice(-(Number(u.searchParams.get("n") || 40))),
    };
  }

  staticFile(req, res, p0) {
    const p = p0 === "/" ? this.home : p0, st = this.stamps, typeOf = (f) => this.mime[path.extname(f)] || "application/octet-stream";
    const kept = st && st.fileOf(p);
    if (kept) { sendFile(req, res, { fs: this.fs, file: kept, type: typeOf(kept), keepS: STATIC_STAMP.maxAgeS }); return; }
    const root = this.root, plain = (st && st.plainOf(p)) || p;   // an earlier start's stamp: today's file
    const f = path.normalize(path.join(root, plain.replace(/^\/+/, "")));
    if (!f.startsWith(root + path.sep) || !this.fs.existsSync(f) || !this.fs.statSync(f).isFile()) {
      res.writeHead(404); res.end("404"); return;
    }
    if (st && path.extname(f) === ".html") { sendPage(req, res, { html: st.page(f), type: typeOf(f) }); return; }
    sendFile(req, res, { fs: this.fs, file: f, type: typeOf(f) });
  }
}

module.exports = { HttpRoutes };
