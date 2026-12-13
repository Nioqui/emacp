import { spawn } from "node:child_process";

function run(command, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: [input === undefined ? "ignore" : "pipe", "ignore", "ignore"] });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`))));
    if (input !== undefined) child.stdin.end(input);
  });
}

/** Opens an https URL in the default browser. */
export function openUrl(url) {
  if (!/^https:\/\/[^\s"]+$/.test(url)) return Promise.reject(new Error(`Refusing to open ${url}`));
  if (process.platform === "win32") return run("rundll32", ["url.dll,FileProtocolHandler", url]);
  return run(process.platform === "darwin" ? "open" : "xdg-open", [url]);
}

/** Copies text to the clipboard. */
export function copyText(text) {
  if (process.platform === "win32") return run("clip", [], text);
  if (process.platform === "darwin") return run("pbcopy", [], text);
  return run("xclip", ["-selection", "clipboard"], text);
}
