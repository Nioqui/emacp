import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCachePlugin } from "../src/token-store.js";

function fakeContext(initial) {
  let data = initial;
  return {
    cacheHasChanged: true,
    tokenCache: {
      serialize: () => data,
      deserialize: (value) => {
        data = value;
      },
    },
    read: () => data,
  };
}

test("token cache is encrypted on disk and round-trips", { skip: process.platform !== "win32" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "omm-"));
  try {
    const file = join(dir, "cache.bin");
    const secret = '{"RefreshToken":{"x":"very-secret-refresh-token"}}';
    await createCachePlugin(file).afterCacheAccess(fakeContext(secret));

    const raw = await readFile(file);
    assert.ok(!raw.toString("utf8").includes("very-secret"), "cache must not be plaintext");

    const ctx = fakeContext("");
    await createCachePlugin(file).beforeCacheAccess(ctx);
    assert.equal(ctx.read(), secret);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("missing cache file leaves the cache empty", async () => {
  const ctx = fakeContext("");
  await createCachePlugin(join(tmpdir(), "omm-does-not-exist", "cache.bin")).beforeCacheAccess(ctx);
  assert.equal(ctx.read(), "");
});
