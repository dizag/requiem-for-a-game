// src/app/settings/master-mute.js — the Master mute of the settings as an
// on / off source for the sound button (audio/toggle.js): on = not muted.
// The old button kept its own choice under "pac.sound" ("0" = off); that
// choice moves here once and the old key goes.
//   masterMute(settings {volumes(), setMuted(g, on), subscribe(f)}, legacy?) -> {on(), set(on), subscribe(f)}
const GROUP = "master", OLD_KEY = "pac.sound", OLD_OFF = "0";

function carryOld(settings, legacy){
  try {
    if (!legacy || legacy.getItem(OLD_KEY) === null) return;
    if (legacy.getItem(OLD_KEY) === OLD_OFF) settings.setMuted(GROUP, true);
    legacy.removeItem(OLD_KEY);
  } catch (e){}
}

export function masterMute(settings, legacy){
  carryOld(settings, legacy);
  return {
    on: () => !(settings.volumes()[GROUP] || {}).muted,
    set: (on) => settings.setMuted(GROUP, !on),
    subscribe: (f) => settings.subscribe(f),
  };
}
