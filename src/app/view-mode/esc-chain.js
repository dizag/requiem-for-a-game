// src/app/view-mode/esc-chain.js — desktop mode Task 6: the Esc key's order.
// closers = [{isOpen(), close()}] topmost first; one Esc closes the first
// open one, and when none is open it calls ask() (the "Leave the game?" dialog).
export function escChain(closers, ask){
  return () => {
    const top = closers.find((c) => c.isOpen());
    if (top) top.close(); else ask();
  };
}
