import { CLIENTS } from "./clients.js";

/**
 * Interactive terminal setup: sign in and connect MCP clients from a menu.
 * Every side effect is injected so the flow can be tested with a scripted UI.
 */
export async function runSetup({ ui, auth, clientStatus, connectClient, isBionicRunning, openUrl, copyText }) {
  ui.intro(" emacp · email for your local models ");

  while (true) {
    const account = await auth.account();
    const status = await clientStatus();
    ui.note(statusText(account, status), "Status");

    const choice = await ui.select({
      message: "What do you want to do?",
      initialValue: !account ? "login" : !status.bionic ? "connect" : "exit",
      options: [
        account
          ? { value: "login", label: "Sign in again", hint: "use another account or refresh the session" }
          : { value: "login", label: "Sign in to Outlook", hint: "opens your browser" },
        { value: "connect", label: "Connect to an app", hint: "Bionic, Claude Desktop, Cursor or Unsloth Desktop" },
        ...(account ? [{ value: "logout", label: "Sign out", hint: "deletes the stored token" }] : []),
        { value: "exit", label: "Exit" },
      ],
    });
    if (ui.isCancel(choice)) return ui.cancel("Setup cancelled.");
    if (choice === "exit") break;

    try {
      if (choice === "login") await signIn({ ui, auth, openUrl, copyText });
      if (choice === "logout") await signOut({ ui, auth });
      if (choice === "connect") {
        const done = await connect({ ui, status, connectClient, isBionicRunning });
        if (done === "cancel") return ui.cancel("Setup cancelled.");
      }
    } catch (error) {
      ui.log.error(error.message);
    }
  }

  ui.outro("All set. Ask your model in Bionic to clean up your inbox.");
}

function statusText(account, status) {
  const lines = [account ? `✔ Account   ${account}` : "✖ Account   Not signed in"];
  for (const [client, name] of Object.entries(CLIENTS)) {
    lines.push(`${status[client] ? "✔" : "·"} ${name.padEnd(15)} ${status[client] ? "connected" : "not connected"}`);
  }
  return lines.join("\n");
}

async function signIn({ ui, auth, openUrl, copyText }) {
  const spin = ui.spinner();
  let spinning = false;
  try {
    const username = await auth.login(async ({ userCode, verificationUri }) => {
      ui.note(`Code: ${userCode}\n\nIt is copied to your clipboard.\nPaste it at ${verificationUri}\nand sign in with your Outlook account.`, "Sign in");
      await copyText(userCode).catch(() => {});
      await openUrl(verificationUri).catch(() => ui.log.info(`Open ${verificationUri} in your browser.`));
      spin.start("Waiting for you to sign in in the browser…");
      spinning = true;
    });
    spin.stop(`Signed in as ${username}`);
  } catch (error) {
    if (spinning) spin.stop("Sign-in did not finish.");
    throw error;
  }
}

async function signOut({ ui, auth }) {
  const sure = await ui.confirm({ message: "Sign out and delete the stored token?", initialValue: false });
  if (ui.isCancel(sure) || !sure) return;
  await auth.logout();
  ui.log.success("Signed out.");
}

async function connect({ ui, status, connectClient, isBionicRunning }) {
  const client = await ui.select({
    message: "Connect to which app?",
    options: Object.entries(CLIENTS).map(([value, label]) => ({
      value,
      label,
      hint: status[value] ? "already connected, will update" : undefined,
    })),
  });
  if (ui.isCancel(client)) return "cancel";

  if (client === "bionic") {
    while (await isBionicRunning()) {
      ui.log.warn("Close Bionic first: it keeps its own copy of its settings and would overwrite the change.");
      const retry = await ui.confirm({ message: "I closed Bionic. Try again?" });
      if (ui.isCancel(retry) || !retry) return "back";
    }
  }

  const outcome = await connectClient(client);
  const name = CLIENTS[client];
  if (outcome.action === "unchanged") {
    ui.log.info(`Already set up in ${name}.`);
    return "done";
  }
  ui.log.success(`${outcome.action === "added" ? "Added to" : "Updated in"} ${name}: ${outcome.path}`);
  if (outcome.backup) ui.log.info(`Backup of the previous file: ${outcome.backup}`);
  if (client === "unsloth") {
    ui.log.info(`Import emacp in ${name} (Manage MCP servers > Import config) to load it.`);
  } else {
    ui.log.info(`Restart ${name} (close it completely and open it again) to load emacp.`);
  }
  return "done";
}
