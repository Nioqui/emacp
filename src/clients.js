/**
 * Writes the emacp entry into an MCP client's config (`emacp connect`).
 *
 * Rules for every client: back the file up first, add or update only our entry and never
 * touch the user's other servers, and write nothing when the file is not in the expected format.
 * Bionic keeps its servers in an internal, undocumented file (ng-mcp.json); an update may change
 * its format, which is why an unexpected shape stops the command instead of being guessed at.
 * Unsloth Desktop does not watch a config file: its mcpServers file is the one imported from
 * Manage MCP servers > Import config.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

export const CLIENTS = { bionic: "Bionic", claude: "Claude Desktop", cursor: "Cursor", unsloth: "Unsloth Desktop" };
export const SERVER_NAME = "Emacp";
export const SERVER_KEY = "emacp";
// Key used before the rename to emacp; `connect` moves it to SERVER_KEY.
const LEGACY_SERVER_KEY = "outlook-mail";
export const DESCRIPTION = "Read, sort and clean up your Outlook mailbox: list, read, move to junk and delete emails.";
const TIMEOUT_MS = 120000;

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");

/** How MCP clients should launch this server: the current node running our server script. */
export function serverEntry() {
  return { command: process.execPath, args: [join(PACKAGE_ROOT, "src", "index.js")], cwd: PACKAGE_ROOT };
}

function userHome(env) {
  return (process.platform === "win32" ? env.USERPROFILE : env.HOME) || env.HOME || env.USERPROFILE || homedir();
}

export function configPath(client, env = process.env) {
  const home = userHome(env);
  if (client === "bionic") return join(home, ".lmstudio", "apps", "bionic", ".internal", "ng-mcp.json");
  if (client === "cursor") return join(home, ".cursor", "mcp.json");
  if (client === "unsloth") return join(home, ".unsloth", "mcp_servers.json");
  if (process.platform === "win32") return join(env.APPDATA || join(home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
  if (process.platform === "darwin") return join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
  return join(home, ".config", "Claude", "claude_desktop_config.json");
}

export function isBionicRunning() {
  if (process.platform !== "win32") return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile("tasklist", ["/FI", "IMAGENAME eq Bionic.exe", "/NH", "/FO", "CSV"], { windowsHide: true, timeout: 10000 }, (error, stdout) =>
      resolve(!error && stdout.toLowerCase().includes("bionic.exe")),
    );
  });
}

/** An entry is ours when it runs this package's server script. */
function isOurs(command, args) {
  const name = (command ?? "").replaceAll("\\", "/").split("/").pop().toLowerCase().replace(/\.(exe|cmd)$/, "");
  if (name === "emacp-server" || name === "outlook-mail-server") return true;
  const script = (Array.isArray(args) ? args[0] ?? "" : "").replaceAll("\\", "/").toLowerCase();
  return script.endsWith("/emacp/src/index.js") || script.endsWith("/outlook-mail-mcp/src/index.js");
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

function mergeBionic(data, entry) {
  if (!isObject(data) || !Array.isArray(data.servers) || !data.servers.every((s) => isObject(s) && isObject(s.connection ?? {}))) {
    throw new UnexpectedFormat('expected an object with a "servers" list of objects with a "connection" object');
  }
  const result = structuredClone(data);
  let ours = result.servers.find((s) => isOurs(s.connection?.command, s.connection?.args));
  if (!ours) {
    ours = { id: randomUUID(), name: SERVER_NAME, description: DESCRIPTION, enabled: true, connection: {} };
    result.servers.push(ours);
  }
  const previousEnv = ours.connection.env ?? {};
  if (!isObject(previousEnv)) throw new UnexpectedFormat("our existing entry has an unexpected shape");
  ours.name = SERVER_NAME;
  ours.description = DESCRIPTION;
  ours.connection = {
    ...ours.connection,
    type: "stdio",
    command: entry.command,
    args: entry.args,
    cwd: entry.cwd,
    env: previousEnv,
    timeoutMs: TIMEOUT_MS,
  };
  return result;
}

function mergeMcpServers(data, entry) {
  if (!isObject(data) || !isObject(data.mcpServers ?? {})) {
    throw new UnexpectedFormat('expected an object whose "mcpServers" is an object');
  }
  const result = structuredClone(data);
  result.mcpServers ??= {};
  const legacy = result.mcpServers[LEGACY_SERVER_KEY];
  if (isObject(legacy) && isOurs(legacy.command, legacy.args) && !(SERVER_KEY in result.mcpServers)) {
    result.mcpServers[SERVER_KEY] = legacy;
  }
  if (isObject(legacy) && isOurs(legacy.command, legacy.args)) delete result.mcpServers[LEGACY_SERVER_KEY];
  const previous = isObject(result.mcpServers[SERVER_KEY]) ? result.mcpServers[SERVER_KEY] : {};
  result.mcpServers[SERVER_KEY] = { ...previous, command: entry.command, args: entry.args };
  return result;
}

/** Whether each client's config already has our server. Unreadable configs count as not connected. */
export async function clientStatus(env = process.env) {
  const status = {};
  for (const client of Object.keys(CLIENTS)) {
    try {
      const data = JSON.parse((await readFile(configPath(client, env), "utf8")).replace(/^﻿/, ""));
      status[client] = wasOurs(client, data);
    } catch {
      status[client] = false;
    }
  }
  return status;
}

const wasOurs = (client, data) =>
  client === "bionic"
    ? data.servers.some((s) => isOurs(s.connection?.command, s.connection?.args))
    : isObject(data.mcpServers?.[SERVER_KEY]) || isObject(data.mcpServers?.[LEGACY_SERVER_KEY]);

async function exists(path) {
  return stat(path).then(() => true, () => false);
}

async function freeBackupPath(backupDir, client, fileName) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const taken = new Set(await readdir(backupDir).catch(() => []));
  let name = `${client}-${stamp}-${fileName}`;
  for (let n = 1; taken.has(name); n++) name = `${client}-${stamp}-${n}-${fileName}`; // never overwrite a backup
  return join(backupDir, name);
}

/**
 * Adds or updates our server in a client's config.
 * @returns {Promise<{ action: "added" | "updated" | "unchanged", path: string, backup: string | null }>}
 */
export async function connect(client, entry, { env = process.env, backupDir, isBionicRunning: running = isBionicRunning }) {
  const path = configPath(client, env);
  const name = CLIENTS[client];
  if (client === "bionic") {
    if (!(await exists(path))) throw new ClientNotFound(`${name} was not found (no ${path}). Open Bionic once, then try again.`);
    if (await running()) {
      throw new Error("Close Bionic first (it keeps its own copy of this file and may overwrite the change), then run this again.");
    }
  } else if (!(await exists(dirname(path)))) {
    throw new ClientNotFound(`${name} was not found (no ${dirname(path)}).`);
  }

  const existed = await exists(path);
  let data = {};
  if (existed) {
    const text = (await readFile(path, "utf8")).replace(/^﻿/, "");
    try {
      data = text.trim() ? JSON.parse(text) : {};
    } catch (error) {
      throw new UnexpectedFormat(`it is not valid JSON (${error.message})`);
    }
  }
  const merged = (client === "bionic" ? mergeBionic : mergeMcpServers)(data, entry);
  if (existed && isDeepStrictEqual(merged, data)) return { action: "unchanged", path, backup: null };

  let backup = null;
  if (existed) {
    await mkdir(backupDir, { recursive: true });
    backup = await freeBackupPath(backupDir, client, path.split(/[\\/]/).pop());
    await copyFile(path, backup);
  }
  const temporary = `${path}.emacp-tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return { action: existed && wasOurs(client, data) ? "updated" : "added", path, backup };
}

export class ClientNotFound extends Error {}
export class UnexpectedFormat extends Error {
  constructor(message) {
    super(`the config is in an unexpected format (${message}); nothing was changed`);
  }
}
