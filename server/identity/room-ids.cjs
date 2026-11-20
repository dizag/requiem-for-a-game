// room-ids.cjs — moveRoomIds: every player id a live room holds, from one id
// to another (containers-login Task 7: a guest who logs in plays on under
// the account's id, seated, away or owning).
/* The room fields that hold an id, one rewrite each:
   - owner, creator: the maze's owner and the room's maker;
   - seatCid[seat]: the identity of each seat (OwnerCommands.noteSeatCid);
   - pending (seat -> pd): an away or resuming seat keeps pd.cid;
   - transits (seat -> {cid, owner}): a paid stay, its payer and the owner.
   The sockets themselves (r.players, r.watch) are rewritten by the caller
   through the socket set. The registry's one-room-per-player mark is keyed
   by the lower-case id (steps-new-room.cjs) and moves too. */
"use strict";

const swap = (from, to) => (v) => (v === from ? to : v);

const FIELDS = {
  owner: (r, re) => { r.owner = re(r.owner); },
  creator: (r, re) => { r.creator = re(r.creator); },
  seatCid: (r, re) => { if (Array.isArray(r.seatCid)) r.seatCid = r.seatCid.map(re); },
  pending: (r, re) => { for (const pd of (r.pending || new Map()).values()) pd.cid = re(pd.cid); },
  transits: (r, re) => {
    for (const t of (r.transits || new Map()).values()) { t.cid = re(t.cid); t.owner = re(t.owner); }
  },
};

function moveRoomIds(rooms, from, to) {
  const re = swap(from, to);
  for (const r of rooms.values()) for (const k of Object.keys(FIELDS)) FIELDS[k](r, re);
  const nick = rooms.nickRoom(from.toLowerCase());
  if (nick === undefined) return;
  rooms.dropNick(from.toLowerCase());
  rooms.setNickRoom(to.toLowerCase(), nick);
}

module.exports = { moveRoomIds, ROOM_ID_FIELDS: Object.keys(FIELDS) };
