import { test } from "node:test";
import assert from "node:assert/strict";
import { runSetup } from "../src/setup.js";

const CANCEL = Symbol("cancel");

/** Scripted terminal UI: answers come from a queue, everything shown is recorded. */
function fakeUi(answers) {
  const shown = [];
  const next = (kind, opts) => {
    shown.push({ kind, ...opts });
    if (!answers.length) throw new Error(`No scripted answer for ${kind}: ${opts.message}`);
    return answers.shift();
  };
  return {
    shown,
    text: () => shown.map((s) => [s.message, s.title, ...(s.options ?? []).map((o) => `${o.label} ${o.hint ?? ""}`)].join(" ")).join("\n"),
    intro: (message) => shown.push({ kind: "intro", message }),
    outro: (message) => shown.push({ kind: "outro", message }),
    cancel: (message) => shown.push({ kind: "cancel", message }),
    note: (message, title) => shown.push({ kind: "note", message, title }),
    log: Object.fromEntries(["info", "success", "warn", "error"].map((k) => [k, (message) => shown.push({ kind: k, message })])),
    select: async (opts) => next("select", opts),
    confirm: async (opts) => next("confirm", opts),
    spinner: () => ({
      start: (message) => shown.push({ kind: "spin", message }),
      stop: (message) => shown.push({ kind: "spin-stop", message }),
    }),
    isCancel: (value) => value === CANCEL,
  };
}

function fakeDeps(overrides = {}) {
  const calls = [];
  let account = null;
  const connected = { bionic: false, claude: false, cursor: false };
  return {
    calls,
    connected,
    auth: {
      account: async () => account,
      login: async (onCode) => {
        calls.push("login");
        onCode({ userCode: "ABCD-1234", verificationUri: "https://microsoft.com/devicelogin" });
        account = "me@outlook.com";
        return account;
      },
      logout: async () => {
        calls.push("logout");
        account = null;
      },
    },
    clientStatus: async () => ({ ...connected }),
    connectClient: async (client) => {
      calls.push(`connect:${client}`);
      connected[client] = true;
      return { action: "added", path: `/cfg/${client}.json`, backup: "/backups/x.json" };
    },
    isBionicRunning: async () => false,
    openUrl: async (url) => calls.push(`open:${url}`),
    copyText: async (text) => calls.push(`copy:${text}`),
    ...overrides,
  };
}

test("first run: signs in, connects Bionic, then exits", async () => {
  const ui = fakeUi(["login", "connect", "bionic", "exit"]);
  const deps = fakeDeps();

  await runSetup({ ui, ...deps });

  assert.deepEqual(deps.calls, ["login", "copy:ABCD-1234", "open:https://microsoft.com/devicelogin", "connect:bionic"]);
  const codeNote = ui.shown.find((s) => s.kind === "note" && s.message.includes("ABCD-1234"));
  assert.ok(codeNote, "the device code is shown in a box");
  assert.match(ui.text(), /Signed in as me@outlook.com/);
  assert.match(ui.text(), /Restart Bionic/);
  assert.equal(ui.shown.at(-1).kind, "outro");
});

test("the menu recommends the next step and shows status", async () => {
  const ui = fakeUi(["exit"]);
  await runSetup({ ui, ...fakeDeps() });

  const menu = ui.shown.find((s) => s.kind === "select");
  assert.equal(menu.initialValue, "login");
  assert.match(ui.text(), /Not signed in/);
  assert.match(ui.text(), /Bionic.*not connected/);
});

test("when signed in and connected, the menu offers sign out and defaults to exit", async () => {
  const deps = fakeDeps();
  await deps.auth.login(() => {});
  deps.connected.bionic = true;
  deps.calls.length = 0;
  const ui = fakeUi(["logout", true, "exit"]);

  await runSetup({ ui, ...deps });

  assert.equal(ui.shown.find((s) => s.kind === "select").initialValue, "exit");
  assert.deepEqual(deps.calls, ["logout"]);
});

test("connecting Bionic while it runs asks to close it and retries", async () => {
  let running = true;
  const deps = fakeDeps({
    isBionicRunning: async () => {
      const was = running;
      running = false;
      return was;
    },
  });
  const ui = fakeUi(["connect", "bionic", true, "exit"]);

  await runSetup({ ui, ...deps });

  assert.match(ui.text(), /Close Bionic/);
  assert.ok(deps.calls.includes("connect:bionic"));
});

test("a failed connect is shown and the menu continues", async () => {
  const deps = fakeDeps({
    connectClient: async () => {
      throw new Error("the config is in an unexpected format");
    },
  });
  const ui = fakeUi(["connect", "cursor", "exit"]);

  await runSetup({ ui, ...deps });

  assert.ok(ui.shown.some((s) => s.kind === "error" && /unexpected format/.test(s.message)));
  assert.equal(ui.shown.at(-1).kind, "outro");
});

test("Ctrl+C at the menu cancels cleanly", async () => {
  const ui = fakeUi([CANCEL]);
  await runSetup({ ui, ...fakeDeps() });
  assert.equal(ui.shown.at(-1).kind, "cancel");
});
