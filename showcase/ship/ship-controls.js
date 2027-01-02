// showcase/ship/ship-controls.js — the form under the ship: it only reads the fields and says what was chosen.
//   bindControls(els, start, on)   els: {form, colours, swatch, tilt, spin} · start: {palette, names, tilt, spinning}
//                                  on: {paint(css), tilt(share), spin(on)}
export function bindControls(els, { palette, names, tilt, spinning }, on) {
  palette.forEach((css, i) => {
    const label = els.swatch.content.cloneNode(true), input = label.querySelector("input");
    input.value = css;
    input.checked = i === 0;
    input.ariaLabel = names[i] ?? css;
    input.style.setProperty("--swatch", css);
    els.colours.append(label);
  });
  els.tilt.value = tilt;
  els.spin.checked = spinning;
  els.colours.addEventListener("change", (e) => on.paint(e.target.value));
  els.tilt.addEventListener("input", () => on.tilt(els.tilt.valueAsNumber));
  els.spin.addEventListener("change", () => on.spin(els.spin.checked));
  els.form.addEventListener("submit", (e) => e.preventDefault());
  on.paint(palette[0]);
  on.tilt(els.tilt.valueAsNumber);
  on.spin(spinning);
  els.form.hidden = false;
}
