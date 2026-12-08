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
 * @property {function(string): boolean} riff play a short distortion-guitar
 *           riff of a kind ("danger" | "log"), the music ducked under it;
 *           silent while off, before unlock or while another riff plays
 *           (answers false then); the cooldown of a kind is the caller's
 * @property {function(boolean): void} setEnabled  sound and music on / off
 *           (the music fades in / out)
 * @property {function(): boolean} enabled
 * @property {function(string, number): void} setVolume  a sound group's gain
 *           (src/config/audio.js SOUND_GROUPS; 0 silent .. 1 as mixed); kept
 *           from before unlock, glides when set later
 * @property {function(): void} dispose
 */

/**
 * @callback CreateAudio
 * @param {Object} o  {numbers: the AUDIO config block, win, doc}
 * @returns {Audio}
 */

export {};
