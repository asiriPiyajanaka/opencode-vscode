import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";

const source = await readFile(new URL("../media/main.js", import.meta.url), "utf8");
const posted = [];
const errors = [];

const virtualConsole = new VirtualConsole();
virtualConsole.on("jsdomError", (error) => {
  errors.push(error.stack || error.message);
});
virtualConsole.on("error", (...args) => {
  errors.push(args.map(String).join(" "));
});

const dom = new JSDOM(
  `<!DOCTYPE html><html><head></head><body><div id="root"></div></body></html>`,
  {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    url: "https://opencode.test/",
    virtualConsole,
    beforeParse(window) {
      window.acquireVsCodeApi = () => ({
        postMessage: (message) => posted.push(message),
        getState: () => undefined,
        setState: () => undefined,
      });
      window.addEventListener("error", (event) => {
        errors.push(event.error?.stack || event.message);
      });
    },
  },
);

const script = dom.window.document.createElement("script");
script.textContent = source;
dom.window.document.body.append(script);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
await wait(20);

assert.equal(posted[0]?.type, "ready", "webview announces it is ready");
assert.ok(
  dom.window.document.querySelector(".js-messages"),
  "app shell renders before the first state arrives",
);

const now = Date.now();
const state = {
  ready: true,
  serverState: "ready",
  root: "/repo",
  cwdName: "repo",
  busy: false,
  status: "Ready",
  session: { id: "ses_1", title: "Fix the parser", model: "Big Pickle" },
  sessions: [
    { id: "ses_1", title: "Fix the parser", updated: now - 60_000 },
    { id: "ses_2", title: "Write tests", updated: now - 3_600_000 },
  ],
  models: [
    { key: "opencode/big-pickle", name: "Big Pickle", providerID: "opencode", id: "big-pickle" },
    {
      key: "opencode/deepseek",
      name: "DeepSeek",
      providerID: "opencode",
      id: "deepseek",
    },
  ],
  agents: [
    { id: "build", name: "Build" },
    { id: "plan", name: "Plan" },
  ],
  selectedModel: "opencode/big-pickle",
  selectedAgent: "build",
  messages: [
    {
      id: "msg_user",
      role: "user",
      time: now - 5_000,
      text: "Fix the **parser** in src/parse.ts",
      files: ["parse.ts"],
    },
    {
      id: "msg_assistant",
      role: "assistant",
      time: now - 4_000,
      parts: [
        { kind: "reasoning", text: "Look at the tokenizer first." },
        {
          kind: "text",
          text: "**Found it.** The tokenizer drops the last byte.\n\n```ts\nconst x = 1;\n```\n\n- step one\n- step two",
        },
        {
          kind: "tool",
          id: "tool_1",
          name: "bash",
          status: "completed",
          input: '{\n  "command": "npm test"\n}',
          output: "18 passing",
        },
      ],
      model: "Big Pickle",
      tokens: 1234,
      cost: 0.0042,
      files: ["src/parse.ts"],
    },
    {
      id: "notice_1",
      role: "notice",
      time: now - 2_000,
      text: "Run interrupted.",
    },
  ],
  stream: null,
  permissions: [
    {
      id: "per_1",
      sessionID: "ses_1",
      action: "bash",
      resources: ["rm -rf build"],
      message: "Run the cleanup command?",
    },
  ],
  hasModels: true,
  showReasoning: true,
};

dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data: { type: "state", state } }));
await wait(40);

const document = dom.window.document;
const text = (selector) => document.querySelector(selector)?.textContent ?? "";

assert.equal(text(".js-title"), "Fix the parser");
assert.match(text(".js-sub"), /repo · Ready/);
assert.equal(text(".msg.user .user-text"), "Fix the **parser** in src/parse.ts");
assert.equal(text(".msg.user .file-chip"), "parse.ts");
assert.ok(document.querySelector(".msg.assistant .md strong"), "markdown bold is rendered");
assert.ok(document.querySelector(".msg.assistant .code-block code"), "fenced code is rendered");
assert.ok(document.querySelectorAll(".msg.assistant .md li").length >= 2, "lists render");
assert.equal(text(".tool .tool-name"), "bash");
assert.match(text(".tool .tool-status"), /done/);
assert.ok(text(".tool .tool-body").includes("18 passing"), "tool output renders");
assert.equal(document.querySelectorAll(".reasoning").length, 1);
assert.equal(text(".permission .permission-title"), "Permission required: bash");
assert.equal(text(".notice-line"), "Run interrupted.");

const modelOptions = [...document.querySelectorAll(".js-model option")].map(
  (option) => option.value,
);
assert.deepEqual(modelOptions, ["opencode/big-pickle", "opencode/deepseek"]);
assert.equal(document.querySelector(".js-model").value, "opencode/big-pickle");

assert.ok(document.querySelector(".js-send").disabled, "send disabled with empty draft");

// Permission buttons post the decision back to the extension.
const allow = [...document.querySelectorAll(".permission button")].find(
  (button) => button.textContent === "Allow once",
);
allow.click();
const reply = posted.find((message) => message.type === "permissionReply");
const plain = (value) => JSON.parse(JSON.stringify(value));
assert.deepEqual(plain(reply), {
  type: "permissionReply",
  sessionID: "ses_1",
  requestID: "per_1",
  decision: "once",
});

// Typing enables send and posts the draft with attachments.
const input = document.querySelector(".js-input");
input.value = "hello";
input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
await wait(10);
assert.equal(document.querySelector(".js-send").disabled, false);
document.querySelector(".js-send").click();
const sent = posted.find((message) => message.type === "send");
assert.deepEqual(plain(sent), { type: "send", text: "hello", attachments: [] });

// History overlay lists sessions and filters.
document.querySelector(".js-history").click();
await wait(10);
assert.equal(document.querySelector(".js-overlay").hidden, false);
assert.equal(document.querySelectorAll(".js-session-list .session-row").length, 2);
const search = document.querySelector(".js-search");
search.value = "tests";
search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
await wait(10);
assert.equal(document.querySelectorAll(".js-session-list .session-row").length, 1);
assert.equal(text(".js-session-list .session-title"), "Write tests");
document.querySelector(".js-close").click();
await wait(10);
assert.equal(document.querySelector(".js-overlay").hidden, true);

// Streaming state renders deltas and the stop button.
const streaming = {
  ...state,
  busy: true,
  status: "Working…",
  permissions: [],
  stream: {
    id: "stream_1",
    role: "assistant",
    time: now,
    parts: [{ kind: "text", text: "Working on" }],
    streaming: true,
  },
};
dom.window.dispatchEvent(
  new dom.window.MessageEvent("message", { data: { type: "state", state: streaming } }),
);
await wait(40);
assert.equal(text(".msg.assistant.streaming .md"), "Working on");
assert.equal(document.querySelector(".js-send").title, "Stop");

// Offline state offers a retry instead of a composer-only dead end.
const offline = {
  ...state,
  ready: false,
  serverState: "error",
  error: "The OpenCode server stopped unexpectedly.",
  messages: [],
  permissions: [],
  session: undefined,
};
dom.window.dispatchEvent(
  new dom.window.MessageEvent("message", { data: { type: "state", state: offline } }),
);
await wait(40);
assert.match(text(".center-state .center-title"), /offline/i);
assert.ok(text(".center-state").includes("stopped unexpectedly"));

assert.deepEqual(errors, [], "no script errors while rendering");
console.log("webview render test passed");
