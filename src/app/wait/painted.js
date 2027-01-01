// src/app/wait/painted.js — done once the browser has drawn what the page shows now. Building a maze keeps
// the page busy for a second: started at once, the poster over it never came out (owner 2027-01-01).
// A hidden tab draws nothing, so after maxMs it is done anyway.
//   o.frame(fn): before the next drawing · o.after(ms, fn): a timer · o.maxMs (config wait.paintMs)
export const painted = ({ frame, after, maxMs }) => new Promise((done) => {
  frame(() => after(0, done));   // the timer comes after that frame is drawn
  after(maxMs, done);
});
