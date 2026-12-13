import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));

function run(args, env = {}) {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  return { code: result.status, out: result.stdout + result.stderr };
}

test("help lists the commands", () => {
  const { code, out } = run(["--help"]);
  assert.equal(code, 0);
  for (const cmd of ["login", "logout", "status", "serve", "connect", "client-config"]) assert.match(out, new RegExp(`\\b${cmd}\\b`));
});

test("unknown command fails with usage", () => {
  const { code, out } = run(["nope"]);
  assert.equal(code, 1);
  assert.match(out, /Unknown command: nope/);
});

test("connect requires a known client", () => {
  const { code, out } = run(["connect", "vscode"]);
  assert.equal(code, 1);
  assert.match(out, /bionic, claude or cursor/);
});

test("client-config bionic prints the values to enter", () => {
  const { code, out } = run(["client-config", "bionic"]);
  assert.equal(code, 0);
  assert.match(out, /Name:\s+Outlook Mail/);
  assert.ok(out.includes(process.execPath));
  assert.match(out, /outlook-mail-mcp[\\/]src[\\/]index\.js/);
});

test("client-config cursor prints a JSON snippet", () => {
  const { code, out } = run(["client-config", "cursor"]);
  assert.equal(code, 0);
  const snippet = JSON.parse(out.slice(out.indexOf("{")));
  assert.equal(snippet.mcpServers["outlook-mail"].command, process.execPath);
});

test("connect cursor writes the config and status reports not signed in", async () => {
  const home = await mkdtemp(join(tmpdir(), "omm-cli-"));
  try {
    await mkdir(join(home, ".cursor"));
    const env = { USERPROFILE: home, HOME: home, OUTLOOK_MCP_CACHE_DIR: join(home, "cache") };

    const connected = run(["connect", "cursor"], env);
    assert.equal(connected.code, 0, connected.out);
    assert.match(connected.out, /Added Outlook Mail to Cursor/);
    const config = JSON.parse(await readFile(join(home, ".cursor", "mcp.json"), "utf8"));
    assert.ok(config.mcpServers["outlook-mail"]);

    const status = run(["status"], env);
    assert.equal(status.code, 1);
    assert.match(status.out, /Not signed in/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
