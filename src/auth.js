import { PublicClientApplication } from "@azure/msal-node";
import { join } from "node:path";
import { homedir } from "node:os";
import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import { createCachePlugin } from "./token-store.js";

// Public client id of "Microsoft Graph Command Line Tools". Supports personal
// Outlook.com accounts with device code. Override with EMACP_CLIENT_ID to use
// your own Entra app registration.
const DEFAULT_CLIENT_ID = "14d82eec-204b-4c2f-b7e8-296a70dab67e";
export const SCOPES = ["Mail.ReadWrite"];

const APP_DATA = process.env.APPDATA || join(homedir(), ".config");
export const CACHE_DIR = process.env.EMACP_CACHE_DIR || join(APP_DATA, "emacp");
export const CACHE_FILE = join(CACHE_DIR, "token-cache.bin");
// Where versions before the rename to emacp kept the token.
const LEGACY_CACHE_FILE = join(APP_DATA, "outlook-mail-mcp", "token-cache.bin");

const exists = (path) => stat(path).then(() => true, () => false);

/** Reuses the token of the old outlook-mail-mcp install, so nobody has to sign in again. */
async function migrateLegacyCache() {
  if (process.env.EMACP_CACHE_DIR || (await exists(CACHE_FILE)) || !(await exists(LEGACY_CACHE_FILE))) return;
  await mkdir(CACHE_DIR, { recursive: true });
  await copyFile(LEGACY_CACHE_FILE, CACHE_FILE);
}

export function createAuth() {
  const migrated = migrateLegacyCache().catch(() => {}); // a failed copy just means signing in again
  const ready = async () => {
    await migrated;
    return app;
  };
  const app = new PublicClientApplication({
    auth: {
      clientId: process.env.EMACP_CLIENT_ID || DEFAULT_CLIENT_ID,
      authority: `https://login.microsoftonline.com/${process.env.EMACP_TENANT || "common"}`,
    },
    cache: { cachePlugin: createCachePlugin(CACHE_FILE) },
  });

  return {
    /** The signed-in account's username, read from the local cache only. */
    async account() {
      const [account] = await (await ready()).getTokenCache().getAllAccounts();
      return account?.username ?? null;
    },

    async getToken() {
      const [account] = await (await ready()).getTokenCache().getAllAccounts();
      if (!account) throw new Error("Not signed in to Outlook. Run `emacp login`.");
      try {
        const result = await (await ready()).acquireTokenSilent({ account, scopes: SCOPES });
        return result.accessToken;
      } catch (error) {
        throw new Error(`Outlook session expired (${error.message}). Run \`emacp login\` again.`);
      }
    },

    /** Device code sign-in. `onCode` receives { userCode, verificationUri, message }. */
    async login(onCode) {
      const result = await (await ready()).acquireTokenByDeviceCode({
        scopes: SCOPES,
        deviceCodeCallback: (response) => void onCode(response),
      });
      return result.account?.username;
    },

    async logout() {
      await migrated;
      await rm(CACHE_FILE, { force: true });
      if (!process.env.EMACP_CACHE_DIR) await rm(LEGACY_CACHE_FILE, { force: true }); // or it would be migrated back
    },
  };
}
