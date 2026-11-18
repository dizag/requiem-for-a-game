// src/adapters/net-relay/admin-socket.js — admin page Task 5: the admin
// login over the relay's WebSocket. openAdmin opens a socket, sends
// {t:"admin", pass} once it is open and waits for the answer:
//   ok    -> resolves {relay, close()}; every {t:"adminRooms"} after that
//            goes to onRooms(rows); a later drop calls onClose("closed")
//   no    -> closes the socket and rejects with the relay's why
//            (off | bad | wait | busy)
//   a socket that fails or closes before the answer rejects with "net".
// The password is only in this call's closure until the answer; nothing is
// stored. close() is the page's own close: it does not call onClose.

/**
 * @param {{url:string, pass:string, onRooms:function(Object[]), onClose:function(string),
 *   WebSocket?:Function}} o
 * @returns {Promise<{relay:Object, close:function()}>}
 */
function openAdmin(o){
  const WS = o.WebSocket || globalThis.WebSocket;
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new WS(o.url); } catch (e){ reject("net"); return; }
    let pass = o.pass;
    let state = "wait";               // wait -> in | out
    const out = () => { state = "out"; try { ws.close(); } catch (e){} };
    // the answers by message type, then (for admin) by ok
    const ON = {
      admin(m){
        if (state !== "wait") return;
        if (m.ok === true){
          state = "in";
          resolve({ relay: m.relay, close: out });
          return;
        }
        out();
        reject(String(m.why || "bad"));
      },
      adminRooms(m){ if (state === "in") o.onRooms(Array.isArray(m.rooms) ? m.rooms : []); },
    };
    ws.onopen = () => { ws.send(JSON.stringify({ t: "admin", pass })); pass = ""; };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e){ return; }
      if (m && Object.hasOwn(ON, m.t)) ON[m.t](m);
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      const was = state;
      state = "out";
      if (was === "wait") reject("net");
      else if (was === "in") o.onClose("closed");
    };
  });
}

export { openAdmin };
