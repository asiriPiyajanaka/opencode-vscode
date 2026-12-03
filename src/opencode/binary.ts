import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import * as os from "node:os";
import * as path from "node:path";

export interface BinaryInfo {
  path: string;
  source: string;
}

function expandHome(value: string): string {
  if (value === "~") return os.homedir();
  if (value.startsWith("~/")) return path.join(os.homedir(), value.slice(2));
  return value;
}

async function isExecutable(candidate: string): Promise<boolean> {
  try {
    const info = await stat(candidate);
    if (!info.isFile()) return false;
    await access(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function run(command: string, args: string[], timeout = 4000): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout, env: process.env }, (error, stdout) => {
      if (error) {
        resolve(undefined);
        return;
      }
      const value = stdout.trim().split(/\r?\n/).filter(Boolean).pop();
      resolve(value);
    });
  });
}

const CANDIDATES = [
  path.join(os.homedir(), ".opencode", "bin", "opencode"),
  path.join(os.homedir(), ".opencode", "bin", "opencode-cli"),
  "/opt/homebrew/bin/opencode",
  "/usr/local/bin/opencode",
  path.join(os.homedir(), ".local", "bin", "opencode"),
  path.join(os.homedir(), ".bun", "bin", "opencode"),
  "/usr/bin/opencode",
  // The macOS desktop app bundles the same CLI.
  "/Applications/OpenCode.app/Contents/Resources/opencode-cli",
  path.join(
    os.homedir(),
    "Applications",
    "OpenCode.app",
    "Contents",
    "Resources",
    "opencode-cli",
  ),
];

/**
 * Finds the OpenCode CLI. GUI-launched editors often have a smaller PATH than a
 * login shell, so fall back to asking the user's shell as well.
 */
export async function resolveBinary(
  configured: string | undefined,
  log: (line: string) => void,
): Promise<BinaryInfo | undefined> {
  if (configured && configured.trim()) {
    const candidate = expandHome(configured.trim());
    if (await isExecutable(candidate)) {
      return { path: candidate, source: "opencode.binaryPath" };
    }
    throw new Error(
      `Configured opencode.binaryPath is not an executable: ${candidate}`,
    );
  }

  for (const candidate of CANDIDATES) {
    if (await isExecutable(candidate)) {
      return { path: candidate, source: candidate };
    }
  }

  const which = await run("which", ["opencode"]);
  if (which && (await isExecutable(which))) {
    return { path: which, source: "PATH" };
  }

  const whichCli = await run("which", ["opencode-cli"]);
  if (whichCli && (await isExecutable(whichCli))) {
    return { path: whichCli, source: "PATH" };
  }

  const shell = process.platform === "win32" ? undefined : process.env.SHELL || "/bin/zsh";
  if (shell) {
    log(`Searching for opencode through ${shell}`);
    const found = await run(shell, [
      "-lc",
      "command -v opencode || command -v opencode-cli",
    ]);
    if (found && (await isExecutable(found))) {
      return { path: found, source: "login shell" };
    }
  }

  return undefined;
}
