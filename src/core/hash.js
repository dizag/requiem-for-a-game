// hash.js — the core's one string hash (fnv1a, moved here unchanged from
// sim.js so layer modules can use it without importing the simulation) and
// a canonical JSON form for layer checksums: object keys sorted, so the sum
// depends on values only, never on the order fields were first assigned.
function fnv1a(s, h){               // за tick-hash и将来 sniff-ване
  h = (h === undefined) ? 2166136261 : h;
  for (let i = 0; i < s.length; i++){
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function canon(v){
  if (v === null || typeof v !== "object") {
    const s = JSON.stringify(v);
    return s === undefined ? "null" : s;
  }
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  const keys = Object.keys(v).filter(k => v[k] !== undefined).sort();
  return "{" + keys.map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
}

// checksum of a layer's serialized JSON
function sumOf(json){ return fnv1a(canon(json)); }

export { fnv1a, canon, sumOf };
