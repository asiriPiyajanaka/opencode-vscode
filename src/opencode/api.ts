import {
  AgentInfo,
  ModelInfo,
  ModelRef,
  OpenCodeEvent,
  PermissionReply,
  PermissionRequest,
  ServerInfo,
  SessionInfo,
  SessionMessage,
  TokenUsage,
} from "./types";

export class ApiError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string) {
    super(extractApiMessage(body) || `OpenCode returned HTTP ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

function extractApiMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const message = parsed.message ?? parsed.error ?? parsed._tag;
    if (typeof message === "string") return message;
  } catch {
    // Not JSON.
  }
  return body.trim().slice(0, 500);
}

export interface PromptFile {
  uri: string;
  name?: string;
  description?: string;
}

export interface CreateSessionOptions {
  title?: string;
  model?: ModelRef;
  agent?: string;
}

export class OpenCodeApi {
  private readonly baseUrl: string;
  private readonly auth: string;

  constructor(server: ServerInfo) {
    this.baseUrl = server.baseUrl.replace(/\/+$/, "");
    this.auth = `Basic ${Buffer.from(`opencode:${server.password}`).toString("base64")}`;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      authorization: this.auth,
      accept: "application/json",
      ...extra,
    };
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: this.headers(body === undefined ? undefined : { "content-type": "application/json" }),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    if (!response.ok) {
      throw new ApiError(response.status, text);
    }
    if (!text) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  async listSessions(directory: string, limit = 40): Promise<SessionInfo[]> {
    const query = new URLSearchParams({ directory, limit: String(limit), order: "desc" });
    const result = await this.request<{ data: SessionInfo[] }>("GET", `/api/session?${query}`);
    return result.data;
  }

  async getSession(sessionID: string): Promise<SessionInfo> {
    const result = await this.request<{ data: SessionInfo }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}`,
    );
    return result.data;
  }

  async createSession(directory: string, options: CreateSessionOptions = {}): Promise<SessionInfo> {
    const body: Record<string, unknown> = { location: { directory } };
    if (options.title) body.title = options.title;
    if (options.model) body.model = options.model;
    if (options.agent) body.agent = options.agent;
    const result = await this.request<{ data: SessionInfo }>("POST", "/api/session", body);
    return result.data;
  }

  /**
   * The API paginates from the requested end, so ask for the newest page and
   * return it oldest-first for rendering.
   */
  async listMessages(sessionID: string, limit = 200): Promise<SessionMessage[]> {
    const query = new URLSearchParams({ order: "desc", limit: String(limit) });
    const result = await this.request<{ data: SessionMessage[] }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}/message?${query}`,
    );
    return result.data.slice().reverse();
  }

  async prompt(sessionID: string, text: string, files: PromptFile[] = []): Promise<void> {
    const body: Record<string, unknown> = { text };
    if (files.length) body.files = files;
    await this.request(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/prompt`,
      body,
    );
  }

  async interrupt(sessionID: string): Promise<{ interrupted: boolean }> {
    return this.request<{ interrupted: boolean }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/interrupt`,
    );
  }

  async deleteSession(sessionID: string): Promise<void> {
    await this.request("DELETE", `/api/session/${encodeURIComponent(sessionID)}`);
  }

  async switchModel(sessionID: string, model: ModelRef): Promise<void> {
    await this.request(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/model`,
      { model },
    );
  }

  async switchAgent(sessionID: string, agent: string): Promise<void> {
    await this.request(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/agent`,
      { agent },
    );
  }

  async listModels(directory: string): Promise<ModelInfo[]> {
    const query = new URLSearchParams({ "location[directory]": directory });
    const result = await this.request<{ data: ModelInfo[] }>("GET", `/api/model?${query}`);
    return result.data;
  }

  async listAgents(directory: string): Promise<AgentInfo[]> {
    const query = new URLSearchParams({ "location[directory]": directory });
    const result = await this.request<{ data: AgentInfo[] }>("GET", `/api/agent?${query}`);
    return result.data;
  }

  async listPendingPermissions(directory: string): Promise<PermissionRequest[]> {
    const query = new URLSearchParams({ "location[directory]": directory });
    const result = await this.request<{ data: PermissionRequest[] }>(
      "GET",
      `/api/permission/request?${query}`,
    );
    return result.data;
  }

  async replyPermission(
    sessionID: string,
    requestID: string,
    decision: PermissionReply,
  ): Promise<void> {
    await this.request(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/permission/${encodeURIComponent(requestID)}/reply`,
      { decision },
    );
  }

  async activeSessions(): Promise<Record<string, unknown>> {
    const result = await this.request<{ data: Record<string, unknown> }>(
      "GET",
      "/api/session/active",
    );
    return result.data;
  }

  async *events(signal?: AbortSignal): AsyncGenerator<OpenCodeEvent> {
    const response = await fetch(`${this.baseUrl}/api/event`, {
      headers: this.headers({ accept: "text/event-stream" }),
      signal,
    });

    if (!response.ok) {
      throw new ApiError(response.status, await response.text());
    }
    if (!response.body) {
      throw new Error("OpenCode event stream has no body");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event = parseSseBlock(block);
          if (event) yield event;
          boundary = buffer.indexOf("\n\n");
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}

function parseSseBlock(block: string): OpenCodeEvent | undefined {
  const dataLines: string[] = [];
  let eventName: string | undefined;

  for (const rawLine of block.split("\n")) {
    const line = rawLine.trimEnd();
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
      continue;
    }
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (!dataLines.length) return undefined;
  const raw = dataLines.join("\n");

  try {
    const parsed = JSON.parse(raw) as OpenCodeEvent & { event?: string; data?: unknown };
    if (typeof parsed.type !== "string") {
      if (typeof parsed.event === "string") {
        parsed.type = parsed.event;
      } else if (eventName) {
        parsed.type = eventName;
      } else {
        return undefined;
      }
    }
    if (!parsed.data || typeof parsed.data !== "object") {
      parsed.data = {};
    }
    return parsed;
  } catch {
    return undefined;
  }
}

export function tokenTotal(tokens?: TokenUsage): number | undefined {
  if (!tokens) return undefined;
  return tokens.input + tokens.output + tokens.reasoning;
}
