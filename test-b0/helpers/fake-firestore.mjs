// fake-firestore.mjs — an in-memory Firestore double for record tests:
// collection(col).doc(id).set/get, and queries
// where(field, op, v) / orderBy(field, dir) / startAfter(...values) /
// limit(n) / get(). The doc-id field is DOC_ID (pass documentId = () => DOC_ID).
// Docs live in db.docs ("col/id" -> data); db.stats counts reads and writes;
// db.failNext makes the next set reject. A query with orderBy on several
// fields compares them in order, as Firestore does.
export const DOC_ID = "__name__";

const OPS = {
  ">": (a, b) => a > b, ">=": (a, b) => a >= b, "<": (a, b) => a < b,
  "<=": (a, b) => a <= b, "==": (a, b) => a === b,
};
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function fakeFirestore() {
  const docs = new Map();
  const stats = { reads: 0, writes: 0, queries: [] };
  const db = { docs, stats, failNext: false };

  const rowsOf = (col) => [...docs.keys()].filter((k) => k.startsWith(col + "/"))
    .map((k) => ({ id: k.slice(col.length + 1), data: docs.get(k) }));
  const field = (row, f) => (f === DOC_ID ? row.id : row.data[f]);

  const query = (col, s) => ({
    where: (f, op, v) => query(col, { ...s, wheres: [...s.wheres, [f, op, v]] }),
    orderBy: (f, dir = "asc") => query(col, { ...s, orders: [...s.orders, [f, dir]] }),
    startAfter: (...vals) => query(col, { ...s, after: vals }),
    limit: (n) => query(col, { ...s, n }),
    get: async () => {
      stats.reads++;
      stats.queries.push(s);
      const orders = s.orders.length ? s.orders : [[DOC_ID, "asc"]];
      const order = (row) => orders.map(([f]) => field(row, f));
      const compare = (x, y) => {
        for (let i = 0; i < orders.length; i++) {
          const c = cmp(x[i], y[i]);
          if (c) return orders[i][1] === "desc" ? -c : c;
        }
        return 0;
      };
      const rows = rowsOf(col)
        .filter((row) => s.wheres.every(([f, op, v]) => OPS[op](field(row, f), v)))
        .sort((a, b) => compare(order(a), order(b)))
        .filter((row) => s.after === null || compare(order(row), s.after) > 0)
        .slice(0, s.n);
      return { docs: rows.map((row) => ({ id: row.id, data: () => structuredClone(row.data) })) };
    },
  });

  db.collection = (col) => ({
    ...query(col, { wheres: [], orders: [], after: null, n: Infinity }),
    doc: (id) => ({
      get: async () => {
        stats.reads++;
        return { exists: docs.has(col + "/" + id), data: () => structuredClone(docs.get(col + "/" + id)) };
      },
      set: async (v) => {
        if (db.failNext) { db.failNext = false; throw new Error("4 DEADLINE_EXCEEDED"); }
        for (const [k, x] of Object.entries(v)) if (x === undefined) throw new Error("undefined field " + k);
        stats.writes++;
        docs.set(col + "/" + id, structuredClone(v));
      },
    }),
  });
  return db;
}
