// src/ports/input.js — the Input port (B0 T14). JSDoc typedefs only: no
// code. An input adapter turns a device (keys, touch buttons, a bot) into
// intents; the app loop (src/app/loop.js) decides what each intent does in
// solo and on the net. Adapters today: src/adapters/input-keys/keys.js,
// input-touch/touch.js, input-bot/bot.js.

/**
 * An intent:
 *   {k:"turn", s:-1|1}  turn left / right (the two buttons; two taps of the
 *                       same side within 350 sim ms = turn back, code 3)
 *   {k:"dir", d:0..3}   want this direction (N E S W); solo only: an
 *                       optional seat (another hero, the dev visit's bot)
 *   {k:"cmd", c}        a command for w.applyCmd (the owner's panel, T16)
 *   {k:"start"}         start / next attempt / the menu when the round is
 *                       over (Space, Enter, R, a tap on the maze)
 * @typedef {{k:"turn", s:number}|{k:"dir", d:number}|{k:"cmd", c:*}|{k:"start"}} Intent
 */

/**
 * @typedef {Object} Input
 * @property {function(function(Intent): void): void} onIntent  set the one
 *           handler (a later call replaces it: one loop owns the input)
 * @property {function(): void} dispose  drop the device listeners
 * @property {function(Object, number): void} [poll]  called by the loop
 *           right before each tick it steps, with (world, seat); a
 *           ticked source (the bot) emits that tick's intents from here
 */

/**
 * @callback CreateInput
 * @param {*} target  what the adapter listens on (document, buttons, …)
 * @param {Object} [opts]
 * @returns {Input}
 */

export {};
