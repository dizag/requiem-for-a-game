// src/adapters/hud-dom/settings-volumes.js — the Settings panel's volume
// rows: one clone of index.html's row template per sound group, a 0..100
// slider, its % and a mute button. The slider and the button write to the
// settings store; paint(volumes) shows the store's state.
//   createVolumeRows({host, tpl, groups, t, store}) -> {paint(volumes)}
export function createVolumeRows({ host, tpl, groups, t, store }){
  const rows = groups.map((group) => {
    const row = tpl.content.firstElementChild.cloneNode(true);
    const el = (sel) => row.querySelector(sel);
    const name = t("settings.group." + group);
    el("[data-name]").textContent = name;
    const slider = el("[data-vol]"), val = el("[data-val]"), mute = el("[data-mute]");
    slider.setAttribute("aria-label", name);
    mute.textContent = t("settings.mute");
    slider.addEventListener("input", () => store.setVolume(group, slider.valueAsNumber));
    mute.addEventListener("click", () => store.setMuted(group, mute.getAttribute("aria-pressed") !== "true"));
    host.append(row);
    return { group, slider, val, mute, row };
  });
  return {
    paint(volumes){
      for (const r of rows){
        const v = volumes[r.group];
        if (r.slider.valueAsNumber !== v.pct) r.slider.value = String(v.pct);
        r.val.textContent = t("settings.pct", { n: v.pct });
        r.mute.setAttribute("aria-pressed", String(v.muted));
        r.row.classList.toggle("muted", v.muted);
      }
    },
  };
}
