// src/ports/net.js — the Net port (B0 T12). JSDoc typedefs only: no code.
// The app talks to the network only through this shape; the one adapter
// today is src/adapters/net-relay/relay-net.js (createRelayNet), over the
// WebSocket relay net-server.js. A Net never touches the world: it delivers
// ticks (codes + commands + scene events) and the app steps its own world.

/**
 * @typedef {Object} NetHome
 * @property {number} seed    this id's home maze seed (uint32)
 * @property {boolean} owned  the relay says this id owns its home maze
 * @property {{tick:number, hash:number, data:Object}} [snap]
 *           the owned maze's stored snapshot, if one was sent
 */

/**
 * A relay socket the page opened before the app ran (index.html, a ?room=
 * link). The adapter's factory takes it as opts.warm and the first open()
 * adopts it when url matches and ws.readyState <= 1; otherwise it is closed.
 * `open` is set by the page's own onopen: true = the open event already
 * passed, so the adapter starts its handshake at once; false = it starts on
 * the event. Either way exactly once (a socket wrapper may deliver its open
 * event late, while readyState already reads 1).
 * @typedef {Object} NetWarm
 * @property {string} url
 * @property {WebSocket} ws
 * @property {boolean} open
 */

/**
 * @typedef {Object} NetOpenOpts
 * @property {boolean} [create]   create the room (else join)
 * @property {string} [mode]      "conquest" = private conquest maze (create
 *                                sends home first); default "classic"
 * @property {string} [map]       the map declaration; the room's must match
 * @property {number} [coolTicks] conquest cool-down (create only)
 * @property {string} [nick]      display name (English UI; no auth)
 * @property {boolean} [watch]    join as a watcher (no seat)
 * @property {number} [resumeSeat] a BACK link: {t:"resume"} for this seat
 *                                instead of the join (no start)
 */

/**
 * The relay's catch-up bundle ({t:"C"} without `refused`), cut at C.
 * `cmds` holds only the commands BELOW C, as [tick, seat, c] — or
 * [tick, seat, c, carrier] for a commander's command a seat carried (net
 * §6.2; the 4th element is the carrier's seat, ignored by the replay); the app
 * replays [T0, C) itself (catchup.js replayBundle(world, bundle)) before
 * the first pump. Commands at ticks >= C come through onTick, never twice.
 * @typedef {Object} NetBundle
 * @property {number} seed
 * @property {number} N
 * @property {number} T0
 * @property {number} C
 * @property {string} [mapId]
 * @property {string} [mode]
 * @property {number} [coolTicks]
 * @property {*} snap
 * @property {Array<Array<number>>} tail
 * @property {Array} out
 * @property {Array} [tl]
 * @property {Array} [hs]
 * @property {Array<Array>} cmds  [tick, seat, c] or [tick, seat, c, carrier]
 * @property {number} [seat]
 * @property {number} [resumeAt]
 * @property {number} [backPending]
 */

/**
 * @typedef {Object} NetOpened
 * @property {number} seat        my seat, -1 for a watcher
 * @property {number} N
 * @property {number} seed
 * @property {string} [mode]      the room's rules (the relay's welcome is
 * @property {number} [coolTicks] the authority, not the requested ones)
 * @property {NetBundle} [bundle] present when entering mid-stream (taker,
 *                                resume, watcher): replay it first
 * @property {Object} [base]      conquest create by the owner: the owned
 *                                snapshot's data (home.snap.data)
 * @property {{tick:number, hash:number, data:Object}} [snap]  the same
 *                                create: the whole snap; the app restores
 *                                data, checks hash, then rebases (B0 T16)
 */

/**
 * Called once per delivered tick, in tick order. The app applies, in this
 * order: `stage` (seat events [seat, "in"|"out"|"away"|"back"], each
 * applySys(seat, {k}); net protocol §6.1. On the wire the relay still
 * says 1/0: V/BACK and the bundle's tl [seat, tick, 1|0]; the adapter maps
 * 1 -> "in", 0 -> "out" until Task 10), `cmds` (applyCmd(seat, c),
 * already in seat order then arrival order), then stepTick(codes).
 * `codes` has all N seats, vacant/unplaced seats included (their code is
 * the relay's rule, normally 0; the core drops input for unplaced pids).
 * When `needHash` is true the callback returns the world's wireHash() after
 * the step: it is sent as H and compared with the peers' (a difference
 * kills the net with "DESYNC").
 * @callback NetTickCb
 * @param {number} tick
 * @param {number[]} codes
 * @param {Array<[number, *]>} cmds
 * @param {Array<[number, string]>} stage
 * @param {boolean} needHash
 * @returns {number|undefined}
 */

/**
 * @typedef {Object} NetStatus
 * @property {boolean} stalled   waiting for a peer's input (common pause)
 * @property {boolean} paused    the lock's pause flag
 * @property {boolean} held      the peer holds the pause (keepalive)
 * @property {number} lead       ticks committed ahead of execution
 *                               (sentThrough - execTick)
 * @property {number} dropN      messages dropped by setDrop(true)
 * @property {Array<Object>} wire the wire log {d, t, tk, src, n, hi?}
 * @property {boolean} dead
 * @property {string} msg        last status / death message (English)
 * @property {number} tick       the next tick to deliver
 * @property {number} exec       the lock's execTick (-1 without a lock)
 * @property {number} sent       the lock's sentThrough (-1 without a lock)
 * @property {number} acc        the pacing accumulator (ms)
 * @property {number} seat
 * @property {boolean} watch
 * @property {number} relTop     the relay's X frontier for my seat (mirror)
 * @property {boolean} backPending a taker before its BACK tick is known
 * @property {boolean} reviving  my hero waits for its BACK (backPending, or
 *                               my reviveAt ahead of exec): not a death
 * @property {boolean} topSure   relTop proven equal to the relay's (false
 *                               after a seat bundle until an I/F with
 *                               hi >= C+D-1 reached the relay)
 * @property {boolean|string} desync
 * @property {string} snapRefused
 * @property {number} steward     Task 9: the steward seat ({t:"steward"}), -1 none
 * @property {number} stewardLive Task 9: the live seats the relay counts
 * @property {boolean} owned
 * @property {number} xcDropped  my XC the relay reported dropped (net §6.2)
 * @property {number} carrying   commander requests I still have to carry
 */

/**
 * @typedef {Object} Net
 * @property {function(): Promise<NetHome>} home
 * @property {function(string, NetOpenOpts=): Promise<NetOpened>} open
 *           rejects with an Error whose message says why ("RULES MISMATCH",
 *           "ENTRY REFUSED: …", "DIFFERENT MAP: …", …)
 * @property {function(number): boolean} sendCode  my key for execTick+D
 * @property {function(*): (number|boolean)} sendCmd a seat: stamps the tick
 *           the next I covers and sends X before that I; returns the tick, or
 *           false when the relay would drop it (then it is never applied
 *           here). A watcher (the commander, net §6.2): sends {t:"XC", c} and
 *           returns true when it left (false: dead, no rules, too big); the
 *           carried command comes back through onTick at the carrier's tick
 * @property {function(number, *, *): (number|false)} sendCmdAs the carrier
 *           (net §6.2): stamps the commander's request ref for seat with the
 *           same window rules as sendCmd ({t:"X", tick, ref}) and delivers
 *           (seat, c) here at that tick; the tick, or false
 * @property {function(function({id:*, seat:number, c:*}): (number|false)): void} onCarry
 *           the relay chose this seat to carry the commander's command; the
 *           handler stamps it (sendCmdAs) and returns the tick; a false is
 *           retried every pump — the carrier never expires it (the relay
 *           judges XC_TTL); a socket loss or a seat bundle clears the queue
 * @property {function(NetTickCb): void} onTick
 * @property {function(function(NetBundle): void): void} onResume a resume
 *           during play: the app replays the bundle (no handler = dead)
 * @property {function(number, {k:string}, number): boolean} sendOutcome
 *           net §6.5: a result of my world at tick (w.out: {k:"conquered"} or
 *           {k:"owner", seat}) with my wireHash there, as {t:"O", tick, r, h};
 *           seated only. The relay acts when every live seat agrees; a
 *           mismatch closes the room ({t:"desync"} -> dead). Replaces the
 *           old sendConquered (named contract change)
 * @property {function(number, {k:string}, number): boolean} sendReport
 *           economy Task 5: an agreed report of my world at tick (w.reports:
 *           {k:"pkgPlaced"|"pkgTaken"|"pkgDropped"|"carried"|"atGoal"|"spent"|"capped"|"pack"|
 *           "baitTook"|"baitBack", seat?, ref?, …}) with my wireHash there, as {t:"K", tick, r, h};
 *           ghost command: baitTook / baitBack carry ref, their index in the
 *           tick's w.reports, so two of one tick keep apart at the relay;
 *           artifacts Task 9: {k:"pack", seat, pack, hp} is a hero's whole
 *           backpack (slots {type, count, left, hp}) and hp, sent on the
 *           tick it changed (absolute: the relay's agreed set is idempotent);
 *           spent is the rescue's only (bombs are in the pack), capped's
 *           item is an artifact type or "rescue"
 *           seated only. The steward does not snap for a report (only w.out)
 * @property {function({tick:number, h:number, data:Object}): boolean} sendSnap
 *           net §6.6 (Task 9): the steward's snapshot, the world after net
 *           tick `tick` with its wireHash h, as {t:"snap", tick, h, data};
 *           seated only, data <= SNAP_MAX of JSON. Replaces sendOwnedSnap
 * @property {function(): boolean} shop  economy Task 14: {t:"shop"}, the shop's state (answer to onSignal)
 * @property {function(string, number): boolean} buy  economy Task 14: {t:"buy", item, n}, a purchase
 * @property {function(string, number): boolean} fee  economy Task 14: {t:"fee", code, fee}, my maze's transit fee
 * @property {function(Array<string>): boolean} nearGates  {t:"near", sides}: the edge portals ("N" "E" "S" "W")
 *           my ship is close to; called every frame, sent only on a change and as a beat
 * @property {function(): Array<string>} litGates  this maze's edge portals somebody is close to on the
 *           other side (the relay's {t:"gateNear", sides}); a picture only
 * @property {function(number=): number} pump     deliver up to n ready ticks
 * @property {function(number): number} advance   real-time pacing (ms)
 * @property {function(): void} startNow
 * @property {function(): NetStatus} status
 * @property {function(boolean): void} setHidden  the tab hid (true) or came
 *           back (false): while hidden, a {t:"p",on:1} keepalive every 2 s
 *           holds the peers' common pause (up to 60 s) instead of a drop;
 *           back after more than deadMs = dead, else {t:"p",on:0}
 * @property {function(number=): Array<[number, number]>} hist  the last n
 *                                own tick hashes [tick, hash]
 * @property {function({dead?: number}=): boolean} leave  {t:"leave"} only
 *           (the socket stays); with opts.dead (ms since my hero died)
 *           {t:"leave", dead}: the relay's cool counts from the death
 * @property {function(): boolean} dropSocket  close the socket without a
 *                                leave (a drop; the reconnect follows)
 * @property {function(): number} socketState  the socket's readyState (3 = none)
 * @property {function({dead?: number}=): Promise<void>} close  sends
 *           {t:"leave"} first when the socket is open and the net is alive
 *           (the relay frees the seat at once instead of holding it for a
 *           resume); opts go to leave
 */

export {};
