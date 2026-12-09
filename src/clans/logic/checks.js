// checks.js — checks on what a player typed: a clan name, a tag, an amount,
// a frame colour. Each returns null when fine or the refusal key.

const TAG = /^[A-Z0-9]+$/;

export function badName(name, cfg){
  const n = typeof name === "string" ? name.trim() : "";
  return n.length >= cfg.clan.nameMin && n.length <= cfg.clan.nameMax ? null : "clan.badName";
}

export function badTag(tag, cfg){
  const t = typeof tag === "string" ? tag.trim().toUpperCase() : "";
  const fits = t.length >= cfg.clan.tagMin && t.length <= cfg.clan.tagMax && TAG.test(t);
  return fits ? null : "clan.badTag";
}

export const tagTaken = (s, tag, except) => Object.values(s.clans)
  .some((c) => c.id !== except && c.tag === tag.trim().toUpperCase());

export const badAmount = (n) => (Number.isInteger(n) && n > 0 ? null : "clan.badAmount");

export const frameTaken = (s, frame, except) => Object.values(s.clans)
  .some((c) => c.id !== except && c.frame === frame);

export function badFrame(s, frame, cfg, except){
  if (!cfg.clan.frames.includes(frame)) return "clan.badFrame";
  return frameTaken(s, frame, except) ? "clan.frameTaken" : null;
}

export const freeFrame = (s, cfg) => cfg.clan.frames.find((f) => !frameTaken(s, f));
