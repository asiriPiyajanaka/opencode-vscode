export interface ModelRef {
  id: string;
  providerID: string;
  variant?: string;
}

export interface TokenUsage {
  input: number;
  output: number;
  reasoning: number;
  cache: { read: number; write: number };
}

export interface SessionInfo {
  id: string;
  parentID?: string;
  projectID: string;
  agent?: string;
  model?: ModelRef;
  cost: number;
  tokens: TokenUsage;
  time: {
    created: number;
    updated: number;
    busy?: number;
    idle?: number;
    viewed?: number;
    archived?: number;
  };
  title?: string;
  location: { directory: string };
  revert?: unknown;
}

export interface TextPart {
  type: "text";
  text: string;
}

export interface ReasoningPart {
  type: "reasoning";
  text: string;
  time?: { created: number; completed?: number };
}

export type ToolContent =
  | { type: "text"; text: string }
  | { type: "file"; uri: string; mime: string; name?: string | null };

export type ToolState =
  | { status: "streaming"; input: string }
  | { status: "running"; input: Record<string, unknown>; metadata?: Record<string, unknown> }
  | {
      status: "completed";
      input: Record<string, unknown>;
      content: ToolContent[];
      metadata?: Record<string, unknown>;
    }
  | {
      status: "error";
      input: Record<string, unknown>;
      error: { type: string; message: string; status?: number };
      content?: ToolContent[];
      metadata?: Record<string, unknown>;
    };

export interface ToolPart {
  type: "tool";
  id: string;
  name: string;
  executed?: boolean;
  state: ToolState;
  time?: { created: number; ran?: number; completed?: number };
}

export interface StructuredError {
  type: string;
  message: string;
  status?: number;
  response?: { body: string };
}

export interface AssistantMessage {
  id: string;
  type: "assistant";
  agent: string;
  model: ModelRef;
  time: { created: number; firstToken?: number; streamed?: number; completed?: number };
  content: Array<TextPart | ReasoningPart | ToolPart>;
  finish?: string;
  cost?: number;
  tokens?: TokenUsage;
  error?: StructuredError;
  snapshot?: { start?: string; end?: string; files?: string[] };
}

export interface InboxFile {
  uri: string;
  name?: string;
  description?: string;
}

export interface UserMessage {
  id: string;
  type: "user";
  text: string;
  time: { created: number };
  files?: InboxFile[];
}

export interface ShellMessage {
  id: string;
  type: "shell";
  time: { created: number; completed?: number };
  command: string;
  status: "running" | "exited" | "timeout" | "killed";
  exit?: number | string;
  output?: { output: string; cursor: number; size: number; truncated: boolean };
}

export interface NoticeMessage {
  id: string;
  type: string;
  time: { created: number };
  outcome?: string;
  error?: StructuredError;
  [key: string]: unknown;
}

export type SessionMessage =
  | UserMessage
  | AssistantMessage
  | ShellMessage
  | NoticeMessage;

export interface ModelInfo {
  id: string;
  modelID: string;
  providerID: string;
  name: string;
  family?: string;
  enabled: boolean;
  status?: string;
  capabilities?: { reasoning?: boolean; toolcall?: boolean };
  variants?: Array<{ id: string; name?: string }>;
  limit?: { context: number; output: number };
}

export interface AgentInfo {
  id: string;
  name: string;
  description?: string;
  mode: "subagent" | "primary" | "all";
  hidden: boolean;
  model?: ModelRef;
}

export interface PermissionRequest {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  save?: string[];
  metadata?: Record<string, unknown>;
  message?: string;
}

export type PermissionReply = "once" | "always" | "reject";

export interface OpenCodeEvent {
  id?: string;
  created?: number;
  type: string;
  location?: { directory: string };
  data: Record<string, unknown> & {
    sessionID?: string;
    assistantMessageID?: string;
    delta?: string;
    text?: string;
    ordinal?: number;
    id?: string;
    name?: string;
    input?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    content?: ToolContent[];
    error?: StructuredError;
    model?: ModelRef;
    agent?: string;
    message?: string;
    title?: string;
    status?: { type: string; message?: string; attempt?: number };
    cost?: number;
    tokens?: TokenUsage;
    files?: string[];
    decision?: PermissionReply;
    requestID?: string;
    reply?: PermissionReply;
    action?: string;
    resources?: string[];
    save?: string[];
    attempt?: number;
    next?: number;
    reason?: string;
  };
}

export interface ServerInfo {
  baseUrl: string;
  password: string;
}

export interface ModelSummary {
  key: string;
  name: string;
  providerID: string;
  id: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  updated: number;
}

export interface ViewPartTool {
  kind: "tool";
  id: string;
  name: string;
  status: "streaming" | "running" | "completed" | "error";
  input: string;
  output: string;
  error?: string;
}

export type ViewPart =
  | { kind: "text"; text: string }
  | { kind: "reasoning"; text: string }
  | ViewPartTool;

export type ViewMessage =
  | {
      id: string;
      role: "user";
      time: number;
      text: string;
      files: string[];
    }
  | {
      id: string;
      role: "assistant";
      time: number;
      parts: ViewPart[];
      model?: string;
      cost?: number;
      tokens?: number;
      files?: string[];
      error?: string;
      streaming?: boolean;
    }
  | {
      id: string;
      role: "shell";
      time: number;
      command: string;
      output: string;
      status: string;
      exit?: number | string;
    }
  | {
      id: string;
      role: "notice";
      time: number;
      text: string;
    };

export interface ViewState {
  ready: boolean;
  serverState: "starting" | "ready" | "error";
  error?: string;
  root?: string;
  cwdName?: string;
  busy: boolean;
  status?: string;
  retry?: string;
  session?: { id: string; title: string; model?: string };
  sessions: SessionSummary[];
  models: ModelSummary[];
  agents: Array<{ id: string; name: string; description?: string }>;
  selectedModel?: string;
  selectedAgent?: string;
  messages: ViewMessage[];
  stream?: ViewMessage;
  permissions: PermissionRequest[];
  hasModels: boolean;
  showReasoning: boolean;
}
