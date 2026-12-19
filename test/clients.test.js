import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { clientStatus, configPath, connect, serverEntry } from "../src/clients.js";

const entry = { command: "C:\\node\\node.exe", args: ["C:\\pkg\\emacp\\src\\index.js"], cwd: "C:\\pkg\\emacp" };

async function withHome(fn) {
  const home = await mkdtemp(join(tmpdir(), "omm-home-"));
  try {
    await fn({ home, env: { USERPROFILE: home, HOME: home, APPDATA: join(home, "AppData", "Roaming") } });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

async function writeJson(path, data) {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, JSON.stringify(data, null, 2));
}

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

const andesito = {
  id: "3385d9c0",
  name: "Andesito",
  enabled: true,
  connection: { type: "stdio", command: "C:\\andesito-server.exe", args: [], env: { A: "1" } },
};

test("serverEntry points node at this package's server script", () => {
  const e = serverEntry();
  assert.equal(e.command, process.execPath);
  assert.ok(existsSync(e.args[0]), "the server script exists");
  assert.match(e.args[0].replaceAll("\\", "/"), /\/src\/index\.js$/);
});

test("connect bionic adds our server, keeps others and backs up first", async () => {
  await withHome(async ({ home, env }) => {
    const path = configPath("bionic", env);
    await writeJson(path, { servers: [andesito] });
    const backupDir = join(home, "backups");

    const outcome = await connect("bionic", entry, { env, backupDir, isBionicRunning: async () => false });

    assert.equal(outcome.action, "added");
    const data = await readJson(path);
    assert.deepEqual(data.servers[0], andesito);
    const ours = data.servers[1];
    assert.equal(ours.name, "Emacp");
    assert.equal(ours.enabled, true);
    assert.match(ours.id, /^[0-9a-f-]{36}$/);
    assert.deepEqual(ours.connection, { type: "stdio", command: entry.command, args: entry.args, cwd: entry.cwd, env: {}, timeoutMs: 120000 });
    const backups = await readdir(backupDir);
    assert.equal(backups.length, 1);
    assert.deepEqual(await readJson(join(backupDir, backups[0])), { servers: [andesito] });
  });
});

test("connect bionic updates our entry (also the old outlook-mail-mcp one) in place, keeping its id, env and enabled flag", async () => {
  await withHome(async ({ home, env }) => {
    const path = configPath("bionic", env);
    const old = {
      id: "keep-me",
      name: "Outlook Mail",
      enabled: false,
      connection: { type: "stdio", command: "C:\\old\\node.exe", args: ["D:\\old\\outlook-mail-mcp\\src\\index.js"], env: { EMACP_CLIENT_ID: "x" } },
    };
    await writeJson(path, { servers: [andesito, old] });

    const outcome = await connect("bionic", entry, { env, backupDir: join(home, "b"), isBionicRunning: async () => false });

    assert.equal(outcome.action, "updated");
    const { servers } = await readJson(path);
    assert.equal(servers.length, 2);
    assert.equal(servers[1].id, "keep-me");
    assert.equal(servers[1].enabled, false);
    assert.deepEqual(servers[1].connection.env, { EMACP_CLIENT_ID: "x" });
    assert.equal(servers[1].connection.command, entry.command);

    const again = await connect("bionic", entry, { env, backupDir: join(home, "b"), isBionicRunning: async () => false });
    assert.equal(again.action, "unchanged");
  });
});

test("connect bionic refuses while Bionic is running and writes nothing", async () => {
  await withHome(async ({ home, env }) => {
    const path = configPath("bionic", env);
    await writeJson(path, { servers: [] });
    await assert.rejects(
      connect("bionic", entry, { env, backupDir: join(home, "b"), isBionicRunning: async () => true }),
      /Close Bionic first/,
    );
    assert.deepEqual(await readJson(path), { servers: [] });
  });
});

test("connect bionic refuses an unexpected format and writes nothing", async () => {
  await withHome(async ({ home, env }) => {
    const path = configPath("bionic", env);
    await writeJson(path, { servers: { not: "a list" } });
    await assert.rejects(
      connect("bionic", entry, { env, backupDir: join(home, "b"), isBionicRunning: async () => false }),
      /unexpected format/,
    );
    assert.deepEqual(await readJson(path), { servers: { not: "a list" } });
  });
});

test("connect bionic fails when Bionic was never opened", async () => {
  await withHome(async ({ home, env }) => {
    await assert.rejects(
      connect("bionic", entry, { env, backupDir: join(home, "b"), isBionicRunning: async () => false }),
      /Bionic was not found/,
    );
  });
});

test("connect cursor creates mcpServers entry and keeps other servers", async () => {
  await withHome(async ({ home, env }) => {
    const path = configPath("cursor", env);
    await writeJson(path, { mcpServers: { other: { command: "x" } } });

    const outcome = await connect("cursor", entry, { env, backupDir: join(home, "b") });

    assert.equal(outcome.action, "added");
    assert.deepEqual(await readJson(path), {
      mcpServers: { other: { command: "x" }, "emacp": { command: entry.command, args: entry.args } },
    });
  });
});

test("connect claude creates the config file when the app folder exists", async () => {
  await withHome(async ({ home, env }) => {
    const path = configPath("claude", env);
    await mkdir(join(path, ".."), { recursive: true });

    const outcome = await connect("claude", entry, { env, backupDir: join(home, "b") });

    assert.equal(outcome.action, "added");
    assert.equal(outcome.backup, null);
    assert.deepEqual((await readJson(path)).mcpServers["emacp"], { command: entry.command, args: entry.args });
  });
});

test("connect unsloth writes the same parametrized mcpServers entry and keeps other servers", async () => {
  await withHome(async ({ home, env }) => {
    const path = configPath("unsloth", env);
    assert.equal(path, join(home, ".unsloth", "mcp_servers.json"));
    await writeJson(path, { mcpServers: { other: { command: "x" } } });

    const outcome = await connect("unsloth", entry, { env, backupDir: join(home, "b") });

    assert.equal(outcome.action, "added");
    assert.ok(outcome.backup);
    assert.deepEqual(await readJson(path), {
      mcpServers: { other: { command: "x" }, "emacp": { command: entry.command, args: entry.args } },
    });
    assert.equal((await clientStatus(env)).unsloth, true);
  });
});

test("connect cursor moves the old outlook-mail entry to emacp, keeping its env", async () => {
  await withHome(async ({ home, env }) => {
    const path = configPath("cursor", env);
    const old = { command: "C:\\node.exe", args: ["D:\\x\\outlook-mail-mcp\\src\\index.js"], env: { EMACP_TENANT: "consumers" } };
    await writeJson(path, { mcpServers: { other: { command: "x" }, "outlook-mail": old } });

    const outcome = await connect("cursor", entry, { env, backupDir: join(home, "b") });

    assert.equal(outcome.action, "updated");
    assert.deepEqual(await readJson(path), {
      mcpServers: { other: { command: "x" }, emacp: { command: entry.command, args: entry.args, env: { EMACP_TENANT: "consumers" } } },
    });
  });
});
