// @ts-check
const vscode = acquireVsCodeApi();

const icons = {
  plus: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 2.5a.75.75 0 0 1 .75.75v4h4a.75.75 0 0 1 0 1.5h-4v4a.75.75 0 0 1-1.5 0v-4h-4a.75.75 0 0 1 0-1.5h4v-4A.75.75 0 0 1 8 2.5Z"/></svg>',
  history:
    '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 1.5a6.5 6.5 0 1 1-6.13 4.32.75.75 0 1 1 1.4.54A5 5 0 1 0 4.6 4.35l1.06 1.06a.5.5 0 0 1-.35.85H2.25a.5.5 0 0 1-.5-.5V2.7a.5.5 0 0 1 .85-.35l1.06 1.06A6.47 6.47 0 0 1 8 1.5Zm.75 3a.75.75 0 0 0-1.5 0v3.5c0 .2.08.39.22.53l2 2a.75.75 0 0 0 1.06-1.06l-1.78-1.78V4.5Z"/></svg>',
  send: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M2.1 2.3a.75.75 0 0 1 .9-.35l11 4.25a.75.75 0 0 1 0 1.4l-11 4.25a.75.75 0 0 1-.98-.94L3.6 8 2.02 3.24a.75.75 0 0 1 .08-.94Zm2.94 6.45-1.1 3.3L12.3 8 3.94 3.95l1.1 3.3h4.21a.75.75 0 0 1 0 1.5H5.04Z"/></svg>',
  stop: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.2" fill="currentColor"/></svg>',
  close: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M4.28 3.22a.75.75 0 0 0-1.06 1.06L6.94 8l-3.72 3.72a.75.75 0 1 0 1.06 1.06L8 9.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L9.06 8l3.72-3.72a.75.75 0 0 0-1.06-1.06L8 6.94 4.28 3.22Z"/></svg>',
  paperclip:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M11.28 2.22a3.25 3.25 0 0 1 4.6 4.6l-6.9 6.9a2.25 2.25 0 0 1-3.18-3.18l6.2-6.2a.75.75 0 0 1 1.06 1.06l-6.2 6.2a.75.75 0 1 0 1.06 1.06l6.9-6.9a1.75 1.75 0 0 0-2.48-2.48l-6.9 6.9a3.25 3.25 0 0 0 4.6 4.6l5.2-5.2a.75.75 0 0 1 1.06 1.06l-5.2 5.2a4.75 4.75 0 0 1-6.72-6.72l6.9-6.9Z"/></svg>',
};

const root = document.getElementById("root");
root.innerHTML = `
<div class="app">
  <header class="topbar">
    <button class="icon-btn js-new" title="New chat" aria-label="New chat">${icons.plus}</button>
    <div class="titles">
      <div class="title js-title">OpenCode</div>
      <div class="subtitle"><span class="status-dot js-dot"></span><span class="js-sub">Starting…</span></div>
    </div>
    <button class="icon-btn js-history" title="Chat history" aria-label="Chat history">${icons.history}</button>
  </header>
  <div class="controls">
    <label class="select-wrap"><span>Model</span><select class="js-model"></select></label>
    <label class="select-wrap"><span>Agent</span><select class="js-agent"></select></label>
  </div>
  <div class="banner error js-error" hidden>
    <div class="banner-text js-error-text"></div>
    <div class="banner-actions">
      <button class="link-btn js-error-retry" hidden>Retry</button>
      <button class="link-btn js-error-logs">Logs</button>
      <button class="icon-btn small js-error-close" title="Dismiss">${icons.close}</button>
    </div>
  </div>
  <div class="banner warn js-retry" hidden></div>
  <main class="messages js-messages"></main>
  <footer class="composer">
    <div class="attachments js-attachments"></div>
    <textarea class="js-input" rows="1" placeholder="Ask OpenCode…" spellcheck="false"></textarea>
    <div class="composer-actions">
      <button class="ghost-btn js-attach" title="Attach the current file or selection">${icons.paperclip}<span>Context</span></button>
      <span class="spacer"></span>
      <span class="hint">Enter to send · Shift+Enter for newline</span>
      <button class="send-btn js-send" title="Send" aria-label="Send">${icons.send}</button>
    </div>
    <div class="statusline js-statusline"></div>
  </footer>
</div>
<div class="overlay js-overlay" hidden>
  <div class="sheet">
    <div class="sheet-head">
      <input class="js-search" type="search" placeholder="Search chats" spellcheck="false" />
      <button class="icon-btn small js-close" title="Close">${icons.close}</button>
    </div>
    <div class="session-list js-session-list"></div>
  </div>
</div>
<div class="toast js-toast" hidden></div>
`;

const el = {
  title: root.querySelector(".js-title"),
  sub: root.querySelector(".js-sub"),
  dot: root.querySelector(".js-dot"),
  newChat: root.querySelector(".js-new"),
  history: root.querySelector(".js-history"),
  model: root.querySelector(".js-model"),
  agent: root.querySelector(".js-agent"),
  error: root.querySelector(".js-error"),
  errorText: root.querySelector(".js-error-text"),
  errorRetry: root.querySelector(".js-error-retry"),
  errorLogs: root.querySelector(".js-error-logs"),
  errorClose: root.querySelector(".js-error-close"),
  retry: root.querySelector(".js-retry"),
  messages: root.querySelector(".js-messages"),
  attachments: root.querySelector(".js-attachments"),
  input: root.querySelector(".js-input"),
  attach: root.querySelector(".js-attach"),
  send: root.querySelector(".js-send"),
  statusline: root.querySelector(".js-statusline"),
  overlay: root.querySelector(".js-overlay"),
  search: root.querySelector(".js-search"),
  close: root.querySelector(".js-close"),
  sessionList: root.querySelector(".js-session-list"),
  toast: root.querySelector(".js-toast"),
};

/** @type {any} */
let state = null;
let draft = { text: "", attachments: [] };
let overlayOpen = false;
let searchText = "";
let stickToBottom = true;
let renderQueued = false;
let modelSig = "";
let agentSig = "";
let toastTimer = 0;
const openDetails = new Set();

// ---------- messaging ----------

function post(message) {
  vscode.postMessage(message);
}

window.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || typeof message.type !== "string") return;

  if (message.type === "state") {
    state = message.state;
    render();
    return;
  }
  if (message.type === "attachment" && message.attachment) {
    addAttachment(message.attachment);
    return;
  }
  if (message.type === "draft") {
    draft.text = typeof message.text === "string" ? message.text : "";
    if (Array.isArray(message.attachments)) {
      draft.attachments = message.attachments;
    }
    syncInput();
    renderComposer();
    focusInput();
    return;
  }
  if (message.type === "focus") {
    focusInput();
    return;
  }
  if (message.type === "toast" && typeof message.text === "string") {
    showToast(message.text);
  }
});

// ---------- render loop ----------

function render() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    doRender();
  });
}

function doRender() {
  if (!state) {
    el.title.textContent = "OpenCode";
    el.sub.textContent = "Connecting…";
    return;
  }

  const busy = Boolean(state.busy);
  const offline = state.serverState === "error";
  el.dot.className = `status-dot ${offline ? "error" : busy ? "busy" : state.ready ? "ready" : ""}`;
  el.title.textContent = state.session ? state.session.title : "New chat";
  el.title.title = state.session ? state.session.title : "New chat";
  el.sub.textContent = [state.cwdName, state.status].filter(Boolean).join(" · ");

  renderError();
  renderRetry();
  renderControls();
  renderMessages();
  renderComposer();
  renderOverlay();
  renderStatusline();
}

function renderError() {
  const text = state && state.error;
  el.error.hidden = !text;
  el.errorText.textContent = text || "";
  el.errorRetry.hidden = !state || state.serverState !== "error";
}

function renderRetry() {
  const retry = state && state.retry;
  el.retry.hidden = !retry;
  el.retry.textContent = retry ? `Retrying: ${retry}` : "";
}

function renderControls() {
  const models = (state && state.models) || [];
  const agents = (state && state.agents) || [];
  const selectedModel = (state && state.selectedModel) || "";
  const selectedAgent = (state && state.selectedAgent) || "";

  const nextModelSig = JSON.stringify([models, selectedModel]);
  if (nextModelSig !== modelSig) {
    modelSig = nextModelSig;
    el.model.textContent = "";
    if (!models.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "No models configured";
      el.model.append(option);
      el.model.disabled = true;
    } else {
      el.model.disabled = false;
      const groups = new Map();
      for (const model of models) {
        if (!groups.has(model.providerID)) groups.set(model.providerID, []);
        groups.get(model.providerID).push(model);
      }
      let matched = false;
      for (const [provider, items] of groups) {
        const group = document.createElement("optgroup");
        group.label = provider;
        for (const model of items) {
          const option = document.createElement("option");
          option.value = model.key;
          option.textContent = model.name;
          if (model.key === selectedModel) {
            option.selected = true;
            matched = true;
          }
          group.append(option);
        }
        el.model.append(group);
      }
      if (selectedModel && !matched) {
        const option = document.createElement("option");
        option.value = selectedModel;
        option.textContent = selectedModel;
        option.selected = true;
        el.model.prepend(option);
      }
    }
  }
  if (el.model.value !== selectedModel) el.model.value = selectedModel;

  const nextAgentSig = JSON.stringify([agents, selectedAgent]);
  if (nextAgentSig !== agentSig) {
    agentSig = nextAgentSig;
    el.agent.textContent = "";
    const defaultOption = document.createElement("option");
    defaultOption.value = "";
    defaultOption.textContent = "Default agent";
    el.agent.append(defaultOption);
    let matched = false;
    for (const agent of agents) {
      const option = document.createElement("option");
      option.value = agent.id;
      option.textContent = agent.name;
      if (agent.id === selectedAgent) {
        option.selected = true;
        matched = true;
      }
      el.agent.append(option);
    }
    if (selectedAgent && !matched) {
      const option = document.createElement("option");
      option.value = selectedAgent;
      option.textContent = selectedAgent;
      option.selected = true;
      el.agent.append(option);
    }
  }
  if (el.agent.value !== selectedAgent) el.agent.value = selectedAgent;
}

function renderMessages() {
  const nearBottom =
    el.messages.scrollHeight - el.messages.scrollTop - el.messages.clientHeight < 120;
  stickToBottom = nearBottom;

  el.messages.textContent = "";
  el.messages.classList.toggle("empty-mode", !hasConversation());

  if (!state || state.serverState === "starting") {
    renderLoading();
    return;
  }

  if (state.serverState === "error") {
    renderOffline();
    return;
  }

  const messages = state.messages || [];
  for (const message of messages) {
    const node = renderMessage(message);
    if (node) el.messages.append(node);
  }

  if (state.stream) {
    el.messages.append(renderMessage(state.stream));
  } else if (state.busy && messages.length && messages[messages.length - 1].role === "user") {
    el.messages.append(renderTyping());
  }

  if (!messages.length && !state.stream) {
    el.messages.append(renderEmpty());
  }

  if (!state.hasModels) {
    el.messages.append(renderNoModels());
  }

  for (const permission of state.permissions || []) {
    el.messages.append(renderPermission(permission));
  }

  if (stickToBottom) {
    el.messages.scrollTop = el.messages.scrollHeight;
  }
}

function hasConversation() {
  return Boolean(state && ((state.messages && state.messages.length) || state.stream));
}

function renderLoading() {
  const wrap = document.createElement("div");
  wrap.className = "center-state";
  wrap.innerHTML = '<div class="spinner"></div><div class="center-title">Starting OpenCode…</div><div class="center-sub">Launching a local server for this workspace.</div>';
  el.messages.append(wrap);
}

function renderOffline() {
  const wrap = document.createElement("div");
  wrap.className = "center-state";
  const title = document.createElement("div");
  title.className = "center-title";
  title.textContent = "OpenCode is offline";
  const sub = document.createElement("div");
  sub.className = "center-sub";
  sub.textContent = (state && state.error) || "The local server is not running.";
  const actions = document.createElement("div");
  actions.className = "center-actions";
  actions.append(
    actionButton("Retry", () => post({ type: "retry" })),
    actionButton("Show logs", () => post({ type: "showLogs" })),
  );
  wrap.append(title, sub, actions);
  el.messages.append(wrap);
}

function renderEmpty() {
  const wrap = document.createElement("div");
  wrap.className = "empty";
  const brand = document.createElement("div");
  brand.className = "brand";
  brand.textContent = "OpenCode";
  const tagline = document.createElement("div");
  tagline.className = "tagline";
  tagline.textContent = "What should we build?";
  const suggestions = document.createElement("div");
  suggestions.className = "suggestions";
  const prompts = [
    "Explain this codebase",
    "Find a likely bug",
    "Write tests for the active file",
    "Review my current changes",
  ];
  for (const prompt of prompts) {
    const button = document.createElement("button");
    button.className = "suggestion";
    button.textContent = prompt;
    button.addEventListener("click", () => {
      draft.text = prompt;
      syncInput();
      renderComposer();
      focusInput();
    });
    suggestions.append(button);
  }
  wrap.append(brand, tagline, suggestions);
  return wrap;
}

function renderNoModels() {
  const wrap = document.createElement("div");
  wrap.className = "notice-card";
  const title = document.createElement("div");
  title.className = "notice-title";
  title.textContent = "No models configured";
  const text = document.createElement("div");
  text.className = "notice-text";
  text.textContent =
    "Connect a provider in OpenCode before chatting. Run “opencode auth login” in a terminal, then restart the server.";
  const actions = document.createElement("div");
  actions.className = "notice-actions";
  actions.append(
    actionButton("Restart server", () => post({ type: "retry" })),
    actionButton("Open settings", () => post({ type: "openSettings" })),
  );
  wrap.append(title, text, actions);
  return wrap;
}

function renderTyping() {
  const wrap = document.createElement("div");
  wrap.className = "msg assistant";
  const typing = document.createElement("div");
  typing.className = "typing";
  typing.innerHTML = '<span></span><span></span><span></span>';
  wrap.append(typing);
  return wrap;
}

function renderMessage(message) {
  if (!message) return null;
  if (message.role === "user") return renderUser(message);
  if (message.role === "assistant") return renderAssistant(message);
  if (message.role === "shell") return renderShell(message);
  if (message.role === "notice") return renderNotice(message);
  return null;
}

function renderUser(message) {
  const wrap = document.createElement("div");
  wrap.className = "msg user";
  const bubble = document.createElement("div");
  bubble.className = "user-bubble";

  if (message.files && message.files.length) {
    const files = document.createElement("div");
    files.className = "file-chips";
    for (const file of message.files) {
      const chip = document.createElement("span");
      chip.className = "file-chip";
      chip.textContent = file;
      files.append(chip);
    }
    bubble.append(files);
  }

  if (message.text) {
    const text = document.createElement("div");
    text.className = "user-text";
    text.textContent = message.text;
    bubble.append(text);
  }

  wrap.append(bubble);
  return wrap;
}

function renderAssistant(message) {
  const wrap = document.createElement("div");
  wrap.className = `msg assistant${message.streaming ? " streaming" : ""}`;
  const body = document.createElement("div");
  body.className = "assistant-body";

  const parts = message.parts || [];
  parts.forEach((part, index) => {
    const key = `${message.id}:${index}`;
    if (part.kind === "text") {
      const block = document.createElement("div");
      block.className = "md";
      renderMarkdown(block, part.text);
      body.append(block);
      return;
    }
    if (part.kind === "reasoning") {
      body.append(renderReasoning(part, key));
      return;
    }
    if (part.kind === "tool") {
      body.append(renderTool(part, key));
    }
  });

  if (message.error) {
    const error = document.createElement("div");
    error.className = "msg-error";
    error.textContent = message.error;
    body.append(error);
  }

  if ((!parts.length || message.streaming) && !message.error) {
    const typing = renderTyping();
    if (!parts.length) body.append(typing.firstChild);
  }

  const footerBits = [];
  if (message.model) footerBits.push(message.model);
  if (message.tokens) footerBits.push(`${formatNumber(message.tokens)} tokens`);
  if (message.cost) footerBits.push(formatCost(message.cost));
  if (footerBits.length) {
    const footer = document.createElement("div");
    footer.className = "assistant-footer";
    footer.textContent = footerBits.join(" · ");
    body.append(footer);
  }

  if (message.files && message.files.length) {
    const files = document.createElement("div");
    files.className = "file-chips";
    for (const file of message.files) {
      const button = document.createElement("button");
      button.className = "file-chip clickable";
      button.dataset.file = file;
      button.textContent = file;
      files.append(button);
    }
    body.append(files);
  }

  wrap.append(body);
  return wrap;
}

function renderReasoning(part, key) {
  const details = document.createElement("details");
  details.className = "reasoning";
  details.dataset.key = key;
  details.open = openDetails.has(key) || Boolean(state && state.busy);
  const summary = document.createElement("summary");
  summary.textContent = "Thinking";
  const pre = document.createElement("div");
  pre.className = "reasoning-text";
  pre.textContent = part.text;
  details.append(summary, pre);
  return details;
}

function renderTool(part, key) {
  const details = document.createElement("details");
  details.className = `tool status-${part.status}`;
  details.dataset.key = key;
  details.open = openDetails.has(key);

  const summary = document.createElement("summary");
  const dot = document.createElement("span");
  dot.className = "tool-dot";
  const name = document.createElement("span");
  name.className = "tool-name";
  name.textContent = part.name;
  const preview = document.createElement("span");
  preview.className = "tool-preview";
  preview.textContent = toolPreview(part.input);
  const status = document.createElement("span");
  status.className = "tool-status";
  status.textContent =
    part.status === "streaming"
      ? "preparing"
      : part.status === "running"
        ? "running"
        : part.status === "completed"
          ? "done"
          : "failed";
  summary.append(dot, name, preview, status);

  const body = document.createElement("div");
  body.className = "tool-body";
  if (part.input) {
    body.append(sectionLabel("Input"), codeBlock(part.input));
  }
  if (part.output) {
    body.append(sectionLabel("Output"), codeBlock(part.output));
  }
  if (part.error) {
    const error = document.createElement("div");
    error.className = "tool-error";
    error.textContent = part.error;
    body.append(error);
  }
  if (!part.input && !part.output && !part.error) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.textContent = "Waiting for tool output…";
    body.append(empty);
  }

  details.append(summary, body);
  return details;
}

function renderShell(message) {
  const wrap = document.createElement("div");
  wrap.className = "msg assistant";
  const details = document.createElement("details");
  details.className = "tool shell";
  const summary = document.createElement("summary");
  const dot = document.createElement("span");
  dot.className = "tool-dot";
  const name = document.createElement("span");
  name.className = "tool-name";
  name.textContent = "shell";
  const preview = document.createElement("span");
  preview.className = "tool-preview";
  preview.textContent = message.command;
  const status = document.createElement("span");
  status.className = "tool-status";
  status.textContent = message.status;
  summary.append(dot, name, preview, status);
  const body = document.createElement("div");
  body.className = "tool-body";
  body.append(codeBlock(message.command));
  if (message.output) body.append(sectionLabel("Output"), codeBlock(message.output));
  if (message.exit !== undefined && message.exit !== null) {
    body.append(sectionLabel("Exit code"), codeBlock(String(message.exit)));
  }
  details.append(summary, body);
  wrap.append(details);
  return wrap;
}

function renderNotice(message) {
  const wrap = document.createElement("div");
  wrap.className = "notice-line";
  wrap.textContent = message.text;
  return wrap;
}

function renderPermission(permission) {
  const wrap = document.createElement("div");
  wrap.className = "permission";
  const title = document.createElement("div");
  title.className = "permission-title";
  title.textContent = `Permission required: ${permission.action}`;
  wrap.append(title);

  if (permission.message) {
    const message = document.createElement("div");
    message.className = "permission-text";
    message.textContent = permission.message;
    wrap.append(message);
  }

  if (permission.resources && permission.resources.length) {
    const list = document.createElement("div");
    list.className = "permission-resources";
    for (const resource of permission.resources) {
      const chip = document.createElement("code");
      chip.textContent = resource;
      list.append(chip);
    }
    wrap.append(list);
  }

  const actions = document.createElement("div");
  actions.className = "permission-actions";
  const make = (label, decision, primary) => {
    const button = document.createElement("button");
    button.className = primary ? "primary-btn" : "ghost-btn";
    button.textContent = label;
    button.addEventListener("click", () => {
      post({
        type: "permissionReply",
        sessionID: permission.sessionID,
        requestID: permission.id,
        decision,
      });
    });
    return button;
  };
  actions.append(
    make("Allow once", "once", true),
    make("Always allow", "always", false),
    make("Reject", "reject", false),
  );
  wrap.append(actions);
  return wrap;
}

function renderComposer() {
  renderAttachments();

  const busy = Boolean(state && state.busy);
  el.send.innerHTML = busy ? icons.stop : icons.send;
  el.send.title = busy ? "Stop" : "Send";
  el.send.setAttribute("aria-label", busy ? "Stop" : "Send");
  el.send.classList.toggle("stop", busy);
  el.send.disabled = !busy && !(draft.text.trim() || draft.attachments.length);

  el.input.placeholder = busy ? "OpenCode is working…" : "Ask OpenCode…";
  el.attach.disabled = busy;
  autosize();
}

function renderAttachments() {
  el.attachments.textContent = "";
  el.attachments.hidden = !draft.attachments.length;
  draft.attachments.forEach((attachment, index) => {
    const chip = document.createElement("div");
    chip.className = "attachment";
    const icon = document.createElement("span");
    icon.className = "attachment-icon";
    icon.textContent = "▤";
    const info = document.createElement("span");
    info.className = "attachment-info";
    const name = document.createElement("span");
    name.className = "attachment-name";
    name.textContent = attachment.name || "file";
    info.append(name);
    if (attachment.detail) {
      const detail = document.createElement("span");
      detail.className = "attachment-detail";
      detail.textContent = attachment.detail;
      info.append(detail);
    }
    const remove = document.createElement("button");
    remove.className = "icon-btn tiny";
    remove.innerHTML = icons.close;
    remove.title = "Remove";
    remove.addEventListener("click", () => {
      draft.attachments.splice(index, 1);
      renderComposer();
    });
    chip.append(icon, info, remove);
    el.attachments.append(chip);
  });
}

function renderStatusline() {
  const bits = [];
  if (state && state.session && state.session.model) bits.push(state.session.model);
  if (state && state.selectedAgent) bits.push(state.selectedAgent);
  el.statusline.textContent = bits.join(" · ");
}

function renderOverlay() {
  el.overlay.hidden = !overlayOpen;
  if (!overlayOpen) return;

  const sessions = ((state && state.sessions) || []).filter((session) =>
    session.title.toLowerCase().includes(searchText.toLowerCase()),
  );
  el.sessionList.textContent = "";

  if (!sessions.length) {
    const empty = document.createElement("div");
    empty.className = "muted sheet-empty";
    empty.textContent = "No chats yet.";
    el.sessionList.append(empty);
    return;
  }

  for (const session of sessions) {
    const button = document.createElement("button");
    button.className = "session-row";
    if (state && state.session && state.session.id === session.id) {
      button.classList.add("current");
    }
    const title = document.createElement("span");
    title.className = "session-title";
    title.textContent = session.title;
    const time = document.createElement("span");
    time.className = "session-time";
    time.textContent = timeAgo(session.updated);
    button.append(title, time);
    button.addEventListener("click", () => {
      post({ type: "loadSession", id: session.id });
      closeOverlay();
    });
    el.sessionList.append(button);
  }
}

// ---------- markdown ----------

function renderMarkdown(container, text) {
  const segments = String(text).split("```");
  segments.forEach((segment, index) => {
    if (index % 2 === 1) {
      const newline = segment.indexOf("\n");
      const language = newline >= 0 ? segment.slice(0, newline).trim() : "";
      const code = newline >= 0 ? segment.slice(newline + 1) : segment;
      const pre = document.createElement("pre");
      pre.className = "code-block";
      if (language) pre.dataset.lang = language;
      const codeEl = document.createElement("code");
      codeEl.textContent = code.replace(/\n$/, "");
      pre.append(codeEl);
      container.append(pre);
      return;
    }
    renderTextBlocks(container, segment);
  });
}

function renderTextBlocks(container, text) {
  const lines = String(text).split("\n");
  let list = null;
  let paragraph = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const p = document.createElement("p");
    appendInline(p, paragraph.join("\n"));
    container.append(p);
    paragraph = [];
  };
  const closeList = () => {
    list = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      closeList();
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushParagraph();
      closeList();
      const level = Math.min(4, heading[1].length);
      const node = document.createElement(`h${level}`);
      appendInline(node, heading[2]);
      container.append(node);
      continue;
    }

    const bullet = /^[-*]\s+(.*)$/.exec(trimmed);
    const numbered = /^\d+\.\s+(.*)$/.exec(trimmed);
    if (bullet || numbered) {
      flushParagraph();
      const tag = bullet ? "ul" : "ol";
      if (!list || list.tagName.toLowerCase() !== tag) {
        list = document.createElement(tag);
        container.append(list);
      }
      const item = document.createElement("li");
      appendInline(item, (bullet || numbered)[1]);
      list.append(item);
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (quote) {
      flushParagraph();
      closeList();
      const blockquote = document.createElement("blockquote");
      appendInline(blockquote, quote[1]);
      container.append(blockquote);
      continue;
    }

    paragraph.push(trimmed);
  }

  flushParagraph();
}

function appendInline(parent, text) {
  const pattern =
    /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|(?:https?:\/\/|www\.)[^\s<>()]+)/g;
  let lastIndex = 0;
  let match;
  while ((match = pattern.exec(text))) {
    if (match.index > lastIndex) {
      parent.append(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.startsWith("**") || token.startsWith("__")) {
      const strong = document.createElement("strong");
      strong.textContent = token.slice(2, -2);
      parent.append(strong);
    } else if (token.startsWith("`")) {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      parent.append(code);
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (linkMatch) {
        parent.append(link(linkMatch[1], linkMatch[2]));
      } else {
        parent.append(document.createTextNode(token));
      }
    } else {
      const url = token.startsWith("www.") ? `https://${token}` : token;
      parent.append(link(token, url));
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) {
    parent.append(document.createTextNode(text.slice(lastIndex)));
  }
}

function link(label, url) {
  const anchor = document.createElement("a");
  anchor.href = "#";
  anchor.dataset.url = url;
  anchor.textContent = label;
  return anchor;
}

// ---------- composer ----------

function sendOrStop() {
  if (state && state.busy) {
    post({ type: "stop" });
    return;
  }
  const text = draft.text.trim();
  if (!text && !draft.attachments.length) return;
  post({ type: "send", text, attachments: draft.attachments });
  draft = { text: "", attachments: [] };
  syncInput();
  renderComposer();
  focusInput();
}

function addAttachment(attachment) {
  if (!attachment || !attachment.uri) return;
  if (draft.attachments.some((item) => item.uri === attachment.uri)) {
    showToast("Already attached");
    return;
  }
  draft.attachments.push(attachment);
  renderComposer();
  focusInput();
  showToast(`Attached ${attachment.name || "file"}`);
}

function syncInput() {
  el.input.value = draft.text;
  autosize();
}

function autosize() {
  el.input.style.height = "auto";
  el.input.style.height = `${Math.min(220, el.input.scrollHeight)}px`;
}

function focusInput() {
  el.input.focus();
}

// ---------- overlay ----------

function openOverlay() {
  overlayOpen = true;
  searchText = "";
  el.search.value = "";
  renderOverlay();
  el.search.focus();
}

function closeOverlay() {
  overlayOpen = false;
  renderOverlay();
}

// ---------- small helpers ----------

function actionButton(label, handler) {
  const button = document.createElement("button");
  button.className = "ghost-btn";
  button.textContent = label;
  button.addEventListener("click", handler);
  return button;
}

function sectionLabel(text) {
  const label = document.createElement("div");
  label.className = "section-label";
  label.textContent = text;
  return label;
}

function codeBlock(text) {
  const pre = document.createElement("pre");
  pre.className = "code-block";
  const code = document.createElement("code");
  code.textContent = text;
  pre.append(code);
  return pre;
}

function toolPreview(input) {
  if (!input) return "";
  let value = input;
  try {
    value = JSON.parse(input);
  } catch {
    // Use the raw string.
  }
  if (value && typeof value === "object") {
    for (const key of [
      "command",
      "filePath",
      "file_path",
      "path",
      "pattern",
      "query",
      "url",
      "description",
    ]) {
      if (typeof value[key] === "string") return truncate(value[key], 90);
    }
    const first = Object.values(value).find((item) => typeof item === "string");
    if (first) return truncate(first, 90);
  }
  return truncate(String(value).replace(/\s+/g, " "), 90);
}

function truncate(value, length) {
  const text = String(value);
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

function formatNumber(value) {
  return new Intl.NumberFormat().format(value);
}

function formatCost(value) {
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

function timeAgo(timestamp) {
  const delta = Date.now() - Number(timestamp || 0);
  if (!Number.isFinite(delta) || delta < 0) return "";
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(timestamp).toLocaleDateString();
}

function showToast(text) {
  el.toast.textContent = text;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2500);
}

// ---------- events ----------

el.input.addEventListener("input", () => {
  draft.text = el.input.value;
  autosize();
  renderComposer();
});

el.input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendOrStop();
  }
});

el.send.addEventListener("click", sendOrStop);
el.newChat.addEventListener("click", () => {
  draft = { text: "", attachments: [] };
  syncInput();
  post({ type: "newSession" });
  focusInput();
});
el.history.addEventListener("click", () => {
  if (overlayOpen) closeOverlay();
  else openOverlay();
});
el.close.addEventListener("click", closeOverlay);
el.overlay.addEventListener("click", (event) => {
  if (event.target === el.overlay) closeOverlay();
});
el.search.addEventListener("input", () => {
  searchText = el.search.value;
  renderOverlay();
});
el.attach.addEventListener("click", () => {
  post({ type: "attachSelection" });
});
el.errorClose.addEventListener("click", () => {
  post({ type: "dismissError" });
});
el.errorLogs.addEventListener("click", () => {
  post({ type: "showLogs" });
});
el.errorRetry.addEventListener("click", () => {
  post({ type: "retry" });
});
el.model.addEventListener("change", () => {
  const value = el.model.value;
  const slash = value.indexOf("/");
  if (slash <= 0) return;
  post({
    type: "switchModel",
    providerID: value.slice(0, slash),
    id: value.slice(slash + 1),
  });
});
el.agent.addEventListener("change", () => {
  post({ type: "switchAgent", id: el.agent.value });
});

el.messages.addEventListener("scroll", () => {
  stickToBottom =
    el.messages.scrollHeight - el.messages.scrollTop - el.messages.clientHeight < 120;
});

el.messages.addEventListener(
  "toggle",
  (event) => {
    const target = event.target;
    if (!(target instanceof HTMLDetailsElement) || !target.dataset.key) return;
    if (target.open) openDetails.add(target.dataset.key);
    else openDetails.delete(target.dataset.key);
  },
  true,
);

el.messages.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest("a[data-url]");
  if (anchor) {
    event.preventDefault();
    post({ type: "openLink", url: anchor.dataset.url });
    return;
  }
  const file = target.closest("[data-file]");
  if (file) {
    post({ type: "openFile", path: file.dataset.file });
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && overlayOpen) closeOverlay();
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
    event.preventDefault();
    post({ type: "newSession" });
  }
});

// ---------- start ----------

post({ type: "ready" });
render();
