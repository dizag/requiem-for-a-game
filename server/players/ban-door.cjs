// ban-door.cjs — banDoor(gate) -> (ws) -> boolean: a new socket from a
// banned address (gate = BanGate: refusesAddr) is told {t:"ident",k:"banned"}
// and closed at once; true when it was shut out (the caller wires nothing
// more for it). Nothing is logged.
/* players-admin Task 9 (the F8 gate at connect). */
"use strict";
const { BANNED } = require("./ban-kick.cjs");

const banDoor = (gate) => (ws) => {
  if (!gate.refusesAddr(ws.addr)) return false;
  ws.send(BANNED);
  ws.close();
  return true;
};

module.exports = { banDoor };
