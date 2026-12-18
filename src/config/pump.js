// src/config/pump.js — the net's own clock (src/app/loop-pump.js; owner
// 2026-12-18: the net is pumped apart from the drawing).
//   everyMs: how often the net is polled and advanced. A tick is 50 ms; 10 ms
//     sends a press and steps a tick at most 10 ms after it is due, five
//     times finer than a 20 fps screen, and costs nearly nothing (most
//     pumps only look at the clock)
//   maxMs: the most time one pump hands the lockstep (as the frame's own cap,
//     loop-frame.js): after a long stall the net catches up in its own steps
export const PUMP = Object.freeze({ everyMs: 10, maxMs: 250 });
