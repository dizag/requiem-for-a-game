// src/app/audio/wiring.js — the sound built for the page: the audio adapter
// (Web Audio, synthesized), the event -> cue table, the change detector, the
// on / off button and the first-gesture unlock (the browser lets sound start
// only after a click, tap or key press). The distortion-guitar riffs: one on
// entering danger (danger.js), one on a new event-log line (log-lines.js),
// each kind held back by its cooldown (riff-gate.js).
//   o.button: #soundBtn; o.win / o.doc: the page's window and document;
//   o.mute: the on / off source the button shows (the settings' Master mute,
//   settings/master-mute.js; in memory when not given); o.numbers: the AUDIO config block;
//   o.text(key): the page's t(); o.createAudio: the adapter (tests give a fake);
//   o.now() -> ms: the clock of the riffs' cooldown (the page's by default).
// Answers {view(v, info) per frame, event(name), tapLog(log), tapPanel(panel),
// logLines(lines): the event log's shown lines on each redraw, on(),
// setVolume(group, gain): a sound group's volume (the Settings panel)}.
import { createSounds } from "./cue-map.js";
import { createViewEvents } from "./view-events.js";
import { createSoundToggle, memorySource } from "./toggle.js";
import { tapLog, tapPanel } from "./taps.js";
import { createDanger } from "./danger.js";
import { createLogLines } from "./log-lines.js";
import { createRiffGate } from "./riff-gate.js";

const GESTURES = Object.freeze(["pointerdown", "keydown", "touchend"]);
const LABEL = Object.freeze({ true: "sound.on", false: "sound.off" });

export function createAudioWiring({ button, win, doc, mute = memorySource(), numbers, text, createAudio, now = () => Date.now() }){
  const audio = createAudio({ numbers, win, doc });
  const sounds = createSounds(audio);
  const events = createViewEvents(sounds.event);
  const gate = createRiffGate({ danger: numbers.riffDangerGapMs, log: numbers.riffLogGapMs });
  const riff = (kind) => {
    const t = now();
    if (audio.riff && gate.ready(kind, t) && audio.riff(kind)) gate.played(kind, t);
  };
  const danger = createDanger({ near: numbers.dangerCells, clear: numbers.dangerClearCells }, () => riff("danger"));
  const logLines = createLogLines(() => riff("log"));
  const toggle = createSoundToggle(button, mute, { onChange: (on) => audio.setEnabled(on),
    label: (on) => text(LABEL[on]) });
  // the first gesture unlocks the audio, then the listeners go
  const unlock = () => {
    for (const g of GESTURES) win.removeEventListener(g, unlock, true);
    audio.unlock();
  };
  for (const g of GESTURES) win.addEventListener(g, unlock, true);
  return {
    view: (v, info) => { events.view(v, info); danger.view(v, info); },
    logLines: (lines) => logLines.lines(lines),
    event: sounds.event,
    tapLog: (log) => tapLog(log, sounds.event),
    tapPanel: (panel) => tapPanel(panel, sounds.event),
    on: toggle.on,
    setVolume: (group, gain) => { if (audio.setVolume) audio.setVolume(group, gain); },
  };
}
