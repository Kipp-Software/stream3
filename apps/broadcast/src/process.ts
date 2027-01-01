import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Each worker shuts down its native child when the host's input pipe closes. */
export function mediaProcess(binary: string, args: string[], progress = false) {
  const worker = fileURLToPath(new URL("./media-worker.mjs", import.meta.url));
  const child = spawn(
    process.execPath,
    [worker, binary, progress ? "progress" : "quiet", ...args],
    {
      stdio: ["pipe", progress ? "pipe" : "ignore", "ignore"],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      windowsHide: true,
    },
  );
  let finished = false;
  const exited = new Promise<void>((resolve) => {
    const finish = () => {
      finished = true;
      resolve();
    };
    child.once("error", finish);
    child.once("exit", finish);
  });
  return {
    get alive() {
      return !finished;
    },
    output: child.stdout,
    async close() {
      child.stdin?.end();
      await exited;
    },
  };
}
