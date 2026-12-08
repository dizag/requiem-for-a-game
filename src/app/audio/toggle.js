// src/app/audio/toggle.js — the sound button: a click turns the sound and the
// music off, another turns them on; the choice is kept in the browser's
// storage (a blocked or full storage just forgets it). The button is
// index.html's #soundBtn; its words are lang keys, set by the caller as o.label.
//   button: the icon; store: localStorage-like {getItem, setItem} or null;
//   o.onChange(on): the audio port's setEnabled; o.key: the storage key;
//   o.label(on): the tooltip text for the state.
// Answers {on()}.
const ON = "1", OFF = "0";

export function createSoundToggle(button, store, { onChange, key, label }){
  let on = true;
  try { on = !store || store.getItem(key) !== OFF; } catch (e){ on = true; }
  const paint = () => {
    const text = label(on);
    button.setAttribute("aria-pressed", String(on));
    button.title = text;
    button.setAttribute("aria-label", text);
    onChange(on);
  };
  button.addEventListener("click", () => {
    on = !on;
    try { if (store) store.setItem(key, on ? ON : OFF); } catch (e){}
    paint();
  });
  paint();
  return { on: () => on };
}
