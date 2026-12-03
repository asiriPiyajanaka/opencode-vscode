import * as path from "node:path";
import { pathToFileURL } from "node:url";
import * as vscode from "vscode";
import { ApiError, OpenCodeApi, PromptFile, tokenTotal } from "./opencode/api";
import { resolveBinary } from "./opencode/binary";
import { OpenCodeServer } from "./opencode/server";
import {
  AgentInfo,
  AssistantMessage,
  ModelInfo,
  ModelRef,
  OpenCodeEvent,
  PermissionReply,
  PermissionRequest,
  SessionInfo,
  SessionMessage,
  ShellMessage,
  TokenUsage,
  ToolContent,
  ToolPart,
  UserMessage,
  ViewMessage,
  ViewPart,
  ViewPartTool,
  ViewState,
} from "./opencode/types";

const LAST_SESSION_KEY = "opencode.lastSessionId";
const MODEL_KEY = "opencode.model";
const AGENT_KEY = "opencode.agent";

interface Attachment {
  uri: string;
  name: string;
  detail?: string;
}

interface StreamState {
  id: string;
  parts: ViewPart[];
  model?: ModelRef;
  agent?: string;
  cost?: number;
  tokens?: TokenUsage;
  files?: string[];
  error?: string;
}

export class ChatViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private readonly context: vscode.ExtensionContext;
  private readonly output: vscode.OutputChannel;
  private view?: vscode.WebviewView;
  private webviewReady = false;
  private disposed = false;

  private api?: OpenCodeApi;
  private server?: OpenCodeServer;
  private starting?: Promise<void>;
  private eventAbort?: AbortController;
  private postTimer?: NodeJS.Timeout;
  private resyncTimer?: NodeJS.Timeout;
  private refreshTimer?: NodeJS.Timeout;
  private finalizeToken = 0;
  private loadToken = 0;
  private stopping = false;
  private serverRoot?: string;

  private serverState: "starting" | "ready" | "error" = "starting";
  private error?: string;
  private session?: SessionInfo;
  private messages: SessionMessage[] = [];
  private sessions: SessionInfo[] = [];
  private models: ModelInfo[] = [];
  private agents: AgentInfo[] = [];
  private permissions: PermissionRequest[] = [];
  private busy = false;
  private retryText?: string;
  private stream: StreamState | null = null;
  private pendingAttachments: Attachment[] = [];

  constructor(context: vscode.ExtensionContext, output: vscode.OutputChannel) {
    this.context = context;
    this.output = output;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopping = true;
    this.eventAbort?.abort();
    if (this.postTimer) clearTimeout(this.postTimer);
    if (this.resyncTimer) clearTimeout(this.resyncTimer);
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    void this.server?.stop();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.webviewReady = false;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "media")],
    };
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((message: unknown) => {
      void this.onMessage(message);
    });
    view.onDidDispose(() => {
      if (this.view === view) {
        this.view = undefined;
        this.webviewReady = false;
      }
    });
  }

  // ---------- commands exposed to extension.ts ----------

  get isRunning(): boolean {
    return Boolean(this.api || this.server);
  }

  refreshView(): void {
    this.schedulePost();
  }

  async openChat(): Promise<void> {
    await vscode.commands.executeCommand("opencode.chat.focus");
  }

  newSession(): void {
    this.finalizeToken++;
    this.loadToken++;
    this.session = undefined;
    this.messages = [];
    this.permissions = [];
    this.stream = null;
    this.busy = false;
    this.retryText = undefined;
    this.error = undefined;
    void this.context.workspaceState.update(LAST_SESSION_KEY, undefined);
    this.schedulePost();
    this.post({ type: "focus" });
  }

  async addSelection(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage("Open a file before adding a selection.");
      return;
    }
    await this.attach(attachmentFromEditor(editor));
  }

  async addFile(uri?: vscode.Uri): Promise<void> {
    if (!uri) return;
    const fileUri = pathToFileURL(uri.fsPath);
    await this.attach({
      uri: fileUri.href,
      name: path.basename(uri.fsPath),
      detail: vscode.workspace.asRelativePath(uri, false),
    });
  }

  async restartServer(): Promise<void> {
    this.output.appendLine("Restarting OpenCode server…");
    this.stopping = true;
    this.eventAbort?.abort();
    this.eventAbort = undefined;
    await this.server?.stop();
    this.server = undefined;
    this.api = undefined;
    this.stopping = false;
    this.serverState = "starting";
    this.error = undefined;
    this.busy = false;
    this.stream = null;
    this.retryText = undefined;
    this.schedulePost();
    await this.ensureServer();
  }

  // ---------- webview messages ----------

  private async onMessage(message: unknown): Promise<void> {
    if (!message || typeof message !== "object") return;
    const msg = message as Record<string, unknown>;
    const type = msg.type;

    try {
      switch (type) {
        case "ready":
          this.webviewReady = true;
          await this.initialize();
          this.flushAttachments();
          return;
        case "send":
          await this.sendPrompt(
            typeof msg.text === "string" ? msg.text : "",
            normalizeAttachments(msg.attachments),
          );
          return;
        case "stop":
          await this.stop();
          return;
        case "newSession":
          this.newSession();
          return;
        case "loadSession":
          if (typeof msg.id === "string") await this.loadSession(msg.id);
          return;
        case "refreshSessions":
          this.scheduleRefreshSessions();
          return;
        case "switchModel":
          if (typeof msg.providerID === "string" && typeof msg.id === "string") {
            await this.switchModel(msg.providerID, msg.id);
          }
          return;
        case "switchAgent":
          await this.switchAgent(typeof msg.id === "string" ? msg.id : "");
          return;
        case "permissionReply":
          if (
            typeof msg.sessionID === "string" &&
            typeof msg.requestID === "string" &&
            (msg.decision === "once" || msg.decision === "always" || msg.decision === "reject")
          ) {
            await this.permissionReply(msg.sessionID, msg.requestID, msg.decision);
          }
          return;
        case "attachSelection":
          await this.addSelection();
          return;
        case "openFile":
          if (typeof msg.path === "string") await this.openFile(msg.path);
          return;
        case "openLink":
          if (typeof msg.url === "string") await vscode.env.openExternal(vscode.Uri.parse(msg.url));
          return;
        case "dismissError":
          this.error = undefined;
          this.schedulePost();
          return;
        case "retry":
          await this.restartServer();
          return;
        case "openSettings":
          await vscode.commands.executeCommand(
            "workbench.action.openSettings",
            "@ext:local.opencode-sidebar",
          );
          return;
        case "showLogs":
          this.output.show();
          return;
        default:
          return;
      }
    } catch (error) {
      this.error = errorMessage(error);
      this.schedulePost();
    }
  }

  // ---------- lifecycle ----------

  private get rootPath(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  private async initialize(): Promise<void> {
    if (this.disposed) return;
    if (this.api) {
      this.schedulePost();
      return;
    }
    await this.ensureServer();
  }

  private async ensureServer(): Promise<void> {
    if (this.disposed) return;
    if (this.api) return;
    if (this.starting) return this.starting;
    this.starting = this.startServer().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async startServer(): Promise<void> {
    this.serverState = "starting";
    this.error = undefined;
    this.schedulePost();

    const root = this.rootPath;
    if (!root) {
      this.serverState = "error";
      this.error = "Open a folder or workspace to use OpenCode.";
      this.schedulePost();
      return;
    }
    this.serverRoot = root;

    try {
      const config = vscode.workspace.getConfiguration("opencode");
      const binary = await resolveBinary(config.get<string>("binaryPath"), (line) =>
        this.output.appendLine(line),
      );
      if (!binary) {
        throw new Error(
          "OpenCode CLI not found. Install it from https://opencode.ai/docs/ or set opencode.binaryPath in settings.",
        );
      }
      this.output.appendLine(`Using OpenCode at ${binary.path} (${binary.source})`);

      const server = new OpenCodeServer({
        binary: binary.path,
        cwd: root,
        extraArgs: config.get<string[]>("server.args") ?? [],
        log: (line) => this.output.appendLine(line),
        onExit: (code) => this.handleServerExit(code),
      });
      this.server = server;
      const info = await server.start();
      this.api = new OpenCodeApi(info);
      this.serverState = "ready";
      this.error = undefined;
      this.startEvents();

      await this.loadCatalog();
      const sessionID =
        this.session?.id ?? this.context.workspaceState.get<string>(LAST_SESSION_KEY);
      if (sessionID && this.sessions.some((item) => item.id === sessionID)) {
        await this.loadSession(sessionID);
      } else {
        this.session = undefined;
        this.messages = [];
        this.permissions = [];
        this.busy = false;
      }
      this.schedulePost();
    } catch (error) {
      this.output.appendLine(`Failed to start OpenCode: ${errorMessage(error)}`);
      this.serverState = "error";
      this.error = errorMessage(error);
      this.busy = false;
      this.stream = null;
      this.api = undefined;
      await this.server?.stop();
      this.server = undefined;
      this.schedulePost();
    }
  }

  private handleServerExit(code: number | null): void {
    if (this.disposed || this.stopping) return;
    this.output.appendLine(`OpenCode server stopped unexpectedly (code ${code ?? "null"}).`);
    this.api = undefined;
    this.server = undefined;
    this.serverState = "error";
    this.error = "The OpenCode server stopped unexpectedly.";
    this.busy = false;
    this.stream = null;
    this.schedulePost();
  }

  private startEvents(): void {
    const api = this.api;
    if (!api) return;
    this.eventAbort?.abort();
    const controller = new AbortController();
    this.eventAbort = controller;

    void (async () => {
      while (!this.disposed && !controller.signal.aborted && this.api === api) {
        try {
          for await (const event of api.events(controller.signal)) {
            this.handleEvent(event);
          }
          if (this.disposed || controller.signal.aborted || this.api !== api) return;
          // A cleanly closed stream is still a disconnect; wait before
          // reconnecting so a broken server cannot cause a hot loop.
          await delay(500);
          this.scheduleResync();
        } catch (error) {
          if (this.disposed || controller.signal.aborted) return;
          this.output.appendLine(`Event stream error: ${errorMessage(error)}`);
          await delay(1000);
          if (this.disposed || controller.signal.aborted) return;
          this.scheduleResync();
        }
      }
    })();
  }

  private scheduleResync(): void {
    if (this.resyncTimer) return;
    this.resyncTimer = setTimeout(() => {
      this.resyncTimer = undefined;
      void this.resync();
    }, 500);
  }

  private async resync(): Promise<void> {
    if (!this.api || !this.serverRoot) return;
    try {
      await this.refreshSessions();
      await this.refreshPermissions();
      if (this.session) {
        const messages = await this.api.listMessages(this.session.id);
        if (this.session) {
          this.messages = messages;
          this.schedulePost();
        }
      }
    } catch (error) {
      this.output.appendLine(`Resync failed: ${errorMessage(error)}`);
    }
  }

  private async loadCatalog(): Promise<void> {
    if (!this.api || !this.serverRoot) return;

    // The server only resolves providers/models after it has seen the project
    // for this directory. Listing sessions performs that initialization, so do
    // it before asking for models (a brand-new workspace otherwise reports no
    // models on first run).
    this.sessions = await this.api.listSessions(this.serverRoot);

    const [models, agents] = await Promise.all([
      this.loadModelsWithRetry(),
      this.api.listAgents(this.serverRoot),
    ]);
    this.models = models;
    this.agents = agents.filter((agent) => !agent.hidden && agent.mode !== "subagent");
  }

  /**
   * Public provider/model resolution happens asynchronously right after the
   * server initializes a project, so the first catalog request can come back
   * empty. Retry briefly before telling the user no models are configured.
   */
  private async loadModelsWithRetry(): Promise<ModelInfo[]> {
    const api = this.api;
    const root = this.serverRoot;
    if (!api || !root) return [];

    let models = await api.listModels(root);
    for (const wait of [100, 300, 600, 1200]) {
      if (models.length || this.disposed || this.api !== api) return models;
      await delay(wait);
      models = await api.listModels(root);
    }
    return models;
  }

  private async refreshSessions(): Promise<void> {
    if (!this.api || !this.serverRoot) return;
    try {
      this.sessions = await this.api.listSessions(this.serverRoot);
      if (this.session) {
        const fresh = this.sessions.find((item) => item.id === this.session?.id);
        if (fresh) this.session = { ...this.session, ...fresh };
      }
      this.schedulePost();
    } catch (error) {
      this.output.appendLine(`Could not list sessions: ${errorMessage(error)}`);
    }
  }

  private scheduleRefreshSessions(): void {
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      void this.refreshSessions();
    }, 350);
  }

  private async refreshPermissions(): Promise<void> {
    if (!this.api || !this.serverRoot) return;
    const pending = await this.api.listPendingPermissions(this.serverRoot);
    const sid = this.session?.id;
    this.permissions = sid ? pending.filter((item) => item.sessionID === sid) : [];
    this.schedulePost();
  }

  private async loadSession(sessionID: string): Promise<void> {
    if (!this.api) return;
    const token = ++this.loadToken;
    this.finalizeToken++;
    try {
      const [messages, active, pending] = await Promise.all([
        this.api.listMessages(sessionID),
        this.api.activeSessions(),
        this.serverRoot
          ? this.api.listPendingPermissions(this.serverRoot)
          : Promise.resolve<PermissionRequest[]>([]),
      ]);
      if (token !== this.loadToken) return;

      let info = this.sessions.find((item) => item.id === sessionID);
      if (!info) {
        info = await this.api.getSession(sessionID);
      }
      if (token !== this.loadToken) return;

      this.session = info;
      this.messages = messages;
      this.permissions = pending.filter((item) => item.sessionID === sessionID);
      this.busy = Boolean(active[sessionID]);
      this.retryText = undefined;
      this.stream = null;
      this.error = undefined;

      if (info.model) {
        await this.context.workspaceState.update(MODEL_KEY, info.model);
      }
      if (info.agent) {
        await this.context.workspaceState.update(AGENT_KEY, info.agent);
      }
      await this.context.workspaceState.update(LAST_SESSION_KEY, sessionID);
      this.schedulePost();
    } catch (error) {
      this.error = `Could not load session: ${errorMessage(error)}`;
      this.schedulePost();
    }
  }

  // ---------- actions ----------

  private async sendPrompt(text: string, attachments: Attachment[]): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed && !attachments.length) return;

    if (!this.api || this.serverState !== "ready") {
      this.error = "OpenCode is still starting. Try again in a moment.";
      this.schedulePost();
      return;
    }

    const api = this.api;
    let sessionID = this.session?.id;

    try {
      if (!this.session) {
        const created = await api.createSession(this.serverRoot ?? "", {
          title: titleFor(trimmed, attachments),
          model: this.currentModel(),
          agent: this.currentAgent(),
        });
        this.session = created;
        sessionID = created.id;
        this.messages = [];
        this.sessions = [created, ...this.sessions.filter((item) => item.id !== created.id)];
        await this.context.workspaceState.update(LAST_SESSION_KEY, created.id);
      }
      if (!sessionID) return;

      this.finalizeToken++;
      this.messages.push({
        id: `local_${Date.now()}`,
        type: "user",
        text: trimmed || "See the attached files.",
        time: { created: Date.now() },
        files: attachments.map((item) => ({
          uri: item.uri,
          name: item.name,
          description: item.detail,
        })),
      } as UserMessage);
      this.busy = true;
      this.error = undefined;
      this.retryText = undefined;
      this.stream = null;
      this.schedulePost();

      const files: PromptFile[] = attachments.map((item) => ({
        uri: item.uri,
        name: item.name,
        description: item.detail,
      }));
      await api.prompt(sessionID, trimmed, files);
      this.scheduleRefreshSessions();
    } catch (error) {
      this.error = `Could not send message: ${errorMessage(error)}`;
      this.busy = false;
      this.stream = null;
      this.post({
        type: "draft",
        text: trimmed,
        attachments,
      });
      if (sessionID) {
        try {
          this.messages = await api.listMessages(sessionID);
        } catch {
          // Keep the optimistic message if the session cannot be reloaded.
        }
      }
      this.schedulePost();
    }
  }

  private async stop(): Promise<void> {
    if (!this.api || !this.session) return;
    try {
      await this.api.interrupt(this.session.id);
    } catch (error) {
      this.error = `Could not stop the run: ${errorMessage(error)}`;
      this.schedulePost();
    }
  }

  private async switchModel(providerID: string, id: string): Promise<void> {
    const model: ModelRef = { providerID, id };
    await this.context.workspaceState.update(MODEL_KEY, model);
    if (this.session && this.api) {
      try {
        await this.api.switchModel(this.session.id, model);
        this.session = { ...this.session, model };
      } catch (error) {
        this.error = `Could not switch model: ${errorMessage(error)}`;
      }
    }
    this.schedulePost();
  }

  private async switchAgent(id: string): Promise<void> {
    if (id) {
      await this.context.workspaceState.update(AGENT_KEY, id);
    } else {
      await this.context.workspaceState.update(AGENT_KEY, undefined);
    }
    if (id && this.session && this.api) {
      try {
        await this.api.switchAgent(this.session.id, id);
        this.session = { ...this.session, agent: id };
      } catch (error) {
        this.error = `Could not switch agent: ${errorMessage(error)}`;
      }
    }
    this.schedulePost();
  }

  private async permissionReply(
    sessionID: string,
    requestID: string,
    decision: PermissionReply,
  ): Promise<void> {
    if (!this.api) return;
    this.permissions = this.permissions.filter((item) => item.id !== requestID);
    this.schedulePost();
    try {
      await this.api.replyPermission(sessionID, requestID, decision);
    } catch (error) {
      this.error = `Could not answer permission request: ${errorMessage(error)}`;
      this.schedulePost();
    }
  }

  private async openFile(relativePath: string): Promise<void> {
    const root = this.serverRoot ?? this.rootPath;
    if (!root) return;
    const absolute = path.isAbsolute(relativePath)
      ? relativePath
      : path.join(root, relativePath);
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(absolute));
    await vscode.window.showTextDocument(document, { preview: true });
  }

  // ---------- events ----------

  private handleEvent(event: OpenCodeEvent): void {
    const data = event.data;
    const sid = data.sessionID;

    switch (event.type) {
      case "session.created":
        this.scheduleRefreshSessions();
        break;
      case "session.deleted":
        if (sid && sid === this.session?.id) {
          this.session = undefined;
          this.messages = [];
          this.permissions = [];
          this.stream = null;
          this.busy = false;
          this.retryText = undefined;
          void this.context.workspaceState.update(LAST_SESSION_KEY, undefined);
          this.schedulePost();
        }
        this.scheduleRefreshSessions();
        break;
      case "session.renamed":
        if (sid && sid === this.session?.id && typeof data.title === "string") {
          this.session = { ...this.session, title: data.title };
        }
        this.scheduleRefreshSessions();
        this.schedulePost();
        break;
      case "session.model.selected":
        if (sid && sid === this.session?.id && data.model) {
          this.session = { ...this.session, model: data.model };
          void this.context.workspaceState.update(MODEL_KEY, data.model);
          this.schedulePost();
        }
        break;
      case "session.agent.selected":
        if (sid && sid === this.session?.id && typeof data.agent === "string") {
          this.session = { ...this.session, agent: data.agent };
          void this.context.workspaceState.update(AGENT_KEY, data.agent);
          this.schedulePost();
        }
        break;
      default:
        break;
    }

    if (!sid || sid !== this.session?.id) {
      return;
    }

    switch (event.type) {
      case "session.execution.started":
        this.busy = true;
        this.retryText = undefined;
        this.schedulePost();
        break;
      case "session.step.started":
        this.busy = true;
        this.ensureStream(data.assistantMessageID, data);
        this.schedulePost();
        break;
      case "session.step.ended":
        if (this.stream) {
          this.stream.cost = data.cost;
          this.stream.tokens = data.tokens;
          this.stream.files = data.files;
        }
        this.schedulePost();
        break;
      case "session.step.failed":
        if (this.stream) {
          this.stream.error = data.error?.message ?? "The model request failed.";
        }
        this.schedulePost();
        break;
      case "session.text.started":
        this.ensureStream(data.assistantMessageID, data).parts.push({
          kind: "text",
          text: "",
        });
        this.busy = true;
        this.schedulePost();
        break;
      case "session.text.delta": {
        if (typeof data.delta !== "string") break;
        const stream = this.ensureStream(data.assistantMessageID, data);
        const last = stream.parts[stream.parts.length - 1];
        if (last?.kind === "text") last.text += data.delta;
        else stream.parts.push({ kind: "text", text: data.delta });
        this.busy = true;
        this.schedulePost();
        break;
      }
      case "session.text.ended": {
        if (typeof data.text !== "string") break;
        const stream = this.ensureStream(data.assistantMessageID, data);
        const last = stream.parts[stream.parts.length - 1];
        if (last?.kind === "text") last.text = data.text;
        else stream.parts.push({ kind: "text", text: data.text });
        this.schedulePost();
        break;
      }
      case "session.reasoning.started":
        this.ensureStream(data.assistantMessageID, data).parts.push({
          kind: "reasoning",
          text: "",
        });
        this.schedulePost();
        break;
      case "session.reasoning.delta": {
        if (typeof data.delta !== "string") break;
        const stream = this.ensureStream(data.assistantMessageID, data);
        const last = stream.parts[stream.parts.length - 1];
        if (last?.kind === "reasoning") last.text += data.delta;
        else stream.parts.push({ kind: "reasoning", text: data.delta });
        this.schedulePost();
        break;
      }
      case "session.reasoning.ended": {
        if (typeof data.text !== "string") break;
        const stream = this.ensureStream(data.assistantMessageID, data);
        const last = stream.parts[stream.parts.length - 1];
        if (last?.kind === "reasoning") last.text = data.text;
        else stream.parts.push({ kind: "reasoning", text: data.text });
        this.schedulePost();
        break;
      }
      case "session.tool.input.started": {
        if (typeof data.id !== "string" || typeof data.name !== "string") break;
        const stream = this.ensureStream(data.assistantMessageID, data);
        stream.parts.push({
          kind: "tool",
          id: data.id,
          name: data.name,
          status: "streaming",
          input: "",
          output: "",
        });
        this.schedulePost();
        break;
      }
      case "session.tool.input.delta": {
        const tool = this.findTool(data.id);
        if (tool && typeof data.delta === "string") {
          tool.input += data.delta;
          this.schedulePost();
        }
        break;
      }
      case "session.tool.input.ended": {
        const tool = this.findTool(data.id);
        if (tool && typeof data.text === "string") {
          tool.input = prettyInput(parseMaybeJson(data.text));
          tool.status = "running";
          this.schedulePost();
        }
        break;
      }
      case "session.tool.called": {
        const tool = this.findTool(data.id);
        if (tool) {
          tool.status = "running";
          if (data.input) tool.input = prettyInput(data.input);
          this.schedulePost();
        }
        break;
      }
      case "session.tool.success": {
        const tool = this.findTool(data.id);
        if (tool) {
          tool.status = "completed";
          tool.output = contentToText(data.content ?? []);
          this.schedulePost();
        }
        break;
      }
      case "session.tool.failed": {
        const tool = this.findTool(data.id);
        if (tool) {
          tool.status = "error";
          tool.error = data.error?.message ?? "Tool failed.";
          tool.output = contentToText(data.content ?? []);
          this.schedulePost();
        }
        break;
      }
      case "session.retry.scheduled":
        this.busy = true;
        this.retryText =
          typeof data.attempt === "number"
            ? `Retrying (attempt ${data.attempt})…`
            : "Retrying…";
        this.schedulePost();
        break;
      case "session.status": {
        const status = data.status;
        if (status) {
          this.busy = status.type !== "idle";
          this.retryText = status.type === "retry" ? status.message : undefined;
          this.schedulePost();
          if (status.type === "idle") this.scheduleFinalize();
        }
        break;
      }
      case "permission.asked": {
        if (
          typeof data.id === "string" &&
          typeof data.action === "string" &&
          Array.isArray(data.resources)
        ) {
          const request: PermissionRequest = {
            id: data.id,
            sessionID: sid,
            action: data.action,
            resources: data.resources,
            save: data.save,
            metadata: data.metadata,
            message: data.message,
          };
          if (!this.permissions.some((item) => item.id === request.id)) {
            this.permissions.push(request);
            this.schedulePost();
            if (vscode.workspace.getConfiguration("opencode").get<boolean>("autoApprove")) {
              void this.permissionReply(sid, request.id, "once");
            }
          }
        }
        break;
      }
      case "permission.replied":
        if (typeof data.requestID === "string") {
          this.permissions = this.permissions.filter((item) => item.id !== data.requestID);
          this.schedulePost();
        }
        break;
      case "session.idle":
      case "session.execution.succeeded":
      case "session.execution.failed":
      case "session.execution.interrupted":
        this.busy = false;
        this.retryText = undefined;
        this.schedulePost();
        this.scheduleFinalize();
        break;
      default:
        break;
    }
  }

  private ensureStream(
    assistantMessageID: string | undefined,
    data?: OpenCodeEvent["data"],
  ): StreamState {
    if (!this.stream || (assistantMessageID && this.stream.id !== assistantMessageID)) {
      this.stream = { id: assistantMessageID ?? `stream_${Date.now()}`, parts: [] };
    }
    if (data?.model) this.stream.model = data.model;
    if (typeof data?.agent === "string") this.stream.agent = data.agent;
    return this.stream;
  }

  private findTool(id: string | undefined): ViewPartTool | undefined {
    if (!id || !this.stream) return undefined;
    for (const part of this.stream.parts) {
      if (part.kind === "tool" && part.id === id) return part;
    }
    return undefined;
  }

  private scheduleFinalize(): void {
    const token = ++this.finalizeToken;
    setTimeout(() => {
      if (token !== this.finalizeToken || this.disposed) return;
      const api = this.api;
      const session = this.session;
      if (!api || !session) return;
      void api
        .listMessages(session.id)
        .then((messages) => {
          if (token !== this.finalizeToken) return;
          this.messages = messages;
          this.stream = null;
          this.schedulePost();
          this.scheduleRefreshSessions();
        })
        .catch(() => {
          // The stream remains visible; a later resync will reconcile it.
        });
    }, 300);
  }

  // ---------- state ----------

  private currentModel(): ModelRef | undefined {
    const stored = this.context.workspaceState.get<ModelRef>(MODEL_KEY);
    if (stored && this.modelExists(stored)) return stored;
    if (this.session?.model) return this.session.model;
    const first = this.models.find((model) => model.enabled);
    return first ? { providerID: first.providerID, id: first.modelID } : undefined;
  }

  private modelExists(ref: ModelRef): boolean {
    return this.models.some(
      (model) => model.providerID === ref.providerID && model.modelID === ref.id,
    );
  }

  private currentAgent(): string | undefined {
    const stored = this.context.workspaceState.get<string>(AGENT_KEY);
    if (stored && this.agents.some((agent) => agent.id === stored)) return stored;
    return this.session?.agent;
  }

  private getViewState(): ViewState {
    const showReasoning = vscode.workspace
      .getConfiguration("opencode")
      .get<boolean>("showReasoning") ?? true;
    const model = this.currentModel();
    const agent = this.currentAgent();
    const stream = this.streamToView(showReasoning);

    return {
      ready: this.serverState === "ready" && Boolean(this.api),
      serverState: this.serverState,
      error: this.error,
      root: this.serverRoot ?? this.rootPath,
      cwdName: this.serverRoot ? path.basename(this.serverRoot) : undefined,
      busy: this.busy,
      status:
        this.serverState === "starting"
          ? "Starting…"
          : this.serverState === "error"
            ? "Offline"
            : this.busy
              ? "Working…"
              : "Ready",
      retry: this.retryText,
      session: this.session
        ? {
            id: this.session.id,
            title: this.session.title || "New chat",
            model: modelLabel(this.models, this.session.model),
          }
        : undefined,
      sessions: this.sessions
        .filter((item) => !item.parentID)
        .map((item) => ({
          id: item.id,
          title: item.title || "Untitled chat",
          updated: item.time.updated,
        })),
      models: this.models
        .filter((item) => item.enabled)
        .map((item) => ({
          key: `${item.providerID}/${item.modelID}`,
          name: item.name,
          providerID: item.providerID,
          id: item.modelID,
        })),
      agents: this.agents.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
      })),
      selectedModel: model ? `${model.providerID}/${model.id}` : undefined,
      selectedAgent: agent,
      messages: toViewMessages(this.messages, this.models, showReasoning),
      stream,
      permissions: this.permissions,
      hasModels: this.models.some((item) => item.enabled),
      showReasoning,
    };
  }

  private streamToView(showReasoning: boolean): ViewMessage | undefined {
    const stream = this.stream;
    if (!stream) return undefined;
    const parts = stream.parts
      .filter((part) => showReasoning || part.kind !== "reasoning")
      .filter((part) => part.kind !== "text" || part.text.length > 0)
      .map((part) => ({ ...part }));
    const hasContent = parts.length > 0 || Boolean(stream.error) || Boolean(stream.cost);
    if (!hasContent) return undefined;

    return {
      id: stream.id,
      role: "assistant",
      time: Date.now(),
      parts,
      model: modelLabel(this.models, stream.model),
      cost: stream.cost,
      tokens: tokenTotal(stream.tokens),
      files: stream.files,
      error: stream.error,
      streaming: this.busy,
    };
  }

  private schedulePost(): void {
    if (this.postTimer || !this.view) return;
    this.postTimer = setTimeout(() => {
      this.postTimer = undefined;
      this.postState();
    }, 30);
  }

  private postState(): void {
    if (!this.view || !this.webviewReady) return;
    void this.view.webview.postMessage({ type: "state", state: this.getViewState() });
  }

  private post(message: unknown): void {
    if (!this.view) return;
    void this.view.webview.postMessage(message);
  }

  private async attach(attachment: Attachment): Promise<void> {
    this.pendingAttachments.push(attachment);
    await this.openChat();
    this.flushAttachments();
  }

  private flushAttachments(): void {
    if (!this.webviewReady) return;
    for (const attachment of this.pendingAttachments.splice(0)) {
      this.post({ type: "attachment", attachment });
    }
  }

  // ---------- html ----------

  private html(webview: vscode.Webview): string {
    const nonce = getNonce();
    const script = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "main.js"),
    );
    const style = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "main.css"),
    );

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <link rel="stylesheet" href="${style}" />
  <title>OpenCode</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}

// ---------- helpers ----------

function getNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let value = "";
  for (let i = 0; i < 32; i++) {
    value += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return value;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return "OpenCode rejected the server credentials. Try restarting the server.";
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

function titleFor(text: string, attachments: Attachment[]): string {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim())?.trim();
  if (firstLine) return firstLine.length > 60 ? `${firstLine.slice(0, 57)}…` : firstLine;
  return attachments[0]?.name ? `Review ${attachments[0].name}` : "New chat";
}

function attachmentFromEditor(editor: vscode.TextEditor): Attachment {
  const document = editor.document;
  const selection = editor.selection;
  const fileUrl = pathToFileURL(document.uri.fsPath);
  const relative = vscode.workspace.asRelativePath(document.uri, false);
  const name = path.basename(document.uri.fsPath);

  if (!selection.isEmpty) {
    const startLine = selection.start.line + 1;
    const endLine = selection.end.line + (selection.end.character > 0 ? 1 : 0);
    fileUrl.search = `?start=${startLine}&end=${Math.max(startLine, endLine)}`;
    return {
      uri: fileUrl.href,
      name,
      detail: `${relative} · L${startLine}–${Math.max(startLine, endLine)}`,
    };
  }

  return { uri: fileUrl.href, name, detail: relative };
}

function normalizeAttachments(value: unknown): Attachment[] {
  if (!Array.isArray(value)) return [];
  const attachments: Attachment[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.uri !== "string" || !record.uri.startsWith("file:")) continue;
    attachments.push({
      uri: record.uri,
      name: typeof record.name === "string" ? record.name : path.basename(record.uri),
      detail: typeof record.detail === "string" ? record.detail : undefined,
    });
  }
  return attachments;
}

function modelLabel(models: ModelInfo[], ref?: ModelRef): string | undefined {
  if (!ref) return undefined;
  const model = models.find(
    (item) => item.providerID === ref.providerID && item.modelID === ref.id,
  );
  return model ? model.name : `${ref.providerID}/${ref.id}`;
}

function toViewMessages(
  messages: SessionMessage[],
  models: ModelInfo[],
  showReasoning: boolean,
): ViewMessage[] {
  const result: ViewMessage[] = [];
  for (const message of messages) {
    if (message.type === "user") {
      const user = message as UserMessage;
      result.push({
        id: user.id,
        role: "user",
        time: user.time.created,
        text: user.text,
        files: (user.files ?? []).map(
          (file) => file.name || path.basename(file.uri.split("?")[0]),
        ),
      });
      continue;
    }

    if (message.type === "assistant") {
      const assistant = message as AssistantMessage;
      const parts: ViewPart[] = [];
      for (const part of assistant.content) {
        if (part.type === "text") {
          if (part.text.trim()) parts.push({ kind: "text", text: part.text });
        } else if (part.type === "reasoning") {
          if (showReasoning && part.text.trim()) {
            parts.push({ kind: "reasoning", text: part.text });
          }
        } else if (part.type === "tool") {
          parts.push(toolToView(part));
        }
      }
      if (!parts.length && !assistant.error) continue;
      result.push({
        id: assistant.id,
        role: "assistant",
        time: assistant.time.created,
        parts,
        model: modelLabel(models, assistant.model),
        cost: assistant.cost,
        tokens: tokenTotal(assistant.tokens),
        files: assistant.snapshot?.files,
        error: assistant.error?.message,
      });
      continue;
    }

    if (message.type === "shell") {
      const shell = message as ShellMessage;
      result.push({
        id: shell.id,
        role: "shell",
        time: shell.time.created,
        command: shell.command,
        output: shell.output?.output ?? "",
        status: shell.status,
        exit: shell.exit,
      });
      continue;
    }

    if (message.type === "idle") {
      const idle = message as { outcome?: string; error?: { message?: string } };
      if (idle.outcome && idle.outcome !== "succeeded") {
        const detail = idle.error?.message ? ` ${idle.error.message}` : "";
        result.push({
          id: message.id,
          role: "notice",
          time: message.time.created,
          text:
            idle.outcome === "interrupted"
              ? "Run interrupted."
              : `Run failed.${detail}`,
        });
      }
      continue;
    }

    if (message.type === "compaction") {
      result.push({
        id: message.id,
        role: "notice",
        time: message.time.created,
        text: "Context compacted.",
      });
    }
  }
  return result;
}

function toolToView(tool: ToolPart): ViewPartTool {
  const state = tool.state;
  const base: ViewPartTool = {
    kind: "tool",
    id: tool.id,
    name: tool.name,
    status: state.status,
    input: "",
    output: "",
  };

  if (state.status === "streaming") {
    base.input = state.input;
    return base;
  }

  base.input = prettyInput(state.input);
  if (state.status === "completed" || state.status === "error") {
    base.output = contentToText(state.content ?? []);
  }
  if (state.status === "error") {
    base.error = state.error.message;
  }
  return base;
}

function contentToText(content: ToolContent[]): string {
  const chunks: string[] = [];
  for (const item of content) {
    if (item.type === "text") chunks.push(item.text);
    else chunks.push(`[file] ${item.name || item.uri}`);
  }
  return truncate(chunks.join("\n"), 30_000);
}

function prettyInput(input: unknown): string {
  try {
    return truncate(JSON.stringify(input, null, 2) ?? "", 20_000);
  } catch {
    return truncate(String(input), 20_000);
  }
}

function parseMaybeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function truncate(value: string, length: number): string {
  if (value.length <= length) return value;
  return `${value.slice(0, length)}\n… truncated`;
}
