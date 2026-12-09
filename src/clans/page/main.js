// main.js — the clans page (clans.html). Live when this browser holds a
// game ticket (the game's id book); the sandbox with ?sandbox=1 or when
// there is none (design-clans.md).
import { IdBook } from "../../app/identity/id-book.js";
import { makeCid } from "../../app/identity/id-client.js";
import { pickTicket } from "../link/ticket.js";
import { startLive } from "./live.js";
import { startSandbox } from "./sandbox.js";

const storeOf = (name) => { try { return window[name]; } catch (e){ return null; } };
const book = new IdBook({ local: storeOf("localStorage"), session: storeOf("sessionStorage"), makeTab: makeCid });
const sandbox = new URLSearchParams(window.location.search).has("sandbox");
const ticket = sandbox ? null : pickTicket(book);

if (ticket) startLive(document, ticket, storeOf("localStorage"));
else startSandbox(document, storeOf("localStorage"));
