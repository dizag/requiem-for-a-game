// src/adapters/net-relay/admin-socket.js — admin page Task 5: the admin
// login over the relay's WebSocket. openAdmin opens a socket, sends
// {t:"admin", token} (the owner's Google ID token) once it is open and waits for the answer:
//   ok    -> resolves {relay, close()}; every {t:"adminRooms"} after that
//            goes to onRooms(rows); a later drop calls onClose("closed")
//   no    -> closes the socket and rejects with the relay's why
//            (off | bad | wait | busy)
//   players-admin Task 3: onMsg(msg) (optional) gets the Players replies
//            (adminPlayers, adminVisits, adminBan, adminUnban)
//   admin world map: every {t:"adminMap"} after the login goes to
//            onMap(msg) when given (optional)
//   owner 2026-12-13: send(o) sends one admin message ({t:"adminRestart"},
//            {t:"adminWipe", sure:true}); every {t:"adminDown"} answer goes to
//            onDown(msg) when given (optional); {t:"adminAdded"} (free squares
//            added by hand) to onAdded(msg); {t:"adminGame"} (the game
//            numbers saved, owner 2026-12-13) to onGame(msg)
//   a socket that fails or closes before the answer rejects with "net".
// The token is only in this call's closure until it is sent, then the
// copy is dropped; nothing is stored. No closure here holds `o` itself (its
// fields are copied out first), so the caller's options object, o.token with
// it, is not kept alive by the socket. close() is the page's own close: it does not call onClose.

/**
 * @param {{url:string, token:string, onRooms:function(Object[]), onClose:function(string), onMap?:function(Object), onDown?:function(Object), onAdded?:function(Object), onGame?:function(Object), onMsg?:function(Object),
 *   WebSocket?:Function}} o
 * @returns {Promise<{relay:Object, close:function(), send:function(Object)}>}
 */
function openAdmin(o){
  const WS = o.WebSocket || globalThis.WebSocket;
  const { url, onRooms, onClose } = o;
  const onMap = o.onMap || (() => {});
  const onDown = o.onDown || (() => {});
  const onAdded = o.onAdded || (() => {});
  const onGame = o.onGame || (() => {});
  let token = o.token;
  const onMsg = o.onMsg || (() => {});
  o = null;
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new WS(url); } catch (e){ token = ""; reject("net"); return; }
    let state = "wait";               // wait -> in | out
    const out = () => { state = "out"; try { ws.close(); } catch (e){} };
    // the answers by message type, then (for admin) by ok
    const forward = (m) => { if (state === "in") onMsg(m); };
    const ON = {
      admin(m){
        if (state !== "wait") return;
        if (m.ok === true){
          state = "in";
          const send = (msg) => { if (state === "in") ws.send(JSON.stringify(msg)); };
          resolve({ relay: m.relay, tune: m.tune, grow: m.grow, game: m.game, close: out, send });
          return;
        }
        out();
        reject(String(m.why || "bad"));
      },
      adminRooms(m){ if (state === "in") onRooms(Array.isArray(m.rooms) ? m.rooms : []); },
      adminMap(m){ if (state === "in") onMap(m); },
      adminDown(m){ if (state === "in") onDown(m); },
      adminAdded(m){ if (state === "in") onAdded(m); },
      adminGame(m){ if (state === "in") onGame(m); },
      // the Players replies (Task 10 protocol): each goes whole to onMsg
      adminPlayers: forward,
      adminVisits: forward,
      adminBan: forward,
      adminUnban: forward,
    };
    ws.onopen = () => { ws.send(JSON.stringify({ t: "admin", token })); token = ""; };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e){ return; }
      if (m && Object.hasOwn(ON, m.t)) ON[m.t](m);
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      token = "";                     // closed before it opened: never sent
      const was = state;
      state = "out";
      if (was === "wait") reject("net");
      else if (was === "in") onClose("closed");
    };
  });
}

export { openAdmin };
