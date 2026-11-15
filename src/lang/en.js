// en.js — the main language file: every player-visible text, by key.
// Places like {n} are filled from t(key, args). Other languages may leave
// keys out; t() then falls back to this file.
export default {
  // core messages (w.msg)
  "conquest.won": "THE MAZE IS YOURS",
  "classic.allDots": "EXIT! ALL DOTS CLEARED",
  "attempt.failed": "ATTEMPT FAILED",
  "classic.exitWon": "EXIT! YOU BEAT THE MAZE",
  "classic.allCaught": "GAME OVER — ALL CAUGHT",
  "death.banner": "YOU DIED",
  "start.prompt": "Press BUTTON or Space to start",
  // siege
  "siege.dots": "DOTS {n}/{need}",
  "siege.towers": "TOWERS {k}/4",
  "siege.mazeTaken": "THE MAZE IS TAKEN",
  "siege.underAttack": "YOUR MAZE IS UNDER ATTACK",
  "siege.attackers": "ATTACKERS {n}",
  // entry refusals (sent by the relay as keys)
  "refused.rules": "Entry refused: different rules",
  "refused.proto": "Entry refused: different game version",
  "refused.cool": "Entry refused: wait before attacking again",
  "refused.noId": "Entry refused: no player id",
};
