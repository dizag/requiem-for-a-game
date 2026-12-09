// fake-link.js — the sandbox's stand-in for the connection to the clans
// server (later wss://host/clan, design-clans.md). A hub carries the desk's
// messages to each player's ear; a link carries one player's messages to the
// desk. Both hop through a timer and copy the message, as a real socket
// would: nothing is shared by reference.
const later = (f) => setTimeout(f, 0);
const copy = (m) => JSON.parse(JSON.stringify(m));

export function createFakeHub(){
  const ears = new Map();
  return {
    send(to, msg){
      const ear = ears.get(to);
      if (ear) later(() => ear(copy(msg)));
    },
    listen(id, ear){ ears.set(id, ear); },
  };
}

// one player's link: send(msg) to the desk; the hub calls onMsg for replies
export function createFakeLink(hub, desk, id, onMsg){
  hub.listen(id, onMsg);
  return {
    hello: (nick) => later(() => desk.hello(id, nick)),
    send: (msg) => later(() => desk.handle(id, copy(msg))),
  };
}
