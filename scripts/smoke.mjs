import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { OpenCodeApi } from "../out/opencode/api.js";
import { resolveBinary } from "../out/opencode/binary.js";
import { OpenCodeServer } from "../out/opencode/server.js";

const log = (line) => console.log(line);

async function main() {
  const resolved = process.env.OPENCODE_BIN
    ? { path: process.env.OPENCODE_BIN, source: "OPENCODE_BIN" }
    : await resolveBinary(undefined, log);

  if (!resolved) {
    console.error("No opencode CLI found. Set OPENCODE_BIN=/path/to/opencode.");
    process.exit(1);
  }

  const cwd = await mkdtemp(path.join(os.tmpdir(), "opencode-sidebar-"));
  const server = new OpenCodeServer({ binary: resolved.path, cwd, log });
  let sessionID;
  let api;

  try {
    const info = await server.start();
    assert.match(info.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(info.password.length > 0, "server password is printed");

    api = new OpenCodeApi(info);

    // Listing sessions initializes the server's project instance. Without it    // the model catalog is empty even when providers are configured.
    const sessionsBefore = await api.listSessions(cwd);
    assert.deepEqual(sessionsBefore, []);

    const models = await (async () => {
      let result = await api.listModels(cwd);
      for (const wait of [100, 300, 600, 1200]) {
        if (result.length) break;
        await new Promise((resolve) => setTimeout(resolve, wait));
        result = await api.listModels(cwd);
      }
      return result;
    })();
    const agents = await api.listAgents(cwd);
    console.log(`models: ${models.length}, agents: ${agents.length}`);

    const enabled = models.filter((model) => model.enabled);
    if (models.length > 0) {
      assert.ok(enabled.length > 0, "at least one model is enabled");
    }

    const session = await api.createSession(cwd, {
      title: "extension smoke test",
      model: enabled[0]
        ? { providerID: enabled[0].providerID, id: enabled[0].modelID }
        : undefined,
      agent: agents.find((agent) => agent.mode === "primary")?.id,
    });
    sessionID = session.id;
    assert.match(session.id, /^ses/);
    assert.equal(session.location.directory, cwd);
    console.log(`session: ${session.id}`);

    const sessions = await api.listSessions(cwd);
    assert.ok(sessions.some((item) => item.id === session.id));

    const messages = await api.listMessages(session.id);
    assert.ok(Array.isArray(messages));

    const pending = await api.listPendingPermissions(cwd);
    assert.ok(Array.isArray(pending));

    const active = await api.activeSessions();
    assert.equal(active[session.id], undefined);

    if (enabled[0]) {
      const model = { providerID: enabled[0].providerID, id: enabled[0].modelID };
      await api.switchModel(session.id, model);
      const refreshed = await api.getSession(session.id);
      assert.equal(refreshed.model?.providerID, model.providerID);
      assert.equal(refreshed.model?.id, model.id);
    }

    const primary = agents.find((agent) => agent.mode === "primary");
    if (primary) {
      await api.switchAgent(session.id, primary.id);
      const refreshed = await api.getSession(session.id);
      assert.equal(refreshed.agent, primary.id);
    }

    const interrupted = await api.interrupt(session.id);
    assert.equal(interrupted.interrupted, false);

    console.log("smoke test passed");
  } finally {
    if (sessionID && api) {
      try {
        await api.deleteSession(sessionID);
      } catch {
        // Best-effort cleanup.
      }
    }
    await server.stop();
    await rm(cwd, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
