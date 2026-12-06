// The page's start-up order (final review C1): createCommandPanel calls
// hasAlert() while it is built, so the book hasAlert reads must exist before
// the panel does. main.js cannot run under node, so this is a source-order
// check plus a wiring check that a book built earlier is the one used.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AttackBook } from "../src/app/command/attack-book.js";
import { CommandWiring } from "../src/app/command/wiring.js";

const SRC = readFileSync(new URL("../src/app/main.js", import.meta.url), "utf8");

test("main.js: the attack book is declared before the panel that reads it while being built", () => {
  const book = SRC.indexOf("const attackBook = new AttackBook()");
  const panel = SRC.indexOf("createCommandPanel(");
  assert.ok(book >= 0 && panel >= 0);
  assert.ok(book < panel, "attackBook must come before createCommandPanel");
  assert.ok(!/hasAlert = \(\) => command\./.test(SRC), "hasAlert must not read the later `command`");
});

test("CommandWiring: a book built earlier is the book it exposes", () => {
  const book = new AttackBook();
  const panel = { update(){}, reset(){}, openWhenOwned(){}, onIntent(){}, isOpen: () => false };
  const w = new CommandWiring({
    panel, state: { curCode: "H", homeCode: "H", isMine: () => true }, shell: { cid: "C" }, fetch: () => null,
    relay: { url: "ws://x", rulesHex: "ab", plugins: [] }, createRelayNet: () => ({ close(){} }),
    core: {}, worldMaker(){}, registry: {}, replay(){}, createLoop(){}, book,
  });
  assert.equal(w.book, book);
});
