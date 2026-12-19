import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
  assert.match(out, /unsloth/);
});

test("unknown command fails with usage", () => {
  const { code, out } = run(["nope"]);
  assert.equal(code, 1);
  assert.match(out, /Unknown command: nope/);
});

test("connect requires a known client", () => {
  const { code, out } = run(["connect", "vscode"]);
  assert.equal(code, 1);
  assert.match(out, /bionic, claude, cursor or unsloth/);
});

test("client-config bionic prints the values to enter", () => {
  const { code, out } = run(["client-config", "bionic"]);
  assert.equal(code, 0);
  assert.match(out, /Name:\s+Emacp/);
  assert.ok(out.includes(process.execPath));
  assert.match(out, /[\\/]src[\\/]index\.js/);
});

test("client-config cursor prints a JSON snippet", () => {
  const { code, out } = run(["client-config", "cursor"]);
  assert.equal(code, 0);
  const snippet = JSON.parse(out.slice(out.indexOf("{")));
  assert.equal(snippet.mcpServers["emacp"].command, process.execPath);
});

test("client-config unsloth prints the same JSON snippet", () => {
  const { code, out } = run(["client-config", "unsloth"]);
  assert.equal(code, 0);
  const snippet = JSON.parse(out.slice(out.indexOf("{")));
  assert.equal(snippet.mcpServers["emacp"].command, process.execPath);
});

test("connect unsloth writes the config and status shows it", async () => {
  const home = await mkdtemp(join(tmpdir(), "omm-unsloth-cli-"));
  try {
    await mkdir(join(home, ".unsloth"));
    const env = { USERPROFILE: home, HOME: home, EMACP_CACHE_DIR: join(home, "cache") };

    const connected = run(["connect", "unsloth"], env);
    assert.equal(connected.code, 0, connected.out);
    assert.match(connected.out, /Added Emacp to Unsloth Desktop/);
    const config = JSON.parse(await readFile(join(home, ".unsloth", "mcp_servers.json"), "utf8"));
    assert.equal(config.mcpServers["emacp"].command, process.execPath);

    const status = run(["status"], env);
    assert.match(status.out, /Unsloth Desktop: connected/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("connect cursor writes the config and status reports not signed in", async () => {
  const home = await mkdtemp(join(tmpdir(), "omm-cli-"));
  try {
    await mkdir(join(home, ".cursor"));
    const env = { USERPROFILE: home, HOME: home, EMACP_CACHE_DIR: join(home, "cache") };

    const connected = run(["connect", "cursor"], env);
    assert.equal(connected.code, 0, connected.out);
    assert.match(connected.out, /Added Emacp to Cursor/);
    const config = JSON.parse(await readFile(join(home, ".cursor", "mcp.json"), "utf8"));
    assert.ok(config.mcpServers["emacp"]);

    const status = run(["status"], env);
    assert.equal(status.code, 1);
    assert.match(status.out, /Not signed in/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("the token from the old outlook-mail-mcp folder is reused", async () => {
  const home = await mkdtemp(join(tmpdir(), "omm-legacy-"));
  try {
    const appData = join(home, "AppData");
    const legacy = join(appData, "outlook-mail-mcp", "token-cache.bin");
    await mkdir(join(legacy, ".."), { recursive: true });
    await writeFile(legacy, "legacy-encrypted-cache");
    const env = { USERPROFILE: home, HOME: home, APPDATA: appData, EMACP_CACHE_DIR: "" };

    run(["status"], env);

    assert.equal(await readFile(join(appData, "emacp", "token-cache.bin"), "utf8"), "legacy-encrypted-cache");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("logout also removes the old token so it is not migrated back", async () => {
  const home = await mkdtemp(join(tmpdir(), "omm-logout-"));
  try {
    const appData = join(home, "AppData");
    const legacy = join(appData, "outlook-mail-mcp", "token-cache.bin");
    await mkdir(join(legacy, ".."), { recursive: true });
    await writeFile(legacy, "legacy-encrypted-cache");
    const env = { USERPROFILE: home, HOME: home, APPDATA: appData, EMACP_CACHE_DIR: "" };

    const out = run(["logout"], env);

    assert.equal(out.code, 0, out.out);
    await assert.rejects(readFile(legacy));
    await assert.rejects(readFile(join(appData, "emacp", "token-cache.bin")));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
