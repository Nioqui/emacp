# emacp

Email MCP for small local models: lets LM Studio Bionic, Claude Desktop, Cursor or Unsloth Desktop triage an Outlook mailbox through Microsoft Graph.

Built for small models: eight tools, short ids (`m1`, `m2`, ...) instead of 150-character Graph ids, and compact one-line text output.

## Tools

| Tool | What it does |
| --- | --- |
| `list_emails` | Lists emails in `inbox`, `junk`, `deleted`, `sent`, `archive` or `drafts`. Filters: `unread_only`, `from`, `search`, `limit` (max 50), `skip`. |
| `read_email` | Reads one email as plain text (truncated to `max_chars`). |
| `top_senders` | Counts the most frequent senders, to spot newsletters and spam. |
| `delete_emails` | Moves emails to Deleted Items. It never deletes permanently. |
| `move_emails` | Moves emails to `junk`, `inbox` or `archive`. |
| `mark_read` | Marks emails as read or unread. |
| `draft_email` | Writes a new email and saves it in Drafts. |
| `draft_reply` | Writes a reply (or reply all) to an email and saves it in Drafts. |

Folder names accept any case (`Inbox` works like `inbox`), because small models often capitalize them.

Email content is returned marked as untrusted data, so the model is told not to follow instructions inside emails.

**emacp never sends email.** Drafts wait in your Drafts folder until you review and send them from Outlook. A model that reads untrusted email and can also send it could be tricked into leaking your mail; keeping the send button with you closes that door.

## Install

Requires Node.js 20 or newer.

```bash
npm install -g github:Nioqui/emacp
emacp
```

`emacp` with no command opens an interactive setup in the terminal:

```
┌   emacp · email for your local models
│
◇  Status ───────────────────────────╮
│  ✔ Account   you@outlook.com        │
│  ✔ Bionic          connected        │
│  · Claude Desktop  not connected    │
│  · Cursor          not connected    │
│  · Unsloth Desktop not connected    │
├─────────────────────────────────────╯
◆  What do you want to do?
│  ● Sign in again
│  ○ Connect to an app
│  ○ Sign out
│  ○ Exit
```

1. **Sign in to Outlook**: the code is shown, copied to your clipboard and your browser opens. Paste the code and sign in.
2. **Connect to an app**: pick Bionic, Claude Desktop, Cursor or Unsloth Desktop. Close Bionic first; the setup asks you to and lets you retry.
3. Restart the app. It starts the server by itself; there is nothing else to run. For Unsloth Desktop, import `~/.unsloth/mcp_servers.json` once from **Manage MCP servers > Import config** instead: Unsloth does not read that file on startup. Local commands must be enabled (the default while Remote/LAN access is off).

The menu always suggests the next step and shows the status again after each action.

## Using it

Ask your model in plain words, for example:

- "Who sends me the most email?" → `top_senders`
- "Show the emails from news@shop.com and move them to junk" → `list_emails` with `from`, then `move_emails`
- "Read m3" → `read_email`
- "Reply to m3 saying I can meet on Friday" → `draft_reply`, then open the link and send it from Outlook

Your app asks you to approve each tool call before it runs. Short ids (`m1`, `m2`, ...) last while the app keeps the server running; after a restart the model lists the emails again.

emacp cannot send email or delete permanently.

## Sign-in and token

`emacp login` prints a code and a URL. Open the URL, enter the code and sign in with your Outlook account. The token cache is stored in `%APPDATA%\emacp\token-cache.bin`, encrypted with Windows DPAPI (current user). On macOS and Linux it is a plain file readable only by your user. `emacp logout` deletes it.

## Commands

| Command | What it does |
| --- | --- |
| `emacp` / `emacp setup` | Interactive setup in the terminal. |
| `emacp login` / `logout` | Sign in once, or delete the stored token. |
| `emacp status` | Show the signed-in account and which clients are connected. |
| `emacp connect <bionic\|claude\|cursor\|unsloth>` | Add or update only this server in the client's config. Backs the file up to `%APPDATA%\emacp\backups` first and writes nothing if the format is unexpected. Refuses while Bionic is running. Unsloth writes `~/.unsloth/mcp_servers.json` for its **Import config** dialog. |
| `emacp client-config <client>` | Print the values to enter by hand. |
| `emacp serve` / `emacp-server` | Run the MCP server over stdio. |

## Upgrading from outlook-mail-mcp

The project was renamed. Uninstall the old package and install this one:

```bash
npm uninstall -g outlook-mail-mcp
npm install -g github:Nioqui/emacp
emacp connect bionic
```

Your sign-in is reused from `%APPDATA%\outlook-mail-mcp`, and `connect` updates the old entry instead of adding a second one. The old `OUTLOOK_*` variables are no longer read; rename them to `EMACP_*`.

## Try the setup without touching your config

Point the setup at a throwaway folder (PowerShell; close the window afterwards):

```powershell
$t = "$env:TEMP\emacp-test"
mkdir "$t\.lmstudio\apps\bionic\.internal", "$t\.cursor", "$t\AppData\Claude", "$t\.unsloth" -Force | Out-Null
'{"servers":[]}' | Set-Content "$t\.lmstudio\apps\bionic\.internal\ng-mcp.json"
$env:EMACP_CACHE_DIR = "$t\cache"; $env:USERPROFILE = $t; $env:APPDATA = "$t\AppData"
emacp
```

Signing in is still a real Microsoft sign-in, but the token stays in the test folder.

## Development

```bash
npm install
npm test
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `EMACP_CLIENT_ID` | Microsoft Graph Command Line Tools public client | Use your own Entra app registration (public client, device code enabled, `Mail.ReadWrite` delegated). |
| `EMACP_TENANT` | `common` | Use `consumers` for personal accounts only, or a tenant id. |
| `EMACP_CACHE_DIR` | `%APPDATA%\emacp` | Where the encrypted token cache lives. |

## License

MIT
