#!/usr/bin/env node
// tools/dbg/ask.cjs — a debug tool (owner 2026-12-08: "a tool that calls the
// server's API, so you can debug"). It opens the relay's socket as a player,
// sends one or more messages and prints the answers it waits for.
//
//   node tools/dbg/ask.cjs [--url ws://127.0.0.1:8787/room] [--who <file>]
//        <message JSON> <answer type> [<message JSON> <answer type> ...]
//
//   e.g. node tools/dbg/ask.cjs --who .dbg/b.json '{"t":"map"}' map
//        node tools/dbg/ask.cjs --who .dbg/b.json '{"t":"wallet"}' wallet
//
// --who: a JSON file {id, key, tab} — a player's ticket, as the page keeps
// it (localStorage pac.ids[id].key, sessionStorage pac.me {id, tab}). The
// same tab as the page's: the relay's newest-tab rule would else take the
// page's session away. Without --who the relay mints a new guest. The
// ticket is never printed; an "ident" answer is shown without its id/key.
// Keep who-files in .dbg/ (git-ignored). Only for the dev relay.
// Exit codes: 0 every answer came, 1 bad usage, 3 an answer did not come.
"use strict";
const fs = require("node:fs");
const crypto = require("node:crypto");
const WebSocket = require("ws");

const WAIT_MS = 5000;
const USAGE = "usage: node tools/dbg/ask.cjs [--url <ws url>] [--who <file>] <msg JSON> <answer type> [...]";
const FLAGS = { "--url": "url", "--who": "who" };

function parseArgs(argv) {
  const o = { url: "ws://127.0.0.1:8787/room", who: null, asks: [] };
  let i = 0;
  while (i < argv.length && Object.hasOwn(FLAGS, argv[i])) { o[FLAGS[argv[i]]] = argv[i + 1]; i += 2; }
  const rest = argv.slice(i);
  if (!rest.length || rest.length % 2) throw new Error(USAGE);
  for (let k = 0; k < rest.length; k += 2) o.asks.push({ msg: JSON.parse(rest[k]), want: rest[k + 1] });
  return o;
}

// what is shown of an answer: an ident answer never with its ticket
const SHOWN = { ident: (m) => ({ t: "ident", k: m.k }) };
const shown = (m) => (SHOWN[m.t] || ((x) => x))(m);

function run({ url, who, asks }) {
  const me = who ? JSON.parse(fs.readFileSync(who, "utf8")) : { tab: crypto.randomBytes(6).toString("hex") };
  const ws = new WebSocket(url);
  let step = -1;
  const timer = { id: null };
  const next = () => {
    step += 1;
    clearTimeout(timer.id);
    if (step >= asks.length) { ws.close(); process.exitCode = 0; return; }
    const want = asks[step].want;
    timer.id = setTimeout(() => { console.error("no " + want + " answer"); process.exitCode = 3; ws.close(); }, WAIT_MS);
    ws.send(JSON.stringify(asks[step].msg));
  };
  ws.on("open", () => ws.send(JSON.stringify({ t: "ident", id: me.id, key: me.key, tab: me.tab })));
  ws.on("message", (buf) => {
    let m; try { m = JSON.parse(String(buf)); } catch (e) { return; }
    if (step < 0 && m.t === "ident") { console.log(JSON.stringify(shown(m))); next(); return; }
    if (step >= 0 && step < asks.length && m.t === asks[step].want) { console.log(JSON.stringify(shown(m), null, 1)); next(); }
  });
  ws.on("error", (e) => { console.error("socket: " + e.message); process.exitCode = 3; });
}

try { run(parseArgs(process.argv.slice(2))); }
catch (e) { console.error(e.message); process.exitCode = 1; }
