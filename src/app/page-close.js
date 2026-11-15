// src/app/page-close.js — B0 final fix 1: the owned maze's "one send on
// close" for a tab close, reload or navigation. Best effort: on pagehide
// the current session's loop sends its exit and last snap on the
// still-open socket (loop.saveOwned checks steward / last seat / size
// itself, so a session that is not the last steward sends nothing).
// target: an EventTarget (window in the page); current(): the session
// {loop, net} or null; onSaved(c): after a snap went out.
export function bindPageClose(target, current, onSaved){
  function onHide(){
    const c = current();
    if (!c || !c.loop || !c.loop.saveOwned) return;
    try { if (c.loop.saveOwned() && onSaved) onSaved(c); } catch (e){}
  }
  target.addEventListener("pagehide", onHide);
  return () => target.removeEventListener("pagehide", onHide);
}
