import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import {
  startDevSession,
  ACCOUNT_RESTART_EXIT_CODE,
  ACCOUNT_RESTART_ENV,
} from "./dev-session.mjs";

test(
  "an explicit account handoff starts a fresh process; an ordinary close stops",
  { timeout: 15000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "mivlet-dev-session-"));
    const record = join(root, "launches.json");
    try {
      const result = await new Promise((resolve) => {
        startDevSession(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `
        import {existsSync, readFileSync, writeFileSync} from 'node:fs';
        const record = process.argv[1];
        const launches = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : [];
        if (process.env.${ACCOUNT_RESTART_ENV} !== '1') process.exit(2);
        launches.push({pid:process.pid, parent:process.ppid});
        writeFileSync(record, JSON.stringify(launches));
        process.exit(launches.length < 3 ? ${ACCOUNT_RESTART_EXIT_CODE} : 0);
      `,
            record,
          ],
          { env: process.env, stdio: "ignore", windowsHide: true },
          (code, signal, error) => resolve({ code, signal, error }),
        );
      });
      assert.deepEqual(result, { code: 0, signal: null, error: undefined });
      const launches = JSON.parse(await readFile(record, "utf8"));
      assert.equal(launches.length, 3);
      assert.equal(new Set(launches.map(({ pid }) => pid)).size, 3);
      assert.ok(launches.every(({ parent }) => parent === process.pid));
    } finally {
      assert.equal(dirname(root), tmpdir());
      assert.ok(basename(root).startsWith("mivlet-dev-session-"));
      await rm(root, { recursive: true, force: true });
    }
  },
);

test("a failed build or native crash is reported without a relaunch loop", async () => {
  const code = await new Promise((resolve) =>
    startDevSession(
      process.execPath,
      ["-e", "process.exit(1)"],
      { env: process.env, stdio: "ignore", windowsHide: true },
      resolve,
    ),
  );
  assert.equal(code, 1);
});

test("a missing launcher reports a useful failure", async () => {
  const result = await new Promise((resolve) =>
    startDevSession(
      "mivlet-missing-cli-executable",
      [],
      { env: process.env, stdio: "ignore", windowsHide: true },
      (code, signal, error) => resolve({ code, error }),
    ),
  );
  assert.equal(result.code, 1);
  assert.match(result.error.message, /ENOENT/);
});
