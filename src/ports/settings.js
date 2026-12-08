// src/ports/settings.js — the settings port: what the input and audio
// adapters read of the player's settings (src/app/settings/store.js). JSDoc
// typedefs only: no code. The game core never sees it.

/**
 * @typedef {Object.<string, string[]>} Bindings  an action (src/config/keys.js
 *          KEY_ACTIONS) -> its keys (e.key in lower case; "" = an empty slot)
 */

/**
 * @typedef {Object} Settings
 * @property {function(): Bindings} bindings  the current key bindings (a new
 *           frozen object after every change, so a reader may cache by identity)
 * @property {function(): Object.<string, {pct: number, muted: boolean}>} volumes
 *           a sound group (src/config/audio.js SOUND_GROUPS) -> its volume
 * @property {function(function): function} subscribe  call f(state) on every
 *           change; answers the unsubscribe
 */

export {};
