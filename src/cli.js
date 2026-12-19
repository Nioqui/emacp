#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CACHE_DIR, CACHE_FILE, createAuth } from "./auth.js";
import * as prompts from "@clack/prompts";
import {
  CLIENTS,
  ClientNotFound,
  DESCRIPTION,
  SERVER_KEY,
  SERVER_NAME,
  clientStatus,
  connect,
  isBionicRunning,
  serverEntry,
} from "./clients.js";
import { runSetup } from "./setup.js";
import { copyText, openUrl } from "./system.js";

const USAGE = `Usage: emacp <command>

Run without a command for the interactive setup.

Commands:
  setup                  interactive setup: sign in and connect apps from a menu
  login                  sign in to Outlook (device code), once
  logout                 delete the stored, encrypted token
  status                 show the signed-in account and connected clients
  serve                  run the MCP server over stdio (same as emacp-server)
  connect <client>       add the server to bionic, claude, cursor or unsloth (backs the config up first)
  client-config <client> print what to enter in bionic, claude, cursor or unsloth
  --version              print the version`;

const say = (text = "") => console.log(text);

function requireClient(args) {
  const client = args[0];
  if (!(client in CLIENTS)) {
    console.error(`error: choose a client: bionic, claude, cursor or unsloth${client ? ` (got "${client}")` : ""}`);
    return null;
  }
  return client;
}

const backupDir = join(CACHE_DIR, "backups");

const commands = {
  async setup() {
    await runSetup({
      ui: prompts,
      auth: createAuth(),
      clientStatus: () => clientStatus(),
      connectClient: (client) => connect(client, serverEntry(), { backupDir, isBionicRunning: async () => false }),
      isBionicRunning,
      openUrl,
      copyText,
    });
    return 0;
  },

  async login() {
    const username = await createAuth().login(({ message }) => say(message));
    say(`\nSigned in as ${username}. Token stored encrypted at ${CACHE_FILE}`);
    return 0;
  },

  async logout() {
    await createAuth().logout();
    say(`Signed out. Removed ${CACHE_FILE}`);
    return 0;
  },

  async status() {
    const username = await createAuth().account();
    say(username ? `Signed in as ${username}` : "Not signed in. Run: emacp login");
    const status = await clientStatus();
    for (const [client, name] of Object.entries(CLIENTS)) say(`${name}: ${status[client] ? "connected" : "not connected"}`);
    return username ? 0 : 1;
  },

  async serve() {
    await import("./index.js");
    return null; // keeps running until the client closes stdin
  },

  async connect(args) {
    const client = requireClient(args);
    if (!client) return 1;
    const name = CLIENTS[client];
    try {
      const outcome = await connect(client, serverEntry(), { backupDir });
      if (outcome.action === "unchanged") {
        say(`${SERVER_NAME} is already set up in ${name} (${outcome.path}).`);
        return 0;
      }
      say(`${outcome.action === "added" ? "Added" : "Updated"} ${SERVER_NAME} ${outcome.action === "added" ? "to" : "in"} ${name}: ${outcome.path}`);
      if (outcome.backup) say(`Backup of the previous file: ${outcome.backup}`);
      if (client === "unsloth") {
        say(`Import ${SERVER_KEY} in ${name} (Manage MCP servers > Import config) to load ${SERVER_NAME}.`);
      } else {
        say(`Restart ${name} (close it completely and open it again) to load ${SERVER_NAME}.`);
      }
      return 0;
    } catch (error) {
      console.error(`error: ${error.message}`);
      if (!(error instanceof ClientNotFound)) {
        say("Add it by hand with these values:");
        commands["client-config"]([client]);
      }
      return 1;
    }
  },

  "client-config"(args) {
    const client = requireClient(args);
    if (!client) return 1;
    const entry = serverEntry();
    if (client === "bionic") {
      say("LM Studio Bionic: add a stdio MCP server with these values");
      say(`  Name:                 ${SERVER_NAME}`);
      say(`  Description:          ${DESCRIPTION}`);
      say(`  Command:              ${entry.command}`);
      say(`  Arguments:            ${entry.args.join(" ")}`);
      say(`  Working directory:    ${entry.cwd}`);
      return 0;
    }
    const where = {
      claude: "Claude Desktop: Settings > Developer > Edit Config (claude_desktop_config.json)",
      cursor: "Cursor: ~/.cursor/mcp.json (all projects) or .cursor/mcp.json (one project)",
      unsloth: "Unsloth Desktop: ~/.unsloth/mcp_servers.json (then Manage MCP servers > Import config)",
    }[client];
    say(`Add this server to ${where}:`);
    say(JSON.stringify({ mcpServers: { [SERVER_KEY]: { command: entry.command, args: entry.args } } }, null, 2));
    return 0;
  },
};

const [command, ...args] = process.argv.slice(2);

if (!command && process.stdin.isTTY && process.stdout.isTTY) {
  process.exitCode = await commands.setup();
} else if (!command || command === "--help" || command === "-h" || command === "help") {
  say(USAGE);
} else if (command === "--version" || command === "-v") {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  say(pkg.version);
} else if (!Object.hasOwn(commands, command)) {
  console.error(`Unknown command: ${command}\n\n${USAGE}`);
  process.exitCode = 1;
} else {
  try {
    const code = await commands[command](args);
    if (code !== null) process.exitCode = code;
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  }
}
