import { PublicClientApplication } from "@azure/msal-node";
import { join } from "node:path";
import { homedir } from "node:os";
import { rm } from "node:fs/promises";
import { createCachePlugin } from "./token-store.js";

// Public client id of "Microsoft Graph Command Line Tools". Supports personal
// Outlook.com accounts with device code. Override with OUTLOOK_CLIENT_ID to use
// your own Entra app registration.
const DEFAULT_CLIENT_ID = "14d82eec-204b-4c2f-b7e8-296a70dab67e";
export const SCOPES = ["Mail.ReadWrite"];

export const CACHE_DIR =
  process.env.OUTLOOK_MCP_CACHE_DIR ?? join(process.env.APPDATA ?? join(homedir(), ".config"), "outlook-mail-mcp");
export const CACHE_FILE = join(CACHE_DIR, "token-cache.bin");

export function createAuth() {
  const app = new PublicClientApplication({
    auth: {
      clientId: process.env.OUTLOOK_CLIENT_ID ?? DEFAULT_CLIENT_ID,
      authority: `https://login.microsoftonline.com/${process.env.OUTLOOK_TENANT ?? "common"}`,
    },
    cache: { cachePlugin: createCachePlugin(CACHE_FILE) },
  });

  return {
    /** The signed-in account's username, read from the local cache only. */
    async account() {
      const [account] = await app.getTokenCache().getAllAccounts();
      return account?.username ?? null;
    },

    async getToken() {
      const [account] = await app.getTokenCache().getAllAccounts();
      if (!account) throw new Error("Not signed in to Outlook. Run `npm run login` in the outlook-mail-mcp folder.");
      try {
        const result = await app.acquireTokenSilent({ account, scopes: SCOPES });
        return result.accessToken;
      } catch (error) {
        throw new Error(`Outlook session expired (${error.message}). Run \`npm run login\` again.`);
      }
    },

    /** Device code sign-in. `onCode` receives { userCode, verificationUri, message }. */
    async login(onCode) {
      const result = await app.acquireTokenByDeviceCode({
        scopes: SCOPES,
        deviceCodeCallback: (response) => void onCode(response),
      });
      return result.account?.username;
    },

    async logout() {
      await rm(CACHE_FILE, { force: true });
    },
  };
}
