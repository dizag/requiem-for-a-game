// src/lang/en/game.js — English texts: the core messages, the banners, the death line and the HUD.
// Merged by src/lang/en.js in a fixed order (Object.keys order).
export default {
  // exit dialog (desktop mode)
  "exit.ask": "Leave the game?",
  "exit.yes": "LEAVE",
  "exit.no": "STAY",
  // the view toggle and the hotkey hints on their buttons (desktop mode)
  "view.desktop": "DESKTOP VIEW",
  "view.mobile": "MOBILE VIEW",
  "hint.map": "[M]",
  "hint.log": "[L]",
  "hint.exit": "[Esc]",
  "hud.clans": "CLANS",
  "hud.admin": "Admin",
  "hud.clansTitle": "Clans",
  "hud.clansClose": "CLOSE [Esc]",
  "hint.jump": "[F]",
  // core messages (w.msg)
  "conquest.won": "THE MAZE IS YOURS",
  "conquest.toast": "Maze conquered — it's yours!",
  "classic.allDots": "EXIT! ALL DOTS CLEARED",
  "attempt.failed": "ATTEMPT FAILED",
  "classic.exitWon": "EXIT! YOU BEAT THE MAZE",
  "classic.allCaught": "GAME OVER — ALL CAUGHT",
  "death.banner": "YOU DIED",
  "start.prompt": "Press BUTTON or Space to start",
  "wait.start": "WAITING FOR THE MAZE TO START",
  "wait.startNow": "button / Space = start now",
  "owned.snapMismatch": "The snapshot did not fit — the maze is clean",
  // banner (render)
  "attempt.retryIn": "ATTEMPT FAILED — retry in {s} s",
  "attempt.n": "ATTEMPT {n}",
  "banner.newGame": "button / Space = new game",
  "banner.menu": "button / Space = menu",
  "banner.command": "COMMAND button = control the guards",
  // death banner (loop): "YOU DIED · by … · leaving in … s"
  "death.by": "by {by}",
  "death.leaving": "leaving in {s} s",
  "by.heroPowered": "P{n} on an energizer",
  "by.ghost": "a guard",
  "by.bomb": "P{n}'s bomb",
  "by.ownBomb": "your own bomb",
  // overlays of the fixed-north camera (desktop): a compass direction
  "queue.compass": "QUEUED: {dir}",
  "wall.compass": "WALL — PRESS AN ARROW",
  "dir.0": "NORTH",
  "dir.1": "EAST",
  "dir.2": "SOUTH",
  "dir.3": "WEST",
  // HUD
  "hud.score": "SCORE {score} · DOTS {pct}%",
  // owner 2026-12-08: the only line on top of the maze
  "hud.points": "SCORE {score}",
  // owner 2026-12-19: all my points, and what this maze has brought so far
  "wallet.hud": "MY POINTS {points}",
  "wallet.hudGain": "MY POINTS {points} +{gained}",
  "hud.hp": "HP {hp}/{max}",
  "hud.carry": "PACKAGE · take it to the goal",
  "hud.pack": "PACK · E / tap = next",
  // follow-up 2026-11-22: the selected timed slot (shield, speed) runs or
  // waits for the use button
  "hud.packOn": "ON",
  "hud.packOff": "OFF",
  // owner 2026-11-23: a watcher picks the player it follows
  "hud.watching": "WATCHING P{n} · ← → / E = other player",
  // owner 2026-12-06: the watcher's way back to the maze my hero was in
  "hud.heroBack": "BACK TO MY HERO",
  "wait.maze": "LOADING",   // owner 2026-12-09: a picked maze, until it shows
  "hud.towers": "TOWERS {k}/{n}",
  "hud.attemptFailed": "ATTEMPT {n} FAILED · retry in {s} s",
  "hud.solo": "SOLO · offline",
  // owner 2026-12-08: the event log, bottom-left of the maze (src/app/eventlog)
  "log.mazeTaken": "You took the maze",
  "log.mazeLost": "You lost a maze",
  "log.underAttack": "Your maze is under attack",
  "log.attackOver": "The attack on your maze is over",
  "log.died": "You died",
  "log.flagTaken": "You took a flag ({k}/{n})",
  "log.flagLost": "You lost a flag ({k}/{n})",
  "log.delivered": "Delivery complete: +{reward} points",
  // a HUD line moved into the log (src/adapters/hud-dom/hud-log.js): the text as it is
  "log.text": "{s}",
  "log.toggle": "Show or hide the log",
  "sound.on": "Sound on (click to mute)",
  "sound.off": "Sound off (click to turn on)",
  "log.dots": "Dots eaten: {pct}%",
};
