// tools/cli-args.cjs — what every data tool (export-db, export-visits,
// import-db, import-visits) shares on its command line:
//   EXIT        the exit codes (2 and 3 mean one thing per tool family:
//               no password / no project; an http error / over the budget)
//   ExitError   an error with its exit code; its message is printed as is
//   parseArgs({flags, switches, required, usage}) -> (argv) -> opts
//               flags = {"--in": "in"} (take a value), switches =
//               {"--confirm": "confirm"} (false unless given); a flag not in
//               the tables, a flag without a value or a required key left
//               out is ExitError(FAIL, usage). A refused argument is never
//               echoed: it could be a password typed by mistake.
/* players-admin Task 7 fix round 1: one copy instead of four. */
"use strict";

const EXIT = Object.freeze({ OK: 0, FAIL: 1, NO_PASS: 2, NO_PROJECT: 2, HTTP: 3, BUDGET: 3 });

class ExitError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function parseArgs({ flags, switches = {}, required, usage }) {
  return (argv) => {
    const opts = Object.fromEntries(Object.values(switches).map((k) => [k, false]));
    for (let i = 0; i < argv.length; i++) {
      if (Object.hasOwn(switches, argv[i])) { opts[switches[argv[i]]] = true; continue; }
      if (!Object.hasOwn(flags, argv[i]) || i + 1 >= argv.length) throw new ExitError(EXIT.FAIL, usage);
      opts[flags[argv[i]]] = argv[++i];
    }
    if (required.some((k) => !opts[k])) throw new ExitError(EXIT.FAIL, usage);
    return opts;
  };
}

module.exports = { EXIT, ExitError, parseArgs };
