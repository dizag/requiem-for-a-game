// src/adapters/net-relay/lockstep-consts.js — the lockstep constants (input
// delay D, the longest shared pause HOLD_MS); lockstep.js re-exports them.
export const D = 3;                       // input delay в тикове (= 150 ms буфер)
export const HOLD_MS = 60000;             // макс. време, през което противникът
                                   // може да държи общата пауза (keepalive)
