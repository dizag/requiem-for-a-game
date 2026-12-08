// src/app/settings/volume.js — a volume setting -> the gain its sound group
// gets: {pct 0..100, muted} -> (pct / 100) ^ curve, 0 when muted. Pure.
const PCT = 100;

export const clampPct = (v) => Math.min(PCT, Math.max(0, Math.round(Number(v) || 0)));

export function gainOf(vol, curve){
  if (!vol || vol.muted) return 0;
  return Math.pow(clampPct(vol.pct) / PCT, curve);
}
