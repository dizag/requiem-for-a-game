// src/app/settings/conflicts.js — the keys bound more than once across all
// actions and slots (the panel marks them). Pure.
//   conflictsOf(bindings {action: [key, ...]}) -> Set of keys ("" never counts)
export function conflictsOf(bindings){
  const seen = new Set(), twice = new Set();
  for (const keys of Object.values(bindings))
    for (const k of keys){
      if (!k) continue;
      if (seen.has(k)) twice.add(k); else seen.add(k);
    }
  return twice;
}
