// src/app/audio/toggle.js — the sound button: a click turns the sound and the
// music off, another turns them on. Owner 2026-12-09: the button IS the
// Settings panel's Master mute — the state lives in the source (one place),
// so a click here shows in the panel and a Mute there shows here. The button
// is index.html's #soundBtn; its words are lang keys, set by the caller as o.label.
//   button: the icon; source: {on(), set(on), subscribe(f)} (master-mute.js);
//   o.onChange(on): the audio port's setEnabled; o.label(on): the tooltip text.
// Answers {on()}.
export function createSoundToggle(button, source, { onChange, label }){
  let shown = null;
  const paint = () => {
    const on = source.on();
    if (on === shown) return;
    shown = on;
    const text = label(on);
    button.setAttribute("aria-pressed", String(on));
    button.title = text;
    button.setAttribute("aria-label", text);
    onChange(on);
  };
  button.addEventListener("click", () => source.set(!source.on()));
  source.subscribe(paint);
  paint();
  return { on: () => source.on() };
}

// a source kept only in memory (tests, a page without settings)
export function memorySource(on = true){
  const subs = new Set();
  return { on: () => on, set(v){ on = !!v; for (const f of subs) f(); }, subscribe(f){ subs.add(f); return () => subs.delete(f); } };
}
