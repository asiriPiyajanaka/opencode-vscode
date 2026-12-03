import { ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import * as net from "node:net";
import { ServerInfo } from "./types";

export interface OpenCodeServerOptions {
  binary: string;
  cwd: string;
  extraArgs?: string[];
  log: (line: string) => void;
  onExit?: (code: number | null, signal: NodeJS.Signals | null) => void;
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const START_TIMEOUT_MS = 30_000;

function stripAnsi(value: string): string {
  return value.replace(ANSI, "");
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => {
        if (!port) reject(new Error("Could not allocate a local port"));
        else resolve(port);
      });
    });
  });
}

/**
 * Runs a private `opencode serve` process for one workspace. Keeping it private
 * avoids sharing auth state with the user's background service, and lets the
 * server die with the editor window.
 */
export class OpenCodeServer {
  private readonly options: OpenCodeServerOptions;
  private child: ChildProcessWithoutNullStreams | null = null;
  private info: ServerInfo | null = null;
  private starting: Promise<ServerInfo> | null = null;
  private stopping = false;

  constructor(options: OpenCodeServerOptions) {
    this.options = options;
  }

  get serverInfo(): ServerInfo | null {
    return this.info;
  }

  async start(): Promise<ServerInfo> {
    if (this.info) return this.info;
    if (this.starting) return this.starting;
    this.starting = this.doStart().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async doStart(): Promise<ServerInfo> {
    const port = await freePort();
    const args = [
      "serve",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
      ...(this.options.extraArgs ?? []),
    ];

    this.options.log(`$ ${this.options.binary} ${args.join(" ")}`);
    this.options.log(`  cwd: ${this.options.cwd}`);

    const child = spawn(this.options.binary, args, {
      cwd: this.options.cwd,
      env: {
        ...process.env,
        NO_COLOR: "1",
        FORCE_COLOR: "0",
        TERM: "dumb",
      },
    });
    this.child = child;
    this.stopping = false;

    return new Promise<ServerInfo>((resolve, reject) => {
      let baseUrl: string | undefined;
      let password: string | undefined;
      let settled = false;
      let buffer = "";

      const timer = setTimeout(() => {
        fail(
          new Error(
            `Timed out after ${START_TIMEOUT_MS / 1000}s waiting for opencode serve to start.`,
          ),
        );
      }, START_TIMEOUT_MS);

      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.info = null;
        child.kill("SIGTERM");
        reject(error);
      };

      const succeedIfReady = () => {
        if (settled || !baseUrl || password === undefined) return;
        settled = true;
        clearTimeout(timer);
        this.info = { baseUrl, password };
        this.options.log(`OpenCode server ready at ${baseUrl}`);
        resolve(this.info);
      };

      const handleLine = (rawLine: string) => {
        const line = stripAnsi(rawLine).trimEnd();
        if (!line) return;
        this.options.log(`[server] ${line}`);

        const urlMatch = /server listening on\s+(https?:\/\/\S+)/i.exec(line);
        if (urlMatch) {
          baseUrl = urlMatch[1];
          succeedIfReady();
          return;
        }

        const passwordMatch = /server password\s+(.+)$/i.exec(line);
        if (passwordMatch) {
          password = passwordMatch[1].trim();
          succeedIfReady();
        }
      };

      const onData = (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          handleLine(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
        }
      };

      child.stdout.on("data", onData);
      child.stderr.on("data", onData);

      child.on("error", (error) => {
        fail(
          error.message.includes("ENOENT")
            ? new Error(`OpenCode CLI not found at ${this.options.binary}`)
            : error,
        );
      });

      child.on("exit", (code, signal) => {
        this.child = null;
        this.info = null;
        if (!settled) {
          fail(
            new Error(
              `opencode serve exited before it was ready (code ${code ?? "null"}${
                signal ? `, signal ${signal}` : ""
              }).`,
            ),
          );
        } else if (!this.stopping) {
          this.options.log(`opencode serve exited (code ${code ?? "null"})`);
          this.options.onExit?.(code, signal);
        }
      });
    });
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    this.info = null;
    if (!child) return;

    this.stopping = true;
    await new Promise<void>((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        resolve();
      };

      child.once("exit", done);
      child.kill("SIGTERM");

      setTimeout(() => {
        if (finished) return;
        child.kill("SIGKILL");
        setTimeout(done, 500);
      }, 3000).unref();
    });
  }
}
