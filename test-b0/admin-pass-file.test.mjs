// admin-pass-file.test.mjs — containers-login Task 13 (ruling 1): the relay
// reads its admin password from PAC_ADMIN_PASS_FILE (a Docker secret) when
// PAC_ADMIN_PASS is not set. A relay child on a free port, a throwaway
// password in a temp file; /debug answers 200 to it and 401 to a wrong one.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASS = "t13-throwaway";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pac-t13-"));
const passFile = path.join(dir, "admin_pass");
fs.writeFileSync(passFile, PASS + "\n");
const kids = [];
after(() => {
  for (const k of kids) k.kill("SIGKILL");
  fs.rmSync(dir, { recursive: true, force: true });
});

const freePort = () => new Promise((res) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});

async function startRelay(env) {
  const port = await freePort();
  const e = { ...process.env, PAC_PORT: String(port), ...env };
  for (const k of ["PAC_ADMIN_PASS", "PAC_DEBUG_OPEN", "PAC_DATA", "PAC_FIREBASE_PROJECT",
                   "PAC_FIREBASE_CREDENTIALS", "PAC_FIREBASE_WEB"]) delete e[k];
  const proc = spawn(process.execPath, ["net-server.js"], { cwd: ROOT, env: e, stdio: ["ignore", "pipe", "pipe"] });
  kids.push(proc);
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    proc.stdout.on("data", (b) => { if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); } });
  });
  return port;
}
const basic = (p) => ({ authorization: "Basic " + Buffer.from("admin:" + p).toString("base64") });

test("PAC_ADMIN_PASS_FILE gives the relay its admin password", async () => {
  const port = await startRelay({ PAC_ADMIN_PASS_FILE: passFile });
  const url = "http://127.0.0.1:" + port + "/debug";
  assert.equal((await fetch(url, { headers: basic(PASS) })).status, 200);
  assert.equal((await fetch(url, { headers: basic("wrong") })).status, 401);
  assert.equal((await fetch(url)).status, 401);
});
