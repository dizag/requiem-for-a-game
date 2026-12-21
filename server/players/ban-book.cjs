// ban-book.cjs — BanBook({record, queue, clock, ids}): the owner's bans.
// A ban stops a player (pid), an address (ip), or both, for one of
// BAN_DAYS days (0 = forever: until null). It bites while it is not lifted
// and its until is null or still ahead; a lifted ban stays on record.
//   load()                    the record's bans, read once (before the relay listens)
//   add({pid, ip, days})      -> ban; throws on days outside BAN_DAYS or no pid and no ip
//   lift(id)                  -> ban (lifted: now, kept) | null for an unknown id
//   activeFor({pid, ip})      -> the first ban that bites either field | null
//   list()                    -> every ban (lifted and expired too), newest first; copies
// Every write goes to the queue (a RecordQueue with kindOf "account": a ban
// is the owner's act and must not be lost to the guest reserve); the record
// itself is only read, in load().
// ban = {id, pid: string|null, ip: string|null, until: number|null, at, lifted?}.
/* players-admin Task 8. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");

const field = (v) => v === null || typeof v === "string";
const CHECKS = [
  [({ days }) => N.BAN_DAYS.includes(days), "ban: days must be one of " + N.BAN_DAYS.join(", ")],
  [({ pid }) => field(pid), "ban: pid must be a string or null"],
  [({ ip }) => field(ip), "ban: ip must be a string or null"],
  [({ pid, ip }) => !!pid || !!ip, "ban: needs a pid or ip"],
];
const check = (a) => { for (const [ok, why] of CHECKS) if (!ok(a)) throw new Error(why); };

const untilOf = (now, days) => (days === 0 ? null : now + days * N.BAN_DAY_MS);
const bites = (ban, now) => !ban.lifted && (ban.until === null || ban.until > now);
// a ban field matches only a set, equal value: a null never matches a missing one
const same = (banned, asked) => !!banned && banned === asked;
const hits = (ban, { pid, ip }) => same(ban.pid, pid) || same(ban.ip, ip);
const newest = (a, b) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
const copy = (ban) => ({ ...ban });

class BanBook {
  #record; #queue; #clock; #ids;
  #bans = new Map();   // id -> ban

  constructor({ record, queue, clock, ids }) {
    this.#record = record;   // ban-record.cjs adapter: readAll() (load only)
    this.#queue = queue;     // RecordQueue: add(id, ban)
    this.#clock = clock;     // { now }
    this.#ids = ids;         // () -> a new ban id
  }

  async load() {
    this.#bans = new Map((await this.#record.readAll()).map((ban) => [ban.id, ban]));
  }

  add({ pid = null, ip = null, days } = {}) {
    check({ pid, ip, days });
    const at = this.#clock.now();
    const ban = { id: this.#ids(), pid, ip, until: untilOf(at, days), at };
    return this.#keep(ban);
  }

  lift(id) {
    const ban = this.#bans.get(id);
    if (!ban) return null;
    if (ban.lifted) return copy(ban);
    return this.#keep({ ...ban, lifted: this.#clock.now() });
  }

  activeFor(asked) {
    const now = this.#clock.now();
    for (const ban of this.#bans.values()) if (bites(ban, now) && hits(ban, asked || {})) return copy(ban);
    return null;
  }

  list() { return [...this.#bans.values()].sort(newest).map(copy); }

  #keep(ban) {
    this.#bans.set(ban.id, ban);
    this.#queue.add(ban.id, copy(ban));
    return copy(ban);
  }
}

module.exports = { BanBook };
