// stale-page.test.mjs — owner 2026-12-20: a page left open over a server
// restart with other numbers was refused on its next maze ("this page is out
// of date — reload the page"). The page now reloads itself, once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { StalePage } from "../src/app/session/stale-page.js";

function rig({ storage } = {}){
  const kept = new Map(), log = [];
  const store = storage === undefined
    ? { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, v); },
        removeItem: (k) => { kept.delete(k); } }
    : storage;
  // a reload: a new page over the same tab storage
  const open = () => new StalePage({ storage: store, reload: () => log.push("reload") });
  return { log, open };
}

for (const key of ["refused.rules", "refused.proto"])
  test(key + ": the page reloads itself", () => {
    const { log, open } = rig();
    assert.equal(open().refused(key), true);
    assert.deepEqual(log, ["reload"]);
  });

test("still refused after the reload: no second reload, the line shows", () => {
  const { log, open } = rig();
  open().refused("refused.rules");
  assert.equal(open().refused("refused.rules"), false);
  assert.deepEqual(log, ["reload"]);
});

test("a maze that opened arms it again for the next restart", () => {
  const { log, open } = rig();
  open().refused("refused.rules");
  const page = open();
  page.opened();
  assert.equal(page.refused("refused.rules"), true);
  assert.deepEqual(log, ["reload", "reload"]);
});

test("any other refusal is left alone", () => {
  const { log, open } = rig();
  for (const key of ["refused.funds", "refused.private", "", undefined, "constructor"])
    assert.equal(open().refused(key), false);
  assert.deepEqual(log, []);
});

test("no storage, or one that throws: never a reload (it could loop)", () => {
  const boom = () => { throw new Error("blocked"); };
  for (const storage of [null, { getItem: boom, setItem: boom, removeItem: boom }]){
    const { log, open } = rig({ storage });
    const page = open();
    page.opened();
    assert.equal(page.refused("refused.rules"), false);
    assert.deepEqual(log, []);
  }
});
