# Ghost control only where someone is (2026-12-13)

**Owner's words:** ghost control can only be used in your own mazes where there is someone (you, or invaders). Right now the control is always shown: you can pick your own empty maze, and then nothing can be done. Choice: hide the control (option 2), but the world map says why when the picked maze is empty.

**Rule:** a maze is *commandable* when it is mine AND (my hero is in it OR its square has attackers > 0).

- The COMMAND panel (and its button) is shown only for a commandable maze. Main loop: my hero in my own maze. Side: a picked maze that has attackers.
- On the world map, picking one of my mazes that is not commandable opens no side commander. The map shows a note: en "No one is in this maze — ghost control opens when someone comes in.", bg "В този лабиринт няма никой — управлението на духовете се включва, щом някой влезе." The note comes from a template in index.html and lang keys.
- The panel's auto-open (owner 2026-12-06) goes through the same rule: it opens only on a commandable maze.
- When an invader enters a picked maze (attackers goes from 0 to 1+), the note goes away and control becomes available. When the last attacker leaves and I am not there, the side commander closes and the note comes back.

**Approaches:** (1) the panel stays visible but disabled, with a reason; (2) the panel is hidden and the map says why. The owner picked 2.

**SOLID:** one pure predicate `commandable(code, {isMine, curCode, attackersOf})` in its own module. The panel, the map pick and auto-open consume it; none of them repeats the rule.
