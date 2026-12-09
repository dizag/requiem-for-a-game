// ticket.js — which player the clans page speaks for (design-clans.md,
// „Кланът в релето“): the game's own ticket from its id book (IdBook,
// src/app/identity). This tab's player first; else an account, else a
// guest the browser holds. No ticket -> null (the page says "play first").
// The key is never shown or logged.
const ORDER = ["account", "guest"];

export function pickTicket(book){
  if (!book.mine()){
    const all = book.entries();
    const pick = ORDER.map((k) => all.find((e) => e.kind === k)).find(Boolean);
    if (!pick || !book.use(pick.id)) return null;
  }
  const me = book.mine();
  return me ? { id: me.id, key: me.key, tab: book.tab() } : null;
}
