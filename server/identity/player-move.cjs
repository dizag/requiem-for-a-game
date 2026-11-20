// player-move.cjs — PlayerMove: a guest's holdings go to an account
// (containers-login Task 7; spec D2, goal 4).
/* move(from, to), in this order:
   1. `to` already has a home: the guest's home is freed (D2: the account
      wins) by Vacancy.freeSquare, on its own save path as today — its
      record and its known cell go with it, so the account never takes it;
   2. in memory: the squares, the records, the known list (a union) and the
      points move from `from` to `to`;
   3. the sockets of `from` and every id a room holds become `to`, and
      `from`'s offline mark goes — all still synchronous, so no message of
      the game ever sees half a move;
   4. ONE store.commit: a square op per moved square, a record op per
      moved record, `to`'s known list, one {points, why "login"} (none for
      0 points) and dropPlayer `from`.
   A failed commit is logged (onStoreErr) and never thrown: memory and the
   sockets stay moved, and the store catches up at the next write of those
   rows. move is awaited by the login path, never by the lockstep path. */
"use strict";
const { moveRoomIds } = require("./room-ids.cjs");

class PlayerMove {
  constructor({ grid, records, knowledge, wallets, homes, vacancy, store, rooms, clients, onStoreErr,
               tagOf }) {
    // the world grid (relay-world.cjs); Task 8: none = homes.grid at move
    // time (null until homes.load, so a mover built before the load works)
    this.grid = grid;
    this.records = records;         // MazeRecords
    this.knowledge = knowledge;     // MapKnowledge
    this.wallets = wallets;         // relay-wallet.cjs createWallets
    this.homes = homes;             // HomeSquares
    this.vacancy = vacancy;         // Vacancy (freeSquare, forget)
    this.store = store;             // the store port (commit)
    this.rooms = rooms;             // RoomRegistry
    this.clients = clients;         // () -> the open sockets
    this.onStoreErr = onStoreErr;   // what -> (e) => log
    this.tagOf = tagOf;             // id -> its short log tag (never the id itself)
  }

  async move(from, to) {
    if (!from || !to || from === to) return;
    const home = this.homes.homeSq(from);
    if (home && this.homes.homeSq(to)) this.vacancy.freeSquare(home, "login");
    const squares = (this.grid || this.homes.grid).moveOwner(from, to);
    const recs = this.records.moveOwner(from, to);
    const cells = this.knowledge.moveList(from, to);
    const delta = this.wallets.moveAll(from, to);
    for (const c of this.clients()) if (c.cid === from) c.cid = to;
    moveRoomIds(this.rooms, from, to);
    this.vacancy.forget(from);
    await this.store.commit(this.opsOf(from, to, { squares, recs, cells, delta }))
      .catch(this.onStoreErr("вход: " + this.tagOf(from) + " -> " + this.tagOf(to)));
  }

  opsOf(from, to, { squares, recs, cells, delta }) {
    return [
      ...squares.map((sq) => ({ k: "square", sq })),
      ...recs.map((rec) => ({ k: "record", rec })),
      { k: "known", pid: to, cells },
      ...(delta ? [{ k: "points", pid: to, delta, why: "login", ref: from }] : []),
      { k: "dropPlayer", pid: from },
    ];
  }
}

module.exports = { PlayerMove };
