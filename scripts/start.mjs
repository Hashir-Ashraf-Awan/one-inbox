import { spawn } from "node:child_process";

const executable = process.execPath;
const processes = [
  spawn(executable, ["dist/api/main.js"], { stdio: "inherit" }),
  spawn(executable, ["node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", process.env.PORT || "3000"], { stdio: "inherit" }),
];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of processes) if (child.exitCode === null) child.kill();
  process.exitCode = code;
}

for (const child of processes) {
  child.once("exit", (code) => stop(code ?? 1));
  child.once("error", (error) => { console.error(error.message); stop(1); });
}
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));
