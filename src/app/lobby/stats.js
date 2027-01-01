// src/app/lobby/stats.js — the numbers under PLAY (owner 2027-01-02): who is
// in the world now and the lag to the relay. No DOM, no timers.
//   createStatsFeed({fetch, now, cfg}).ask() -> {counts, lag} or null (no
//     answer); lag = ms, the quickest of the last cfg.lagSamples answers
//   statRows(stats, cfg) -> [{label, value, level?}], always all of them: a
//     number not known yet is a dash, so the panel never changes its height
import { t } from "../../lang/index.js";

const ROWS = ["online", "today", "players", "mazes", "attacked"];
const NONE = "—";

function createStatsFeed({ fetch, now, cfg }){
  let took = [];
  return {
    async ask(){
      try {
        const from = now();
        const r = await fetch("/stats", { cache: "no-store" });
        const ms = now() - from;   // the head's arrival: one way there and back
        if (!r.ok) return null;
        const counts = await r.json();
        took = [...took, ms].slice(-cfg.lagSamples);
        return { counts, lag: Math.round(Math.min(...took)) };
      } catch (e){ return null; }
    },
  };
}

const levelOf = (lag, cfg) => (cfg.lagLevels.find(([max]) => lag <= max) || [0, cfg.lagWorst])[1];

function lagRow(stats, cfg){
  const label = t("lobby.stat.lag");
  return stats ? { label, value: t("lobby.stat.ms", { n: stats.lag }), level: levelOf(stats.lag, cfg) }
               : { label, value: NONE };
}

function statRows(stats, cfg){
  const counts = (stats && stats.counts) || {};
  const shown = (k) => (Number.isFinite(counts[k]) ? String(counts[k]) : NONE);
  return [...ROWS.map((k) => ({ label: t("lobby.stat." + k), value: shown(k) })), lagRow(stats, cfg)];
}

export { createStatsFeed, statRows };
