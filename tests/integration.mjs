import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fixtures } from "./fixtures.mjs";
const root = mkdtempSync(join(tmpdir(), "spreadsheet-host-"));
const workspace = join(root, "sample files");
try {
  fixtures(workspace);
  mkdirSync(join(root, "extensions"));
  const editor = process.env.EDITOR_BIN || "code";
  const args = [
    "--wait",
    "--disable-workspace-trust",
    "--disable-gpu",
    "--disable-telemetry",
    "--skip-welcome",
    "--skip-release-notes",
    `--user-data-dir=${join(root, "profile")}`,
    `--extensions-dir=${join(root, "extensions")}`,
    `--extensionDevelopmentPath=${resolve(".")}`,
    `--extensionTestsPath=${resolve("tests/host.cjs")}`,
    workspace,
  ];
  const virtual = process.platform === "linux" && !process.env.DISPLAY;
  const run = spawnSync(virtual ? "xvfb-run" : editor, virtual ? ["-a", editor, ...args] : args, {
    stdio: "inherit",
    timeout: 90000,
  });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`Extension host failed with status ${run.status}`);
  console.log(readFileSync(join(root, "results"), "utf8"));
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
}
