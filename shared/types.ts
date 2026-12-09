export type ThemeMode = 'system' | 'light' | 'dark';
export type ThreadMode = 'local' | 'worktree';
export type PermissionMode = 'ask' | 'auto-edit' | 'full-auto';
export type ThreadStatus = 'idle' | 'running' | 'waiting-approval' | 'error';

export interface Project {
  id: string;
  name: string;
  path: string;
  isGitRepo: boolean;
  defaultBranch?: string;
  addedAt: number;
  lastOpenedAt: number;
}

export interface Thread {
  id: string;
  projectId: string;
  title: string;
  cwd: string;
  mode: ThreadMode;
  worktreeBranch?: string;
  worktreePath?: string;
  agentName?: string;
  modelId?: string;
  permissionMode: PermissionMode;
  status: ThreadStatus;
  createdAt: number;
  updatedAt: number;
  acpSessionId?: string;
  lastError?: string;
}

export interface ToolLocation {
  path: string;
  line?: number;
}

export interface ToolDiffBlock {
  path: string;
  oldText?: string;
  newText?: string;
}

export interface PlanEntry {
  content: string;
  priority?: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export type TimelineItem =
  | {
      id: string;
      kind: 'user';
      text: string;
      createdAt: number;
    }
  | {
      id: string;
      kind: 'assistant';
      text: string;
      thinking?: string;
      isStreaming?: boolean;
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      kind: 'tool_call';
      toolCallId: string;
      title: string;
      toolKind?: string;
      status: 'pending' | 'in_progress' | 'completed' | 'failed';
      rawInput?: string;
      rawOutput?: string;
      locations?: ToolLocation[];
      diffs?: ToolDiffBlock[];
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      kind: 'plan';
      entries: PlanEntry[];
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      kind: 'system';
      level: 'info' | 'warning' | 'error';
      text: string;
      createdAt: number;
    };

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: string;
}

export interface PermissionRequest {
  requestId: string;
  threadId: string;
  sessionId: string;
  toolCallId?: string;
  title: string;
  description?: string;
  toolKind?: string;
  rawInput?: string;
  options: PermissionOption[];
  createdAt: number;
}

export interface QueuedPrompt {
  id: string;
  threadId: string;
  text: string;
  createdAt: number;
}

export interface SlashCommand {
  name: string;
  description: string;
  source: 'acp' | 'skill' | 'steering' | 'agent' | 'builtin';
  filePath?: string;
  argumentHint?: string;
}

export interface KiroSkill {
  name: string;
  description: string;
  scope: 'user' | 'project';
  filePath: string;
}

export interface KiroAgent {
  name: string;
  description: string;
  scope: 'builtin' | 'user' | 'project';
  filePath?: string;
  model?: string;
}

export interface KiroModelOption {
  id: string;
  name: string;
  description?: string;
}

export interface KiroEnvironment {
  installed: boolean;
  binaryPath: string | null;
  version: string | null;
  authenticated: boolean;
  accountSummary: string | null;
  acpSupported: boolean;
  error?: string;
}

export interface GitFileChange {
  path: string;
  oldPath?: string;
  status: 'M' | 'A' | 'D' | 'R' | '?' | 'U';
  staged: boolean;
  additions: number;
  deletions: number;
}

export interface GitStatusSummary {
  isGitRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  files: GitFileChange[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface GitWorktreeInfo {
  path: string;
  head: string;
  branch?: string;
  isMain: boolean;
}

export interface WorkspaceFileEntry {
  name: string;
  relativePath: string;
  fullPath: string;
  isDirectory: boolean;
  size?: number;
}

export interface AppSettings {
  theme: ThemeMode;
  kiroBinaryPath: string;
  defaultAgent: string;
  defaultPermissionMode: PermissionMode;
  fontSize: number;
  autoRefreshDiff: boolean;
}

export interface PersistedState {
  projects: Project[];
  threads: Thread[];
  timelines: Record<string, TimelineItem[]>;
  settings: AppSettings;
}

export interface ThreadStreamEvent {
  threadId: string;
  type:
    | 'status'
    | 'timeline_upsert'
    | 'timeline_append_text'
    | 'timeline_append_thinking'
    | 'permission_request'
    | 'permission_resolved'
    | 'available_commands'
    | 'models_updated'
    | 'turn_complete'
    | 'error'
    | 'queue_updated';
  payload: unknown;
}

export interface TerminalEvent {
  terminalId: string;
  type: 'data' | 'exit';
  data?: string;
  exitCode?: number;
}

export type KiroLoginMethod = 'google' | 'github' | 'builder-id' | 'terminal';

export interface KiroLoginEvent {
  status: 'running' | 'success' | 'error';
  message: string;
  output?: string;
  authUrl?: string;
  userCode?: string;
}
