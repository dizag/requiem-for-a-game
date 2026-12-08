#!/usr/bin/env node
// tools/dbg/bot.cjs — a debug tool (owner 2026-12-08: "a tool that acts as
// a client, so you can debug"). Headless game tabs, one per player, driven
// by short commands, so a bug can be followed step by step without a hand
// on the keys.
//
//   node tools/dbg/bot.cjs serve [--url http://127.0.0.1:8787/] [--port 8799]
//        starts the browser and waits for commands (run it in the background)
//   node tools/dbg/bot.cjs <command ...> [--port 8799]
//        sends one command to the running bot and prints its answer
//
// Commands (on the current tab; "use NICK" picks another):
//   open NICK          a player tab, nick set in the lobby: the player of
//                      .dbg/NICK.json if it is there (back after a restart),
//                      else a new guest whose ticket goes there (for ask.cjs);
//                      a ticket is never printed
//   use NICK           make NICK's tab the current one
//   state              the tab's state (cur, mode, seat, hero, net ...)
//   maze               click MY MAZE in the lobby
//   click SELECTOR     click an element (e.g. "#portal button[data-x='attack']")
//   panel              the portal panel's text and buttons
//   walk x,y | dot | ghost   walk the hero there (stop ends it)
//   stop               stop walking
//   portal x,y         walk onto a portal cell until the hero is parked there
//   win                inject a conquest win (the gates' way) and wait for it
//   exit               leave the room (to the lobby)
//   log [n]            the event log's last n lines
//   eval JS            any expression in the page (debug only)
//   errors             the page's uncaught errors so far
//   shot FILE          a screenshot
//   quit               close the browser and stop
// Playwright: playwright-core from PAC_PW (default ~/.local/bin/node_modules/
// playwright-core) and the cached headless chromium (PAC_CHROME overrides).
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const P = require("./page-probes.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const DBG = path.join(ROOT, ".dbg");
const PW = process.env.PAC_PW || path.join(os.homedir(), ".local/bin/node_modules/playwright-core");
const CHROME = process.env.PAC_CHROME || path.join(os.homedir(),
  "Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell");
const WAIT = { room: 12000, win: 15000, park: 15000, step: 100 };

function flag(argv, name, def) {
  const i = argv.indexOf(name);
  if (i < 0) return def;
  const v = argv[i + 1]; argv.splice(i, 2); return v;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const v = await fn(); if (v) return v; } catch (e) { /* the page is between worlds */ }
    await sleep(WAIT.step);
  }
  return null;
}

// a probe's source called with its argument (Playwright evaluates a string
// as an expression: a function source alone would not run)
const call = (page, src, arg) => page.evaluate("(" + src + ")(" + JSON.stringify(arg === undefined ? null : arg) + ")");

// ---- the bot: tabs by nick, one current
class Bot {
  constructor(browser, url) { this.browser = browser; this.url = url; this.tabs = new Map(); this.cur = null; }
  page() { if (!this.cur) throw new Error("no tab: open NICK first"); return this.tabs.get(this.cur).page; }
  st() { return call(this.page(), P.ST); }

  async open(nick) {
    const ctx = await this.browser.newContext({ viewport: { width: 900, height: 820 } });
    await ctx.addInitScript(P.VISIBLE);
    const file = path.join(DBG, nick + ".json");
    const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
    if (saved) await ctx.addInitScript(P.SEAT_TICKET(saved));
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(this.url);
    await page.waitForSelector("#lobbyNick", { timeout: 8000 });
    await page.fill("#lobbyNick", nick);
    this.tabs.set(nick, { ctx, page, errors });
    this.cur = nick;
    const who = await waitFor(() => call(page, P.TICKET), 5000);
    if (who) { fs.mkdirSync(DBG, { recursive: true }); fs.writeFileSync(file, JSON.stringify(who)); }
    return { opened: nick, back: !!saved && !!who && who.id === saved.id, who: who ? ".dbg/" + nick + ".json" : null };
  }
  use(nick) { if (!this.tabs.has(nick)) throw new Error("no tab " + nick); this.cur = nick; return { cur: nick }; }
  async maze() {
    await this.page().click("button[data-x='maze']");
    return waitFor(async () => { const s = await this.st(); return s && s.opened && !s.lobby && s.hero ? s : null; }, WAIT.room);
  }
  async click(sel) { await this.page().click(sel, { timeout: 5000 }); await sleep(300); return this.st(); }
  async walk(goal) {
    const kind = /^\d+,\d+$/.test(goal) ? "cell:" + goal : goal;
    await call(this.page(), P.WALK, [kind, true]);
    return { walking: kind };
  }
  async portal(cell) {
    const pg = this.page();
    await call(pg, P.WALK, ["cell:" + cell, true]);
    const s = await waitFor(async () => { const x = await this.st(); return x && x.parked && String(x.seat) in x.parked ? x : null; }, WAIT.park);
    await call(pg, P.STOP);
    return s ? { parked: s.parked, panel: await call(pg, P.PANEL) } : { parked: null, state: await this.st() };
  }
  async win() {
    const pg = this.page();
    await waitFor(async () => { const s = await this.st(); return s && s.hero && s.hero.alive; }, WAIT.room);
    await call(pg, P.WIN);
    return (await waitFor(async () => { const s = await this.st(); return s && s.state === "win" ? s : null; }, WAIT.win)) || this.st();
  }
  async exit() { await this.page().evaluate("window.__PAC_APP.exit()"); await sleep(800); return this.st(); }
}

// one table entry per command: (bot, rest of the line) -> answer
const COMMANDS = {
  open: (b, a) => b.open(a),
  use: (b, a) => b.use(a),
  state: (b) => b.st(),
  maze: (b) => b.maze(),
  click: (b, a) => b.click(a),
  panel: (b) => call(b.page(), P.PANEL),
  walk: (b, a) => b.walk(a),
  stop: (b) => call(b.page(), P.STOP),
  portal: (b, a) => b.portal(a),
  win: (b) => b.win(),
  exit: (b) => b.exit(),
  log: (b, a) => call(b.page(), P.LOG, Number(a) || 10),
  eval: (b, a) => b.page().evaluate(a),
  errors: (b) => b.tabs.get(b.cur).errors,
  shot: async (b, a) => { await b.page().screenshot({ path: a }); return { shot: a }; },
};

async function serve(argv) {
  const url = flag(argv, "--url", "http://127.0.0.1:8787/");
  const port = Number(flag(argv, "--port", "8799"));
  const { chromium } = require(PW);
  const browser = await chromium.launch(fs.existsSync(CHROME) ? { executablePath: CHROME } : {});
  const bot = new Bot(browser, url);
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", async () => {
      const line = body.trim(), sp = line.indexOf(" ");
      const cmd = sp < 0 ? line : line.slice(0, sp), arg = sp < 0 ? "" : line.slice(sp + 1);
      let out;
      if (cmd === "quit") { res.end("bye\n"); await browser.close(); server.close(); return; }
      try {
        if (!Object.hasOwn(COMMANDS, cmd)) throw new Error("unknown command " + cmd);
        out = await COMMANDS[cmd](bot, arg);
      } catch (e) { out = { error: e.message }; }
      res.end(JSON.stringify(out, null, 1) + "\n");
    });
  });
  server.listen(port, "127.0.0.1", () => console.log("bot ready on 127.0.0.1:" + port + " -> " + url));
}

function send(argv) {
  const port = Number(flag(argv, "--port", "8799"));
  const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/" }, (res) => {
    res.setEncoding("utf8"); res.on("data", (d) => process.stdout.write(d));
  });
  req.on("error", (e) => { console.error("bot not running: " + e.message); process.exitCode = 3; });
  req.end(argv.join(" "));
}

const argv = process.argv.slice(2);
if (argv[0] === "serve") serve(argv.slice(1)).catch((e) => { console.error(e.message); process.exitCode = 1; });
else if (argv.length) send(argv);
else { console.error("usage: node tools/dbg/bot.cjs serve | <command ...>"); process.exitCode = 1; }
