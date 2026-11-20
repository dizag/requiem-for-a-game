// src/app/account/wire.js — the account panel's wiring (containers-login
// Task 11): the model, the account line, the commands and the view, and the
// id client's events into the commands. A tab whose book entry is an
// account starts in "account" (its ticket idents it; the provider's token
// renews it). The line opens only when there is something to say: a guest
// who never logs in opens no socket for it.
//   o: {auth, book, ids (IdClient), url, doc, page, WebSocket?}
//   page: {useId, toLobby, fresh, playHere} — see commands.js
import { AccountModel } from "./model.js";
import { AccountCommands } from "./commands.js";
import { AccountLine } from "./line.js";
import { createAccountView } from "./view.js";

export function createAccount({ auth, book, ids, url, doc, page, WebSocket }){
  const mine = book.mine();
  const model = new AccountModel({ canLogin: auth.available,
                                   state: mine && mine.kind === "account" ? "account" : "guest" });
  let cmds = null;
  const net = new AccountLine({ url, WebSocket, hooks: ids.relayHooks(), onMsg: (m) => cmds.onReply(m),
                               onDrop: (lost) => cmds.onDrop(lost) });
  cmds = new AccountCommands({ model, auth, net, book, page });
  ids.on("evicted", () => cmds.onEvent("evicted"));
  ids.on("id", () => cmds.onEvent("id"));
  const view = createAccountView({ doc, model, cmd: cmds });
  return { mount: (host) => view.mount(host), cmds, model };
}
