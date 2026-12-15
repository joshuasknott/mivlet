import { spawn } from "node:child_process";

// Only the debug native app opts into this handoff, after account teardown.
// Ordinary closes, failed builds and crashes must never request a restart.
export const ACCOUNT_RESTART_EXIT_CODE = 75;
export const ACCOUNT_RESTART_ENV = "MIVLET_DEV_ACCOUNT_RESTART";

export function startDevSession(command, args, options, onExit) {
  let child;
  let stopping = false;
  function launch() {
    child = spawn(command, args, {
      ...options,
      env: { ...options.env, [ACCOUNT_RESTART_ENV]: "1" },
    });
    child.once("error", (error) => {
      stopping = true;
      void onExit(1, null, error);
    });
    child.once("exit", (code, signal) => {
      if (!stopping && code === ACCOUNT_RESTART_EXIT_CODE && !signal) {
        launch();
      } else {
        stopping = true;
        void onExit(code, signal);
      }
    });
  }
  launch();
  return {
    stop(signal) {
      stopping = true;
      if (!child.killed) child.kill(signal);
    },
  };
}
