// src/config/lobby-stats.js — the numbers under PLAY (owner 2027-01-02).
//   lagSamples: the lag shown is the quickest of this many last answers (one
//     slow answer, or the first with its handshake, is not the line's lag)
//   lagLevels: [[up to this many ms, level]], the colour of the lag; over the
//     last one = lagWorst
export const LOBBY_STATS = Object.freeze({
  lagSamples: 5,
  lagLevels: Object.freeze([Object.freeze([100, "good"]), Object.freeze([200, "fair"])]),
  lagWorst: "poor",
});
