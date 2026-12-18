// src/config/own-turn.js — my hero's turn drawn from the press (src/app/own-turn.js). Drawing
// only: the world, the wire and the other seats never see these.
//   landTicks: ticks from a sent turn code to the world's view that shows it: the lockstep's
//     input delay D and the step itself (D + 1; test-b0/own-turn.test.mjs holds it to D)
//   slackTicks: ticks more the drawing keeps the turn before it gives the world's answer back
//     (a code that was lost, a hero that died: the hero is drawn where the world has it)
//   easeTicks: a hero drawn already past the junction when the key went down moves onto the
//     side passage over this many ticks of the drawing's clock, not in one frame
//   keep: turns kept at once (a quick second turn inside the side passage)
export const OWN_TURN = Object.freeze({ landTicks: 4, slackTicks: 1, easeTicks: 1.5, keep: 4 });
