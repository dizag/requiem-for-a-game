// src/ports/audio.js — the audio port. JSDoc typedefs only: no code.
// The adapter today is src/adapters/audio-webaudio/audio.js (Web Audio,
// everything synthesized, no files). The game core never sees it: the app
// (src/app/audio/) maps what it observes to cue names.

/**
 * @typedef {Object} Audio
 * @property {function(): void} unlock    call from a user gesture: the browser
 *           lets sound start only after one; later calls do nothing
 * @property {function(string): void} cue play one short cue by name (a key of
 *           the adapter's cue table); silent while off or before unlock
 * @property {function(boolean): void} setEnabled  sound and music on / off
 *           (the music fades in / out)
 * @property {function(): boolean} enabled
 * @property {function(): void} dispose
 */

/**
 * @callback CreateAudio
 * @param {Object} o  {numbers: the AUDIO config block, win, doc}
 * @returns {Audio}
 */

export {};
