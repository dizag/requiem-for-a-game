// en.js — the main language file: every player-visible text, by key.
// Places like {n} are filled from t(key, args). Other languages may leave
// keys out; t() then falls back to this file.
// The texts are split by area into src/lang/en/*.js; this file merges them
// in the original order, so Object.keys(en) is unchanged.
import game from "./en/game.js";
import command from "./en/command.js";
import lobby from "./en/lobby.js";
import world from "./en/world.js";
import net from "./en/net.js";
import admin from "./en/admin.js";
import account from "./en/account.js";
import settings from "./en/settings.js";
import clans from "./en/clans.js";
import loading from "./en/loading.js";

export default { ...game, ...command, ...lobby, ...world, ...net, ...admin, ...account, ...settings, ...clans, ...loading };
