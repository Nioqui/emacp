import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Encrypts or decrypts base64 data with Windows DPAPI (CurrentUser scope)
 * through Windows PowerShell, so the refresh token is never stored as plaintext.
 */
function dpapi(operation, base64Input) {
  const script = [
    "Add-Type -AssemblyName System.Security",
    "$in = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())",
    `$out = [Security.Cryptography.ProtectedData]::${operation}($in, $null, 'CurrentUser')`,
    "[Console]::Out.Write([Convert]::ToBase64String($out))",
  ].join("; ");
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(stdout.trim()) : reject(new Error(`DPAPI ${operation} failed: ${stderr.trim()}`)),
    );
    child.stdin.end(base64Input);
  });
}

async function protect(text) {
  if (process.platform !== "win32") return text;
  return dpapi("Protect", Buffer.from(text, "utf8").toString("base64"));
}

async function unprotect(stored) {
  if (process.platform !== "win32") return stored;
  return Buffer.from(await dpapi("Unprotect", stored), "base64").toString("utf8");
}

/** MSAL cache plugin that persists the token cache encrypted at `filePath`. */
export function createCachePlugin(filePath) {
  return {
    async beforeCacheAccess(context) {
      let stored;
      try {
        stored = await readFile(filePath, "utf8");
      } catch (error) {
        if (error.code === "ENOENT") return;
        throw error;
      }
      context.tokenCache.deserialize(await unprotect(stored));
    },
    async afterCacheAccess(context) {
      if (!context.cacheHasChanged) return;
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(filePath, await protect(context.tokenCache.serialize()), { mode: 0o600 });
    },
  };
}
