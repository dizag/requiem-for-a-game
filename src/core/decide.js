// decide.js — the one place the JSON decision-row format is defined.
//
// A table is an ordered list of rows {"if": "<testName>", "do": "<actName>"}.
// A row without "if" always matches and must be the last row. The owner of a
// table passes its named tests and acts; compileTable checks every name once
// (at module load) and decide picks the first matching row.
// compileList is for order-only tables (priority, slot order).
//
// Pure: no DOM, no Math.random, no time. Knows nothing about ghosts.
"use strict";

const own = Object.prototype.hasOwnProperty;
const has = (fns, n) => typeof n === "string" && own.call(fns, n) && typeof fns[n] === "function";
const always = () => true;

// Each check: (rows, tests, acts) -> why|null; the first why wins.
// Rows are counted from 1 in messages.
const isRow = (row) => row !== null && typeof row === "object" && !Array.isArray(row);
const ROW_KEYS = ["if", "do"];

const TABLE_CHECKS = [
  (r) => Array.isArray(r) ? null : "rows must be a list",
  (r) => r.length > 0 ? null : "empty",
  (r) => {
    const i = r.findIndex((row) => !isRow(row));
    return i < 0 ? null : "row " + (i + 1) + " is not an object";
  },
  (r) => {
    const bad = r.flatMap((row) => Object.keys(row)).find((k) => !ROW_KEYS.includes(k));
    return bad === undefined ? null : "unknown key " + bad;
  },
  (r, t) => {
    const bad = r.find((row) => own.call(row, "if") && !has(t, row.if));
    return bad === undefined ? null : "unknown test " + bad.if;
  },
  (r, t, a) => {
    const bad = r.find((row) => !has(a, row.do));
    return bad === undefined ? null : "unknown act " + bad.do;
  },
  (r) => r.slice(0, -1).some((row) => !own.call(row, "if")) ? "a row without if before the end" : null,
  (r) => own.call(r[r.length - 1], "if") ? "the last row must have no if" : null,
];

const firstWhy = (checks, ...args) =>
  checks.reduce((why, check) => why ?? check(...args), null);

const refuse = (name, why) => { throw new Error(name + ": " + why); };

export function compileTable(name, rows, tests, acts) {
  const why = firstWhy(TABLE_CHECKS, rows, tests, acts);
  if (why !== null) refuse(name, why);
  return Object.freeze(rows.map((row) => Object.freeze({
    test: own.call(row, "if") ? tests[row.if] : always,
    act: acts[row.do],
  })));
}

// The last row always matches, so find never comes back empty.
export function decide(table, ctx) {
  return table.find((row) => row.test(ctx)).act(ctx);
}

// Each check: (list, allowed) -> why|null; the first why wins.
const LIST_CHECKS = [
  (l) => Array.isArray(l) ? null : "must be a list",
  (l, a) => {
    const bad = l.find((n) => !a.includes(n));
    return bad === undefined ? null : "unknown " + bad;
  },
  (l) => {
    const bad = l.find((n, i) => l.indexOf(n) !== i);
    return bad === undefined ? null : "duplicate " + bad;
  },
  (l, a) => {
    const bad = a.find((n) => !l.includes(n));
    return bad === undefined ? null : "missing " + bad;
  },
];

export function compileList(name, list, allowed) {
  const why = firstWhy(LIST_CHECKS, list, allowed);
  if (why !== null) refuse(name, why);
  return Object.freeze([...list]);
}
