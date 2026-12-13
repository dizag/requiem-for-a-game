// src/app/command/attack-book.js — remote-command Task 2: which of MY mazes
// are under attack now. code -> {n, at}; `at` is a counter (not a clock), so
// "last" is the most recently noted attacked maze. Fed by the relay's alert
// signal (SignalRouter) and by the world map message (fromMap).
export class AttackBook {
  #m = new Map();
  #seq = 0;
  #subs = [];

  note(code, n){
    if (typeof code !== "string" || !code) return;
    if (n > 0){ this.#raise(code, n); return; }
    this.drop(code);
  }

  // a known code keeps its place in last() order; only n moves
  #raise(code, n){
    const v = this.#m.get(code);
    if (!v){ this.#m.set(code, { n: n, at: ++this.#seq }); this.#changed(); return; }
    if (v.n === n) return;
    v.n = n;
    this.#changed();
  }

  drop(code){
    if (this.#m.delete(code)) this.#changed();
  }

  attacked(code){ return this.#m.has(code); }
  /** the attackers noted on code now (0 with none) */
  count(code){ const v = this.#m.get(code); return v ? v.n : 0; }
  codes(){ return new Set(this.#m.keys()); }

  last(){
    let best = "", at = -1;
    for (const [code, v] of this.#m) if (v.at > at){ at = v.at; best = code; }
    return best;
  }

  onChange(f){ this.#subs.push(f); }

  // {t:"map", squares:[{whose:"mine", code, attackers}]}: survives a reload
  fromMap(msg){
    const sq = msg && Array.isArray(msg.squares) ? msg.squares : [];
    for (const s of sq){
      if (s && s.whose === "mine" && s.code) this.note(s.code, s.attackers | 0);
    }
  }

  #changed(){ for (const f of this.#subs) f(); }
}
