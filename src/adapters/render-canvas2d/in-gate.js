// src/adapters/render-canvas2d/in-gate.js — who is still inside a portal and
// so is not drawn. Pure reads of the View; false for all in a maze without
// portals.
const inside = (list, i) => !!list && list.includes(i);

export const shipInGate = (view, id) => inside(view.plugins?.gates?.ships, id);
export const guardInGate = (view, i) => inside(view.plugins?.gates?.guards, i);
