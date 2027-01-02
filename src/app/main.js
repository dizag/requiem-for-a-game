// src/app/main.js — the page's composition root (B0 T14; SOLID split
// Tasks 15-16): picks the adapters (Pixel Night assets, Canvas2D, DOM HUD,
// keys + touch, the relay Net), builds PageState, SessionOpener (with RoomExit
// and DevVisitSession), the portal and world-map wirings, SignalRouter and
// SessionHooks, wires them, then opens ?dev=visit, the ?room= link or the
// lobby. Reconnect, BACK, the held seat and the hidden-tab keepalive stay in the net adapter.
import * as Core from "../core/index.js";
import { TEST_PLUGINS, registryWith } from "../plugins/index.js";
import { DEFAULTS, DESKTOP, AUDIO } from "../config/numbers.js";
import { MOBILE } from "../config/mobile.js";
import { loadAssets } from "../adapters/assets-pixelnight/theme.js";
import { DRAW } from "../adapters/assets-pixelnight/artifacts.js";
import { createCanvas2D } from "../adapters/render-canvas2d/render.js";
import { CITY_3D } from "../config/city-3d.js";
import { CITY_LOOKS } from "../config/city-looks.js";
import { cityLook } from "./city-look.js";
import { CELL as TERRAIN } from "../core/layers/terrain.js";
import { heroCol } from "../adapters/render-canvas2d/draw.js";
import { createHud, createAlertBar } from "../adapters/hud-dom/hud.js";
import { createTempoLog } from "../adapters/hud-dom/tempo.js";
import { createKeys } from "../adapters/input-keys/keys.js";
import { createDesktopKeys } from "../adapters/input-keys/keys-desktop.js";
import { createTouch } from "../adapters/input-touch/touch.js";
import { createRelayNet, openPresence } from "../adapters/net-relay/relay-net.js";
import { NetlogPage } from "./netlog-page.js";
import { createCommandPanel } from "../adapters/hud-dom/command-panel.js";
import { createBot } from "../adapters/input-bot/bot.js";
import { createVisitPolicy } from "./dev-visit.js";
import { replayBundle } from "../adapters/net-relay/catchup.js";
import { createLoop, exitPick } from "./loop.js";
import { bindPageClose } from "./page-close.js";
import { createLobby } from "./lobby.js";
import { createStatsFeed } from "./lobby/stats.js";
import { LOBBY_STATS } from "../config/lobby-stats.js";
import { createPreloader } from "./preloader.js";
import { createPosterGlint } from "./wait/poster-glint.js";
import { POSTER_GLINT } from "../config/poster.js";
import { ModelsGate } from "./models-gate.js";
import { ClientLog } from "./client-log.js";
import { createShell } from "./shell.js";
import { IdBook } from "./identity/id-book.js";
import { IdClient, makeCid } from "./identity/id-client.js";
import { createNickSync } from "./identity/nick-sync.js";
import { createAccount } from "./account/wire.js";
import { createAdminLink } from "../adapters/hud-dom/admin-link.js";
import { createFirebaseAuth } from "../adapters/auth-firebase/firebase-auth.js";
import { createNoneAuth } from "../adapters/auth-none/none-auth.js";
import { setLang, t } from "../lang/index.js";
import { WalletWiring } from "./wallet/wiring.js";
import { bankedOf } from "../config/wallet-rate.js";
import { PortalWiring } from "./portal/wiring.js";
import { WorldMapWiring } from "./worldmap/wiring.js";
import { mapPickWatch } from "./worldmap/map-pick.js";
import { CommandWiring } from "./command/wiring.js";
import { AttackBook } from "./command/attack-book.js";
import { commandingNo } from "./command/commanding.js";
import { hereNormal } from "./tempo/here-normal.js";
import { createSeatTints } from "./worldmap/tint.js";
import { ShopWiring } from "./shop/wiring.js";
import { FeeWiring } from "./fee/wiring.js";
import { TempoWiring } from "./tempo/wiring.js";
import { BaitWiring } from "./command/bait-wiring.js";
import { MissionWiring } from "./mission/wiring.js";
import { Toast } from "./toast/toast.js";
import { MarketWiring } from "./market/wiring.js";
import { MarketReplies } from "./market/replies.js";
import { createEventLogWiring } from "./eventlog/wiring.js";
import { createLogToggle } from "./eventlog/toggle.js";
import { createAudioWiring } from "./audio/wiring.js";
import { createAudio } from "../adapters/audio-webaudio/audio.js";
import { createSettingsStore } from "./settings/store.js";
import { bindVolumes } from "./settings/audio-volumes.js";
import { masterMute } from "./settings/master-mute.js";
import { createSettingsPanel } from "../adapters/hud-dom/settings-panel.js";
import { LENS } from "../config/lens.js";
import { createLensStore, effectsForLook } from "./lens/store.js";
import { mountLensLayers } from "../adapters/hud-dom/lens-layers.js";
import { createLensRows } from "../adapters/hud-dom/settings-lens.js";
import { QUALITY } from "../config/quality.js";
import { settingsOf, gpuOf } from "./quality/levels.js";
import { createQualityStore } from "./quality/store.js";
import { createQualityMonitor } from "./quality/monitor.js";
import { wireQuality } from "./quality/wiring.js";
import { LOOK_CHOICE } from "../config/look-choice.js";
import { chooseLook } from "./look/choice.js";
import { createLookPick } from "./look/pick.js";
import { createLookRows } from "../adapters/hud-dom/settings-look.js";
import { keyLabel } from "../adapters/hud-dom/key-label.js";
import { KEY_ACTIONS, KEY_SLOTS, DEFAULT_BINDINGS } from "../config/keys.js";
import { SOUND_GROUPS, VOLUME_DEFAULTS, VOLUME_CURVE } from "../config/audio.js";
import WORLD from "../config/world.json" with { type: "json" };
import { PageState } from "./session/page-state.js";
import { SignalRouter } from "./signals.js";
import { SessionHooks } from "./session/session-hooks.js";
import { SessionOpener } from "./session/session-opener.js";
import { StalePage } from "./session/stale-page.js";
import { LoopMaker } from "./session/loop-maker.js";
import { RoomExit } from "./session/room-exit.js";
import { HeroBack } from "./session/hero-back.js";
import { DevVisitSession } from "./session/dev-visit-session.js";
import { appHooks } from "./app-hooks.js";
import { testPluginIds, rulesHexOf, worldMaker } from "./rules.js";
import { ViewModel } from "./view-mode/model.js";
import { isDesktopBrowser } from "./view-mode/browser-kind.js";
import { createViewMode, byView } from "./view-mode/controller.js";
import { createViewToggle } from "./view-mode/view.js";
import { createSurface } from "./view-mode/surface.js";
import { scaledDesk } from "./view-mode/desk-scale.js";
import { hotkeyCalls, escClosers } from "./view-mode/desktop-calls.js";
import { escChain } from "./view-mode/esc-chain.js";
import { createExitConfirm } from "./view-mode/exit-confirm.js";
import { createClansModal } from "./view-mode/clans-modal.js";
import { WaitBook } from "./wait/wait-book.js";
import { LoadingScreen } from "./wait/loading-screen.js";
import { painted } from "./wait/painted.js";
import { createMazeWait } from "./wait/maze-wait.js";
import { startPage, marketAsking } from "./start-page.js";

// ?lang=bg picks the language of every on-screen text (English otherwise);
// set before any adapter builds its labels.
setLang(new URLSearchParams(location.search).get("lang"));

const STD_IDS = Core.STD_PLUGINS.map((p) => p.id);
const TEST_IDS = testPluginIds(location.search, TEST_PLUGINS);      // ?plugins= (rules.js)
const PLUGIN_REG = TEST_IDS.length
  ? registryWith(await Promise.all(TEST_IDS.map((id) =>
      import("../../" + TEST_PLUGINS[id]).then((m) => m.default))))
  : Core.REGISTRY;
const PLUGIN_IDS = [...STD_IDS, ...TEST_IDS];          // the set behind RULES_HEX
const RULES_HEX = rulesHexOf(Core, PLUGIN_IDS, PLUGIN_REG, DEFAULTS);
const $ = (id) => document.getElementById(id);

const shell = createShell({ fnv1a: Core.fnv1a, search: location.search });

// containers-login Task 10 (D1): who this tab is — its entry in the id
// book, else a new guest from POST /ident (an old relay: today's in-memory
// CID). The id is known before any socket opens; every socket then says
// {t:"ident"} first (ID_HOOKS). A blocked storage reads as empty.
const storeOf = (name) => { try { return window[name]; } catch (e){ return null; } };
const book = new IdBook({ local: storeOf("localStorage"), session: storeOf("sessionStorage"), makeTab: makeCid });
const ids = new IdClient({ fetch: fetch.bind(globalThis), url: "/ident", book });
ids.on("id", (id) => { shell.useId(id); if (state.lobby) state.lobby.retitle(); });
// players-admin T5: the relay keeps the nick; its ident / auth answer brings it
// (nick-sync.js: an empty one never wipes the local nick; that one goes once on the open lobby line)
const takeNick = createNickSync({ local: () => shell.myNick(), line: () => state.presence,
  take: (v) => { shell.setNick(v); if (state.lobby) state.lobby.showNick(v); } });
ids.on("nick", takeNick);
shell.useId((await ids.ensure()).id);
const ID_HOOKS = ids.relayHooks();

// containers-login Task 11: the login provider. GET /auth-config is the public Firebase
// web config; 404 (or anything else) = no login here: the none adapter, no login button.
async function pickAuth(){
  try {
    const r = await fetch("/auth-config", { cache: "no-store" });
    if (r.ok) return createFirebaseAuth(await r.json(), { win: window });
  } catch (e){}
  return createNoneAuth();
}
const auth = await pickAuth();

// A ?room= link's socket is already connecting: index.html opened it
// (window.__PAC_WARM = {url, ws, open}) before the module graph ran, so the
// seat lands as early as the old page's. The first room open adopts it
// (relay-net opts.warm); a page with no room (or ?dev=visit) closes it.
const ROOM_URL = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/room";
// the page's session variables (SOLID split Task 15)
const state = new PageState({ warm: window.__PAC_WARM || null });
window.__PAC_WARM = null;
// (?dev=visit wins over ?room=: no room is opened, so the socket closes too)
if (state.warm && (!shell.params.room || shell.params.dev === "visit")){
  try { state.warm.ws.close(); } catch (e){}
  state.warm = null;
}

// Maps are data (maps-are-data): the page waits for its map file (the
// ?maze= one, else the default of src/config/maps.json) before any world
// is built. The plugins' view modules load in the background: the
// renderer looks a view up per frame and skips one not loaded yet.
await shell.loadMap(fetch.bind(globalThis));

const views = {};
for (const p of Core.STD_PLUGINS)
  if (p.view) import(p.view).then((m) => { views[p.id] = m; },
                                  (e) => { console.error("view " + p.id + ": " + e); });
const seatTints = createSeatTints();   // the other players' map colours
// the delivery guide (owner 2026-12-06): the door to leave by, while I carry a package
// desktop mode Task 7: the desktop canvas is CSS px x DPR, so the fit's px numbers are too (desk-scale.js)
// ?render=city (docs/city-3d-plan.md): the 3D city instead of the 2D canvas; it loads only when asked
// owner 2026-12-14: the look is picked in Settings (kept in the browser); the address still wins
// (?render=city&look=<name>, ?render=classic); none: the day city (src/app/look/choice.js)
const lookPick = createLookPick({ storage: storeOf("localStorage"), key: LOOK_CHOICE.storageKey, href: () => location.href,
                                  go: (url) => location.replace(url), drop: [CITY_3D.query.key, CITY_LOOKS.key] });
const pageAsks = new URLSearchParams(location.search);
const chosen = chooseLook((k) => pageAsks.get(k), lookPick.saved(), { query: CITY_3D.query, looks: CITY_LOOKS, choice: LOOK_CHOICE });
const cityWanted = chosen !== LOOK_CHOICE.classic;
// the city's look (src/config/city-looks.js); a phone gets the lighter city (CITY_3D.phone: its graphics memory is small)
const look = cityLook(CITY_3D, CITY_LOOKS, chosen, { phone: !isDesktopBrowser(navigator) });
// owner 2026-12-18: the city's quality level (src/config/quality.js): kept per browser, ?quality= forces one;
// the monitor steps it while the game draws (wireQuality below), qualityNow() is the level's settings
const qualityStore = createQualityStore({ storage: storeOf("localStorage"), key: QUALITY.storageKey, levels: QUALITY.levels,
                                          asked: pageAsks.get(QUALITY.query) });
let quality = null;
const qualityNow = () => (quality ? quality.settings() : settingsOf(QUALITY.levels, qualityStore.level));
// the canvas's sharpness: the screen's, no more than the city's maxDpr and the quality level's cap
const dprOf = () => Math.min(window.devicePixelRatio || 1, cityWanted ? Math.min(look.config.gpu.maxDpr, qualityNow().dprCap) : Infinity);
const renderOpts = { assets: loadAssets(), views, t, desktop: scaledDesk(DESKTOP, dprOf), followZoom: MOBILE.followZoom, sprites: DRAW, reload: () => location.reload(),
                     seatTint: seatTints.of, seatTag: seatTints.tag, ownerTint: seatTints.owner, portal: TERRAIN.PORTAL,
                     goal: () => mission.goal()?.side ?? null, poster: document.querySelector("#mazeWait .poster-art"),
                     glint: createPosterGlint({ imgs: [...document.querySelectorAll("#mazeWait .poster-glint")], run: POSTER_GLINT, now: () => performance.now(),
                                               calm: matchMedia("(prefers-reduced-motion: reduce)").matches }) };
// owner 2026-12-13: the map's photo lens (dim / blur the edges), the 3D map's desktop view only, on / off
// in Settings; its clear middle follows the boat (the city renderer's onFocus)
const lens = createLensStore({ storage: storeOf("localStorage"), key: LENS.storageKey, effects: effectsForLook(LENS.effects, LENS.onByLook, cityWanted ? look.name : null) });
const lensLayers = mountLensLayers({ root: document.documentElement, body: document.body, cfg: LENS, store: lens,
                                    allow: (name) => name !== "blur" || qualityNow().lensBlur });
const drawer = cityWanted
  ? (await import("../adapters/render-three-city/render.js")).createThreeCity({ ...renderOpts, onFocus: lensLayers.focus,
      config: { ...look.config, gpu: gpuOf(look.config.gpu, qualityNow()) }, quality: qualityNow() })
  : createCanvas2D(renderOpts);
// the city's frames feed the quality monitor; a step goes to the renderer (shadows), the canvas (sharpness), the lens (blur)
quality = cityWanted ? wireQuality({ render: drawer, levels: QUALITY.levels, store: qualityStore, now: () => performance.now(),
  monitor: qualityStore.forced ? null : createQualityMonitor({ cfg: QUALITY.monitor, levels: QUALITY.levels.length, level: qualityStore.level }),
  apply: (s, level) => { drawer.quality?.(s); surface.refit(); lensLayers.paint(); clientLog.say("quality " + level); } }) : null;
const render = quality ? quality.render : drawer;
render.mount($("cv"), $("miniCv"));   // the minimap over every HUD text
if (cityWanted) { document.body.dataset.render = "city"; document.body.dataset.look = look.name; }   // index.html: the city's window as wide as the buttons
const hud = createHud($("stage"), { sprites: DRAW, art: loadAssets().get("art"), parcel: loadAssets().get("parcel"), log: (k, a) => eventLog.say(k, a) });

// the COMMAND panel's small plan: the renderer's colours (ghosts by ci, heroes by
// the maze's own rule, draw.js heroCol) and the commands.plan.* sizes (% values)
const PAL = loadAssets().get("palette");
const nth = (list, i) => list[((i % list.length) + list.length) % list.length];
// the attack book is built before the panel: the panel reads hasAlert() while it is built
const attackBook = new AttackBook();
const hasAlert = () => attackBook.last() !== "";   // the book has a maze to jump to
// the sound (owner 2026-12-08): synthesized cues + a quiet blues bed; it only listens (the view each
// frame, the log's lines, the panel's orders) and never touches the world
// the player's settings (key bindings, volumes; kept in localStorage): the keys and the
// sound read them through the settings port; the Settings button opens the panel
const settings = createSettingsStore({ storage: storeOf("localStorage"),
  defaults: { keys: DEFAULT_BINDINGS, volumes: VOLUME_DEFAULTS, slots: KEY_SLOTS } });
// the sound button is the panel's Master mute (owner 2026-12-09): one switch, two places
const sound = createAudioWiring({ button: $("soundBtn"), win: window, doc: document,
  mute: masterMute(settings, storeOf("localStorage")), numbers: AUDIO, text: t, createAudio });
bindVolumes(settings, sound.setVolume, VOLUME_CURVE);
const settingsPanel = createSettingsPanel({ doc: document, button: $("settingsBtn"), t, store: settings,
  actions: KEY_ACTIONS, groups: SOUND_GROUPS, label: keyLabel,
  tpl: { panel: "settingsTpl", volume: "settingsVolTpl", key: "settingsKeyTpl" },
  extras: [(dlg) => createLookRows({ host: dlg.querySelector('[data-rows="look"]'), tpl: $("settingsLookTpl"), t,
                                     names: LOOK_CHOICE.order, current: chosen, pick: lookPick.pick }),
           (dlg) => createLensRows({ host: dlg.querySelector('[data-rows="lens"]'), tpl: $("settingsLensTpl"), t, store: lens })] });
// owner 2026-12-09: what the page waits on spins until the answer (wait.maxMs at most)
const newWaitBook = () => new WaitBook({ now: () => performance.now(), maxMs: DEFAULTS.WAIT_MAX,
  after: (ms, f) => { setTimeout(f, ms); } });
const panel = sound.tapPanel(createCommandPanel({
  root: $("cmd"),
  col: {
    ghost: (ci) => nth(PAL.ghost, ci || 0),
    hero: (i, v) => heroCol({ pal: PAL }, v, i),
    ours: PAL.ours, foreign: PAL.foreign, wall: loadAssets().get("wall").body,
    ink: loadAssets().get("bg").fill, radar: PAL.radar, bait: PAL.bait, wait: PAL.ours,
    neutral: loadAssets().get("tower").neutral || loadAssets().get("hero").dead,
  },
  sz: { fadeAlpha: DEFAULTS.PLAN_FADE, heroR: DEFAULTS.PLAN_HERO_R, meR: DEFAULTS.PLAN_ME_R,
        ghostSize: DEFAULTS.PLAN_GHOST, ringGap: DEFAULTS.PLAN_RING_GAP, iconSize: DEFAULTS.PLAN_ICON,
        routeR: DEFAULTS.PLAN_ROUTE_R, routeFont: DEFAULTS.PLAN_ROUTE_FONT,
        routeCover: DEFAULTS.PLAN_ROUTE_COVER, tower: DEFAULTS.PLAN_TOWER,
        pathAlpha: DEFAULTS.PLAN_PATH_ALPHA, pathDash: DEFAULTS.PLAN_PATH_DASH,
        baitRadar: DEFAULTS.BAIT_RADAR, waitSpin: DEFAULTS.WAIT_SPIN,
        waitRing: DEFAULTS.PLAN_WAIT_RING, waitMin: DEFAULTS.PLAN_WAIT_MIN },
  waitBook: newWaitBook(),   // owner 2026-12-09: a tap spins on its cell until it shows
  // the panel is always open on a maze I own (command.target opens it)
  onClose: (byUser) => command.target.closed(byUser),
  // Task 6: the ALERT button on top of the panel
  onJump: () => command.target.jumpAlert(command.book), hasAlert,
  pack: () => bait.pack(), onBait: (i) => bait.send(i),
}));
// the panel's View and orders: my own loop or a maze picked on the world map
// the network log's page side: the frame meter, ?netlog=1, __netlog.download()
const netlogPage = new NetlogPage({ win: window, search: location.search,
                                    current: () => (state.cur && state.cur.net) || null }).expose();
// UDP plan: the frames by a WebRTC DataChannel when the relay has one
// (it answers rtc-off when not); ?udp=0 keeps them on the socket
const RTC_CLASS = pageAsks.get("udp") === "0" ? null : (globalThis.RTCPeerConnection || null);
const RELAY = { url: ROOM_URL, rulesHex: RULES_HEX, plugins: PLUGIN_IDS, ...ID_HOOKS,
                telemetry: netlogPage.options(), udp: RTC_CLASS };
const command = new CommandWiring({ panel, state, shell, fetch: fetch.bind(globalThis), relay: RELAY,
  createRelayNet, core: Core, createLoop, worldMaker, registry: PLUGIN_REG, replay: replayBundle,
  onView: () => { worldMap.redraw(); showCommanding(); }, book: attackBook });
const showCommanding = () => panel.title(commandingNo(command.target.viewing(), myMap));
const tempoHud = createTempoLog((k, a) => eventLog.say(k, a), () => hereNormal(myMap));
const eventLog = sound.tapLog(createEventLogWiring($("eventLog"), { numbers: DEFAULTS,
  onLines: sound.logLines }));   // signals, my death, flags, a delivery; a new line plays the log riff
createLogToggle($("eventLogBtn"), { label: t("log.toggle"), onChange: (on) => eventLog.setOpen(on) });   // the corner icon: show / hide the log
// the HUD the loop sees: the text HUD, the panel and my pack, one View per frame
const huds = {
  update(v, info){ loading.on("shown"); hud.update(v, info); bait.view(v); command.target.mainUpdate(v, info); tempoHud.update(v); wallet.refresh(); eventLog.view(v, info); sound.view(v, info); },
  dispose(){},
};
const makeWorld = worldMaker({ core: Core, shell, registry: PLUGIN_REG });

// the opener's and EXIT's calls the other parts make (bound late: built last)
// T14 fix round 1: a room's net carries the shop; the shop-only lobby socket closes
const CLANS_PAGE = "clans.html"; // the clans page (src/clans/page), live with this game's ticket
// Market T8 fix round 1: any way into a maze (the alert bar, the map, an exit) closes the market page
// owner 2026-12-12: every way in (PLAY, the map, a ?room= link, a portal) waits until the 3D models are in
const modelsGate = new ModelsGate({ ready: !render.watchModels });
// owner 2026-12-12: the one owner of what shows while the page loads (the start screen, the
// poster while a maze opens); the rest only reports to it (loading.on) or listens (loading.watch)
const loading = new LoadingScreen({ start: createPreloader($("preload"), t), maze: createMazeWait($("mazeWait"), t),
  now: () => performance.now(), after: (ms, f) => { setTimeout(f, ms); }, maxMs: DEFAULTS.WAIT_MAX,
  frames: DEFAULTS.WAIT_MAZE_FRAMES });
// the poster is on the screen before the maze's building keeps the page busy
const posterOut = () => painted({ frame: requestAnimationFrame, after: (ms, f) => { setTimeout(f, ms); }, maxMs: DEFAULTS.WAIT_PAINT });
loading.watch((s) => { if (s.modelsIn) modelsGate.open(); });
// owner 2026-12-12: the phone's own story on the relay's console (dev only: PAC_CLIENT_LOG)
const clientLog = new ClientLog({ id: shell.cid, now: () => performance.now(),
  post: (u, b) => (navigator.sendBeacon ? navigator.sendBeacon(u, b) : fetch(u, { method: "POST", body: b })) });
clientLog.watch(window, $("cv"));
// a snap that did not fit tells why (its banner alone left no trace: owner 2026-12-20)
const snapStory = () => { const i = state.cur?.loop.restored?.(); return i && !i.ok ? "; snap did not fit: " + i.why : ""; };
const play = (pick) => { market.leave(); signals.releaseEcon(); heroBack.note(pick); loading.on("pick");
  const t0 = performance.now(), what = pick.kind + " " + (pick.code || "");
  clientLog.say("pick " + what + (modelsGate.ready ? "" : " (held: models loading)"));
  return modelsGate.pass(() => posterOut().then(() => { loading.on("opening"); return opener.play(pick); }))
    .then((r) => { clientLog.say("pick " + what + " open in " + Math.round(performance.now() - t0) + " ms" + snapStory()); return r; })
    .catch((e) => { clientLog.say("pick " + what + " failed: " + (e && e.message)); loading.on("stopped"); throw e; }); };
// owner 2026-12-06: while I watch, BACK TO MY HERO plays the pick my hero came in by
const heroBack = new HeroBack({ button: $("heroBack"), label: t("hud.heroBack"), play });
const exitRoom = () => roomExit.exitRoom();
// the alert bar (every screen, over the lobby too): MAP opens the world map
// (never closes it; the lobby closes first), ALERT jumps to the maze attacked last (the F key too),
// WATCH watches as the commander
const alertBar = createAlertBar(document, {
  onMap(){ lobby.close(); worldMap.controller.open(); },
  onJump(){ lobby.close(); command.target.jumpAlert(command.book); },
  onWatch(code){ lobby.close(); play({ kind: "watch", code, mode: "conquest" }); },
  hasAlert,
  onBeep: () => sound.event("siegeAlert"),   // through the sound port: Mute and the sliders hold it
});
command.book.onChange(() => { alertBar.refresh(); panel.refresh(); });
// Market T7/T8: marketIn goes out on the lobby line; every {t:"market"} from
// the relay goes through marketReplies: a pending marketIn ask takes its
// answer, anything else (the reload answer, a swap's answer) goes to the
// market page. The portal's onMarket opens the page; its exits and home are
// the portal's own steps (portalWiring.app); Esc does not close it
const marketReplies = new MarketReplies({ ms: DEFAULTS.MARKET_WAIT_MS, after: (ms, f) => { setTimeout(f, ms); },
  page: (m) => market.onMsg(m) });
const askMarket = (m) => marketReplies.ask(m, () => lobbyLine().marketIn(m.code, m.from, m.side));
const portalWiring = new PortalWiring({ state, roots: { panel: $("portal"), notes: $("transitNotes") },
  world: WORLD, lobby: { close: () => lobby.close() }, leave: () => opener.leave(), play,
  askMarket, onMarket: (m) => market.open(m), marketMs: DEFAULTS.MARKET_WAIT_MS });
const portal = portalWiring.controller;
const market = new MarketWiring({ doc: document, net: () => lobbyLine(), app: portalWiring.app, world: WORLD,
  say: (k, a) => portal.notice(k, a), wait: newWaitBook() });
// owner 2026-12-08: without my hero here (I watch as the commander) a pick
// of another maze of mine moves the screen there; else only the panel
const watching = () => { const st = state.cur && state.cur.net ? state.cur.net.status() : null; return !!(st && st.watch); };
const mapPick = (code) => {
  const pick = mapPickWatch({ watching: watching(), curCode: state.curCode,
    commandable: (c) => command.target.canCommand(c) }, code);
  if (pick) play(pick); else command.target.pick(code);
};
const worldMap = new WorldMapWiring({ state, roots: { root: $("worldMap") },
  cellPx: DEFAULTS.WORLDMAP_CELL_PX, palette: loadAssets().get("worldmap"),
  // owner 2026-12-14: the destination pulses whenever a package is carried
  goal: () => mission.model.dest,
  marks: () => command.marks(), onPick: mapPick, book: command.book, startOpen: true });
// economy Task 14: the shop window and the owner's fee field. They send on
// the room's net in a maze, else on the lobby socket (opened for the shop);
// a SHOP button in the HUD (not the world map: it opens
// right above the HUD's, the row would show twice); a fee field in the HUD and the map
const lobbyLine = () => { signals.ensurePresence(true); return state.presence; };
const econNet = () => (state.cur && state.cur.net) || lobbyLine();
const shop = new ShopWiring({ doc: document, net: econNet, wait: newWaitBook() });
const fee = new FeeWiring({ state, doc: document, net: econNet, nums: DEFAULTS, wait: newWaitBook() });
// maze tempo Task 8: the owner's tempo slider, beside every fee field
const tempo = new TempoWiring({ state, doc: document, net: econNet, nums: DEFAULTS,
  after: (ms, f) => { setTimeout(f, ms); }, wait: newWaitBook() });
const bait = new BaitWiring({ net: econNet, code: () => command.target.viewing(), say: (k) => panel.say(k),
  inRoom: () => !!state.cur, kit: () => shop.model.state.kit.pack });
const slotIn = (root, name) => root.querySelector('[data-slot="' + name + '"]');
// owner 2026-12-19: my points, on top of the maze and of the world map
const wallet = new WalletWiring({ places: { hud: $("walletHud"), map: slotIn($("worldMap"), "wallet") }, 
  gained: () => bankedOf(portal.gained(), shell.mapName()), t });
fee.mount("map", slotIn($("worldMap"), "fee")); tempo.mount("map", slotIn($("worldMap"), "tempo"));
shop.mount($("hudShop")); fee.mount("hud", $("hudFee")); tempo.mount("hud", $("hudTempo"));
// economy Task 15: the delivery window; the relay's {t:"mission"} reaches
// only the taker (the signal router below, any socket)
let myMap = null;  // the last {t:"map"}: my square now (here) and the squares that exist (the delivery's way)
// a {t:"map"} from a room's net or the lobby line (owner 2026-12-14: a carrier's reload)
function onMyMap(m){ myMap = m || null; seatTints.onMap(m); command.book.fromMap(m); worldMap.onMap(m); fee.refresh(); showCommanding(); }
const timers = { after: (ms, f) => { const h = setTimeout(f, ms); return () => clearTimeout(h); },
                 every: (ms, f) => { const h = setInterval(f, ms); return () => clearInterval(h); } };
// owner 2026-12-06: a conquest win is a fading line, not a stop (conquest.wonNotice)
const toast = new Toast({ doc: document, host: $("toasts"), ms: DEFAULTS.WON_NOTICE_MS, timers });
// players-admin T8: the relay said this id or connection is banned
// (once per page; a POST /ident 403 came before this listener: shown now)
const showBanned = () => toast.show("net.banned");
ids.on("banned", showBanned);
if (ids.banned) showBanned();
const mission = new MissionWiring({ doc: document, host: $("missionWin"), storage: window.localStorage, now: () => Date.now(),
  here: () => (myMap && myMap.here) || null, map: () => myMap, canLeave: () => !!state.owned,
  timers, noticeMs: loadAssets().get("notice").missionMs,
  onPaid: (reward) => { toast.show("mission.doneToast", { reward }); eventLog.say("log.delivered", { reward }); } });
// containers-login Task 11: the account panel in the lobby (login, logout,
// the record, "playing in another tab"). An evicted tab (C1) and a logout
// (C3) leave the room for the lobby; the lobby socket starts anew as the
// tab's id now (after a logout the account's mazes are not this guest's).
const resetPresence = () => {
  if (state.presence){ try { state.presence.close(); } catch (e){} state.presence = null; }
};
const adminLink = createAdminLink({ el: $("adminLink"), t });   // owner 2026-12-21: the owner's admin icon
const account = createAccount({ auth, book, ids, url: ROOM_URL, doc: document, page: {
  useId: (id) => { shell.useId(id); lobby.retitle(); },
  nick: takeNick,
  admin: (on) => adminLink.show(on),
  toLobby(){ if (state.cur) exitRoom(); else lobby.open(); },
  fresh(){
    resetPresence();
    for (const c of [...state.mine]) state.dropMine(c);
    state.homeCode = ""; state.owned = false;
    lobby.setOwned(false);
  },
  playHere(){ resetPresence(); signals.ensurePresence(); },
} });
// the lobby panel's own parts, on every open: the account and the view toggle.
// Owner 2027-01-02: no shop, fee, tempo or CLOSE before PLAY; they are under the maze
const lobbyParts = { mount(host){
  account.mount(host);
  viewMode.paint();   // the panel's view toggle (a fresh clone)
} };
const lobby = state.lobby = createLobby({ root: $("menu"), shell, fetch: fetch.bind(globalThis), onPick: play, line: lobbyLine,
  account: lobbyParts,
  stats: createStatsFeed({ fetch: fetch.bind(globalThis), now: () => performance.now(), cfg: LOBBY_STATS }),
  // the list says the alerted maze has no attackers left: the alert is over
  onRooms(l){
    const c = alertBar.code(), r = c && l.find((x) => x.code === c);
    if (r && r.kind === "owned" && !(r.attackers > 0)) alertBar.hide();
  } });
// the 3D city's models: the start screen says which is coming, PLAY waits until all are in;
// the 2D canvas has none, so its start screen goes at once
loading.watch((s) => lobby.setLoading(s.models));
if (render.watchModels) render.watchModels((p) => loading.on("models", p));
else loading.on("models", { done: 0, all: 0, items: [] });
// the relay's word on my mazes (any socket) and the hooks a loop calls
const signals = new SignalRouter({ state, alertBar, portal, lobby, book: command.book,
  onLost: (c) => command.target.gone(c), log: eventLog, onMap: (m) => onMyMap(m),
  econ: { shop: (m) => shop.onMsg(m), fee: (m) => fee.onMsg(m), mission: (m) => { mission.onMsg(m); worldMap.redraw(); },
          tempo: (m) => tempo.onMsg(m), bait: (m) => bait.onMsg(m), market: (m) => marketReplies.onMsg(m),
          courier: (m) => market.onCourier(m), wallet: (m) => wallet.onMsg(m), changed: () => { fee.refresh(); tempo.refresh(); } },
  // Market T8: a new lobby line asks where I am, so a reload at the market reopens its page
  openPresence: marketAsking((onMsg, opt) => openPresence({ url: ROOM_URL, id: shell.cid, onMsg, ...ID_HOOKS, ...opt })) });
// (the main maze draws its orders only while the panel shows it, not a side maze)
const hooks = new SessionHooks({ state, portal, lobby, panel: { isOpen: () => command.target.mainOpen() },
  doc: document, play, exitRoom, exitPick,
  home: shell.conquestCode, say: (key) => portal.notice(key),
  won: () => toast.show("conquest.toast"), logCover: () => eventLog.cover() });
// what a session's loop is made of (LoopMaker: the opener's and the visit's)
const loopParts = { core: Core, render, huds, makeWorld, replay: replayBundle,
  inputs: () => [...viewMode.inputs(), command.target.mainInput, hud], createLoop, hooksFor: (net) => hooks.for(net) };
const opener = new SessionOpener({
  ...loopParts, state, shell, lobby: loading.guard(lobby), alertBar, fetch: fetch.bind(globalThis),
  stayEnd: () => portal.stayEnd(),
  say: (key) => portal.notice(key),
  stale: new StalePage({ storage: storeOf("sessionStorage"),
    reload: (key) => { clientLog.say("stale page (" + key + "): reload"); location.reload(); } }),
  relay: RELAY, createRelayNet,
  onSignal: (m) => signals.onSignal(m), onTransit: (m) => portal.onTransit(m),
  onMap: (m) => onMyMap(m),
});
const roomExit = new RoomExit({ leave: () => opener.leave(), openLobby: () => lobby.open(),
                                location, history });
const devVisit = new DevVisitSession({ state, loops: new LoopMaker(loopParts), createBot,
                                       createVisitPolicy });
// a hidden tab is a pause, not a drop: the net keeps its peers on hold
// (keepalive) and the loop stops advancing (hooks.hidden)
document.addEventListener("visibilitychange", () => {
  if (state.cur && state.cur.net) state.cur.net.setHidden(document.hidden);
});
// desktop mode Task 7: the view switch. Mobile: today's keys + touch, the
// turning camera, the 460x640 canvas; desktop (a computer's browser only): the compass keys
// with the M / C / L / Esc hotkeys, north up, the canvas at its box x DPR and the
// event log in the side column. "Leave the game?" (Esc with nothing open, EXIT in
// desktop) leaves as EXIT does in mobile.
const exitConfirm = createExitConfirm({ doc: document, tpl: "exitConfirmTpl", t, onYes: () => exitRoom() });
const clansModal = createClansModal({ doc: document, tpl: "clansModalTpl", t, src: CLANS_PAGE });
const onEscape = escChain(escClosers({ exit: exitConfirm, shop, portal, mission }),
  () => exitConfirm.ask());
// keys sleep under the lobby, the exit dialog and the Settings panel (its own Esc / Enter / Space work there)
const keysOn = () => !(state.lobby && state.lobby.isOpen()) && !exitConfirm.isOpen() && !settingsPanel.isOpen()
  && !clansModal.isOpen() && !shop.isOpen()   // owner 2026-12-13: the shop is a modal now
  && !market.isOpen();   // Market T8: no maze keys on the market page
const onAlertJump = () => command.target.jumpAlert(command.book);
const INPUT_SETS = {
  mobile: () => [createKeys(window, { enabled: keysOn, onAlertJump, bindings: settings.bindings }),
                 createTouch({ left: $("bl"), use: $("bu"), right: $("br"), surface: $("cv") })],
  desktop: () => [createDesktopKeys(window, { enabled: keysOn, watching, onAlertJump, bindings: settings.bindings,
                                              ...hotkeyCalls($, onEscape) })],
};
const resizeWatch = (el, f) => {
  const ro = new ResizeObserver((es) => f(es[es.length - 1].contentRect));
  ro.observe(el);
  return () => ro.disconnect();
};
const surface = createSurface({ canvas: $("cv"), box: $("cv").parentElement, observe: resizeWatch, dpr: dprOf, fillMobile: cityWanted });
const viewToggle = createViewToggle(document, { t, onToggle: () => viewMode.toggle(),
  hints: [["eventLogBtn", "hint.log"], ["exit", "hint.exit"],
          ["siegeAlert", "hint.jump", '[data-x="jump"]']] });   // the alert bar is in the page (createAlertBar)
const viewMode = createViewMode({
  model: new ViewModel({ desktopBrowser: isDesktopBrowser(navigator), store: storeOf("localStorage") }),
  body: document.body, sets: INPUT_SETS, render, view: viewToggle,
  parts: [surface],
});
// owner 2026-12-13: the clans page in a window over the game (it was its own tab), the game runs on under it
$("clans").textContent = t("hud.clans");
$("clans").addEventListener("click", () => clansModal.open());
$("exit").addEventListener("click", byView(() => viewMode.view(), { mobile: () => exitRoom(), desktop: () => exitConfirm.ask() }));
// a tab close / reload / navigation: my owned maze sends its last snapshot
// on the still-open socket ("one send on close"; best effort)
bindPageClose(window, () => state.cur, (c) => { state.lastSnap = c.loop.snaps().last; });

// the hooks the browser checks and the test harness read (app-hooks.js)
window.__PAC_APP = appHooks({ state, opener, play, exitRoom, lobby, alertBar, render, canvas: () => $("cv") });

// Market final fix I1: the lobby opens its lobby line too (econ-only), so a
// reload at the market asks where I am and the market page comes back
startPage(shell.params, {
  visit: () => devVisit.devVisit(),
  room: () => play({ kind: "join", code: shell.params.room,
                     ...(shell.params.seat >= 0 ? { resumeSeat: shell.params.seat } : {}) }),
  lobby, line: lobbyLine,
});
