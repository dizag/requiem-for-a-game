// commands.js — the sandbox page's controller: a click on [data-x] becomes
// one message to the clans desk. MSG builds it from the page's fields
// (read(name); a checkbox reads true / false) and the row clicked (its id); the page-only actions (switch
// player, fake fee, start over) come from main.js.
const amount = (read) => Number(read("amount"));

const MSG = {
  create:      (read) => ({ t: "clanCreate", name: read("name"), tag: read("tag") }),
  accept:      (read, id) => ({ t: "clanAccept", clan: id }),
  decline:     (read, id) => ({ t: "clanDecline", clan: id }),
  invite:      (read) => ({ t: "clanInvite", who: read("inviteWho") }),
  makeOfficer: (read, id) => ({ t: "clanRole", who: id, role: "officer" }),
  makeMember:  (read, id) => ({ t: "clanRole", who: id, role: "member" }),
  handLead:    (read, id) => ({ t: "clanLead", who: id }),
  kick:        (read, id) => ({ t: "clanKick", who: id }),
  deposit:     (read) => ({ t: "clanDeposit", n: amount(read) }),
  withdraw:    (read) => ({ t: "clanWithdraw", n: amount(read) }),
  ask:         (read) => ({ t: "clanAsk", n: amount(read) }),
  apply:       (read, id) => ({ t: "clanApply", clan: id }),
  applyOk:     (read, id) => ({ t: "clanApplyOk", who: id }),
  applyNo:     (read, id) => ({ t: "clanApplyNo", who: id }),
  vouch:       (read, id) => ({ t: "clanVouch", who: id }),
  askOk:       (read, id) => ({ t: "clanAskOk", ask: id }),
  askNo:       (read, id) => ({ t: "clanAskNo", ask: id }),
  storePut:    (read) => ({ t: "clanStorePut", type: read("putWhat") }),
  storeTake:   (read, id) => ({ t: "clanStoreTake", item: id }),
  storeAsk:    (read, id) => ({ t: "clanStoreAsk", item: id }),
  itemOk:      (read, id) => ({ t: "clanStoreOk", ask: id }),
  itemNo:      (read, id) => ({ t: "clanStoreNo", ask: id }),
  save:        (read) => ({
    t: "clanEdit", name: read("editName"), tag: read("editTag"), notice: read("editNotice"), frame: read("editFrame"),
    fee: Number(read("editFee")), deliveries: Number(read("editDeliveries")), trial: Number(read("editTrial")), vouch: read("editVouch"),
  }),
  leave:       () => ({ t: "clanLeave" }),
  disband:     () => ({ t: "clanDisband" }),
  say:         (read) => ({ t: "clanSay", text: read("say") }),
};

// after sending, these fields are emptied
const CLEAR = { say: ["say"], create: ["name", "tag"] };

export function createCommands({ send, read, clear, page }){
  const run = (x, id) => {
    if (page[x]) return page[x](id);
    if (!MSG[x]) return;
    send(MSG[x](read, id));
    for (const f of CLEAR[x] || []) clear(f);
  };
  return { run };
}
