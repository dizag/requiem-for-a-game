// render-canvas2d/jump.js — how a renderer plays the artifacts' jump notes
// {id, tick, x0, y0, x1, y1} (cells). The rule moves the hero at once; the
// drawing plays the hop over a few frames. Owner 2026-11-28: "все едно се
// уголемява пакмана тъй като се приближава до човека зад монитора" — in
// flight the hero grows toward the viewer and shrinks back as it lands.

// the notes a renderer is playing: each note plays `frames` frames once. A
// note stays in the view a few ticks (artifacts.json view.jumpKeep), so
// `seen` keeps its id:tick while the view still has it: a note seen again is
// the same hop, never a second one. step(notes) → the live [{j, age}].
function createNotes(frames){
  const live = new Map(), seen = new Set();
  return function step(notes, has){
    const now = new Set((notes || []).map((j) => j.id + ":" + j.tick));
    for (const j of notes || []){
      const k = j.id + ":" + j.tick;
      if (!seen.has(k)) live.set(k, { j, age: 0 });
      seen.add(k);
    }
    if (has) for (const k of seen) if (!now.has(k)) seen.delete(k);
    const out = [];
    for (const [k, a] of live){
      if (a.age >= frames){ live.delete(k); continue; }
      out.push({ j: a.j, age: a.age++ });
    }
    return out;
  };
}

// the heroes in flight: step(art) once a frame, then at(id) → {x, y, k}, the
// hero's place (cells, from x0,y0 to x1,y1) and its size factor
// k = 1 + T.art.jumpGrow · sin(π·t) over T.art.jumpFrames frames; null when
// that hero is not jumping
function createFlights(T){
  const n = T.art.jumpFrames, notes = createNotes(n);
  let now = new Map();
  return {
    step(art){
      now = new Map();
      for (const { j, age } of notes(art && art.jumps, !!art)){
        const t = (age + 1) / n;
        now.set(j.id, { x: j.x0 + (j.x1 - j.x0) * t, y: j.y0 + (j.y1 - j.y0) * t,
                        k: 1 + T.art.jumpGrow * Math.sin(Math.PI * t) });
      }
    },
    at(id){ return now.get(id) || null; },
  };
}

export { createNotes, createFlights };
