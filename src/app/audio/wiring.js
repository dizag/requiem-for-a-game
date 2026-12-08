// src/app/audio/wiring.js — the sound built for the page: the audio adapter
// (Web Audio, synthesized), the event -> cue table, the change detector, the
// on / off button and the first-gesture unlock (the browser lets sound start
// only after a click, tap or key press).
//   o.button: #soundBtn; o.win / o.doc / o.store: the page's window,
//   document and localStorage; o.numbers: the AUDIO config block;
//   o.text(key): the page's t(); o.createAudio: the adapter (tests give a fake).
// Answers {view(v, info) per frame, event(name), tapLog(log), tapPanel(panel),
// on()}.
import { createSounds } from "./cue-map.js";
import { createViewEvents } from "./view-events.js";
import { createSoundToggle } from "./toggle.js";
import { tapLog, tapPanel } from "./taps.js";

const STORE_KEY = "pac.sound";
const GESTURES = Object.freeze(["pointerdown", "keydown", "touchend"]);
const LABEL = Object.freeze({ true: "sound.on", false: "sound.off" });

export function createAudioWiring({ button, win, doc, store, numbers, text, createAudio }){
  const audio = createAudio({ numbers, win, doc });
  const sounds = createSounds(audio);
  const events = createViewEvents(sounds.event);
  const toggle = createSoundToggle(button, store, { key: STORE_KEY, onChange: (on) => audio.setEnabled(on),
    label: (on) => text(LABEL[on]) });
  // the first gesture unlocks the audio, then the listeners go
  const unlock = () => {
    for (const g of GESTURES) win.removeEventListener(g, unlock, true);
    audio.unlock();
  };
  for (const g of GESTURES) win.addEventListener(g, unlock, true);
  return {
    view: (v, info) => events.view(v, info),
    event: sounds.event,
    tapLog: (log) => tapLog(log, sounds.event),
    tapPanel: (panel) => tapPanel(panel, sounds.event),
    on: toggle.on,
  };
}
