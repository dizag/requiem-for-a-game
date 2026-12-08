// src/app/settings/audio-volumes.js — the settings' volumes -> the audio
// port: every sound group's gain now and again on every change.
//   bindVolumes(settings {volumes(), subscribe(f)}, setVolume(group, gain), curve)
//   -> unsubscribe
import { gainOf } from "./volume.js";

export function bindVolumes(settings, setVolume, curve){
  const apply = () => {
    for (const [group, vol] of Object.entries(settings.volumes())) setVolume(group, gainOf(vol, curve));
  };
  apply();
  return settings.subscribe(apply);
}
