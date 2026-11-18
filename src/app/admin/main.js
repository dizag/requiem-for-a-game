// src/app/admin/main.js — admin page Task 5: the controller. Wires the
// model (numberGroups, relayRows), the view (admin.html's templates) and
// the admin socket (openAdmin). Commands: login({pass}) opens a socket and
// logs in (a refusal goes back to the login screen with admin.why.<why>);
// logout() closes it. The password is passed straight to openAdmin and not
// kept here; nothing goes to storage or the URL.
import { NUMBERS, CONFIG } from "../../config/numbers.js";
import { numberGroups, relayRows } from "./model.js";
import { createView } from "./view.js";
import { openAdmin } from "../../adapters/net-relay/admin-socket.js";

const URL_ROOM = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/room";

let admin = null;                 // the open admin socket {relay, close}
let pending = false;

const cmd = {
  login({ pass } = {}){
    if (pending || admin) return;
    pending = true;
    view.busy();
    openAdmin({
      url: URL_ROOM, pass,
      onRooms: (rows) => view.rooms(rows),
      onClose: (why) => { admin = null; view.showLogin(why); },
    }).then((a) => {
      pending = false;
      admin = a;
      view.showMain(numberGroups(CONFIG, NUMBERS), relayRows(a.relay));
    }, (why) => {
      pending = false;
      view.showLogin(why);
    });
  },
  logout(){
    if (admin) admin.close();
    admin = null;
    view.showLogin("");
  },
};

const view = createView(document, cmd);
view.showLogin("");
