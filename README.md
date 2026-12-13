# outlook-mail-mcp

Local MCP server that lets small local models (LM Studio / Bionic) triage an Outlook mailbox through Microsoft Graph.

Built for small models: six tools, short ids (`m1`, `m2`, ...) instead of 150-character Graph ids, and compact one-line text output.

## Tools

| Tool | What it does |
| --- | --- |
| `list_emails` | Lists emails in `inbox`, `junk`, `deleted`, `sent`, `archive` or `drafts`. Filters: `unread_only`, `from`, `search`, `limit` (max 50), `skip`. |
| `read_email` | Reads one email as plain text (truncated to `max_chars`). |
| `top_senders` | Counts the most frequent senders, to spot newsletters and spam. |
| `delete_emails` | Moves emails to Deleted Items. It never deletes permanently. |
| `move_emails` | Moves emails to `junk`, `inbox` or `archive`. |
| `mark_read` | Marks emails as read or unread. |

Email content is returned marked as untrusted data, so the model is told not to follow instructions inside emails.

## Install

Requires Node.js 20 or newer.

```bash
npm install -g github:Nioqui/outlook-mail-mcp
outlook-mail
```

`outlook-mail` with no command opens an interactive setup: sign in to Outlook and connect Bionic, Claude Desktop or Cursor from a menu. Close Bionic before connecting it.

`outlook-mail login` prints a code and a URL. Open the URL, enter the code and sign in with your Outlook account. The token cache is stored in `%APPDATA%\outlook-mail-mcp\token-cache.bin`, encrypted with Windows DPAPI (current user). On macOS and Linux it is a plain file readable only by your user. `outlook-mail logout` deletes it.

## Commands

| Command | What it does |
| --- | --- |
| `outlook-mail` / `outlook-mail setup` | Interactive setup in the terminal. |
| `outlook-mail login` / `logout` | Sign in once, or delete the stored token. |
| `outlook-mail status` | Show the signed-in account and which clients are connected. |
| `outlook-mail connect <bionic\|claude\|cursor>` | Add or update only this server in the client's config. Backs the file up to `%APPDATA%\outlook-mail-mcp\backups` first and writes nothing if the format is unexpected. Refuses while Bionic is running. |
| `outlook-mail client-config <client>` | Print the values to enter by hand. |
| `outlook-mail serve` / `outlook-mail-server` | Run the MCP server over stdio. |

## Development

```bash
npm install
npm test
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `OUTLOOK_CLIENT_ID` | Microsoft Graph Command Line Tools public client | Use your own Entra app registration (public client, device code enabled, `Mail.ReadWrite` delegated). |
| `OUTLOOK_TENANT` | `common` | Use `consumers` for personal accounts only, or a tenant id. |
| `OUTLOOK_MCP_CACHE_DIR` | `%APPDATA%\outlook-mail-mcp` | Where the encrypted token cache lives. |

## License

MIT
