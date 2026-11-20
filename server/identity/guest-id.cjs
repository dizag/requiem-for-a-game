// guest-id.cjs — the guest id's prefix and isGuestId(id). A guest's id is
// "g-" + random (IdTickets.issueGuest); an account's id is its uid.
/* Final fix wave I1/I2: the store's write budget and the vacating rules
   tell a guest from an account by its id. Stateless. */
"use strict";

const GUEST = "g-";
const isGuestId = (id) => typeof id === "string" && id.startsWith(GUEST);

module.exports = { GUEST, isGuestId };
