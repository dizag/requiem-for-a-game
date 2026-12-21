// fs-collection.cjs — the Firestore helpers the player records share:
// readCollection reads every doc of one collection page by page
// (orderBy(documentId()).startAfter(last).limit(pageSize)) -> [[id, data]];
// plainDoc drops undefined fields (Firestore refuses them).
/* players-admin Task 4 (the same paging as server/store/firestore-store.cjs). */
"use strict";

async function readCollection({ db, documentId, col, pageSize }) {
  const rows = [];
  let after = null;
  for (;;) {
    let q = db.collection(col).orderBy(documentId());
    if (after !== null) q = q.startAfter(after);
    const snap = await q.limit(pageSize).get();
    for (const d of snap.docs) rows.push([d.id, d.data()]);
    if (snap.docs.length < pageSize) return rows;
    after = snap.docs[snap.docs.length - 1].id;
  }
}

const plainDoc = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

module.exports = { readCollection, plainDoc };
