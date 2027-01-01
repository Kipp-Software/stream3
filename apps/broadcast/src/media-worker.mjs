// A pipe from the host owns the native process lifetime, including host crashes.
// No stream URLs or native error output are logged by this supervisor.
import { spawn } from "node:child_process";
const [binary, progress, ...args] = process.argv.slice(2);
const child = spawn(binary, args, {
  stdio: ["ignore", progress === "progress" ? "pipe" : "ignore", "ignore"],
  windowsHide: true,
});
let stopping = false;
let timer;
function stop() {
  if (stopping) return;
  stopping = true;
  child.kill("SIGTERM");
  timer = setTimeout(() => child.kill("SIGKILL"), 2500);
}
child.stdout?.pipe(process.stdout);
child.once("error", () => process.exit(1));
child.once("exit", (code) => {
  clearTimeout(timer);
  process.exit(stopping ? 0 : (code ?? 1));
});
process.stdin.resume();
process.stdin.once("end", stop);
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
