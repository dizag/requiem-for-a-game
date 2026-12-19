// tools/balance.mjs — the balance check: the game's real numbers against the
// owner's targets (tools/balance/targets.json), as a short report.
//   node tools/balance.mjs
// Reads only. A verdict never changes the exit code; unreadable input does.
// A new domain: a file of measures + a place in DOMAINS.
import { readFacts } from "./balance/facts.mjs";
import { economy } from "./balance/economy.mjs";
import { speed } from "./balance/speed.mjs";
import { checkTargets, judgeAll } from "./balance/judge.mjs";
import { report } from "./balance/report.mjs";
import TARGETS from "./balance/targets.json" with { type: "json" };
import TEXTS from "./balance/texts.bg.json" with { type: "json" };

const DOMAINS = [economy, speed];

const facts = readFacts();
const measures = DOMAINS.flatMap((domain) => domain(facts));
checkTargets(TARGETS.targets, measures.map((m) => m.id));
console.log(report(judgeAll(measures, TARGETS.targets), TEXTS).join("\n"));
