// index.js — makes `node --test test-b0/` work. Node 24 resolves a directory
// argument as a module (this file), not as a test glob, so this entry loads
// every *.test.mjs in the folder; node:test reports each of their tests.
"use strict";
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
(async () => {
  for (const f of fs.readdirSync(__dirname).filter(n => n.endsWith(".test.mjs")).sort())
    await import(pathToFileURL(path.join(__dirname, f)).href);
})().catch(e => { console.error(e); process.exitCode = 1; });
