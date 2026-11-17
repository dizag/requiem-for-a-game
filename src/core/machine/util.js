// util.js — the small helpers the machine modules share.
"use strict";

export const DEFAULT = "default";
export const own = Object.prototype.hasOwnProperty;
export const isNode = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// node[key] for an own key of a plain object, otherwise undefined.
export const at = (node, key) => (isNode(node) && own.call(node, key) ? node[key] : undefined);
