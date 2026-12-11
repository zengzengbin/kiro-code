export type ThemeMode = 'system' | 'light' | 'dark';
export type ThreadMode = 'local' | 'worktree';
export type PermissionMode = 'ask' | 'auto-edit' | 'full-auto';
export type ThreadStatus = 'idle' | 'running' | 'waiting-approval' | 'compacting' | 'error';

export type CompactRejectReason = 'not_started' | 'already_compacting' | 'busy' | 'failed';

export interface CompactSessionResult {
  ok: boolean;
  reason?: CompactRejectReason;
  compactionCount?: number;
}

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
  effortLevel?: string;
  /** User-chosen context window cap in tokens (clamped <= model max) */
  contextLimitTokens?: number;
  permissionMode: PermissionMode;
  status: ThreadStatus;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
  /** True once the user manually renamed this session so auto-naming won't overwrite it */
  titleLocked?: boolean;
  /** True once semantic auto-naming has produced a compliant title */
  autoTitled?: boolean;
  acpSessionId?: string;
  creditsUsed?: number;
  /** Most recent conversation turn's credit usage (excludes background auto-title calls) */
  lastTurnCredits?: number;
  /** Most recent conversation turn's elapsed time in milliseconds */
  lastTurnElapsedMs?: number;
  /** Number of times context compaction has occurred in this session */
  compactionCount?: number;
  /** Last known context occupancy snapshot persisted across restarts & idle ACP process recycles */
  contextUsage?: ThreadContextUsage;
  lastError?: string;
}

export interface ContextBreakdownCategory {
  tokens: number;
  percent: number;
}

export interface ContextFileItem {
  name: string;
  uri?: string;
  tokens: number;
  percent: number;
  progressivelyLoaded?: boolean;
}

export interface ThreadContextUsage {
  usagePercentage: number;
  summarizationThreshold: number;
  totalTokens: number;
  modelMaxTokens: number;
  effectiveLimitTokens: number;
  effectivePercentage: number;
  autoCompactThreshold: number;
  compactionCount?: number;
  breakdown: {
    contextFiles: ContextBreakdownCategory & { items: ContextFileItem[] };
    tools: ContextBreakdownCategory & { builtinTokens: number; mcpTokens: number };
    memory: ContextBreakdownCategory;
    kiroResponses: ContextBreakdownCategory;
    yourPrompts: ContextBreakdownCategory;
    sessionFiles: ContextBreakdownCategory;
    /** Tool call results, thinking blocks, and conversation context delta not itemized in Kiro raw breakdown.tokens */
    toolResults?: ContextBreakdownCategory;
  };
  updatedAt: number;
}

export interface CreditUsageRecord {
  id: string;
  threadId: string;
  threadTitle: string;
  modelId: string;
  credits: number;
  elapsedMs?: number;
  timestamp: number;
}

export interface BonusCreditPool {
  name: string;
  used: number;
  limit: number;
  daysLeft?: number;
}

export interface QuotaPlanSettings {
  planName: string;
  monthlyCreditLimit: number;
  planUsedAtSync: number;
  billingCycleStartDay: number;
  resetsOnLabel?: string;
  bonusPools: BonusCreditPool[];
  /** Manual extra offset if user wants fine-grained calibration */
  manualBaselineUsed: number;
  /** Timestamp when official app.kiro.dev quota or manual calibration was last synced */
  syncedAt?: number;
}

export interface UsageSummary {
  synced: boolean;
  planName: string;
  resetsOnLabel?: string;
  todayCredits: number;
  cycleCredits: number;
  totalCredits: number;
  planUsed: number;
  planLimit: number;
  bonusPools: Array<BonusCreditPool & { remaining: number }>;
  bonusTotalLimit: number;
  bonusTotalUsed: number;
  bonusTotalRemaining: number;
  remainingCredits: number;
  monthlyLimit: number;
  syncedAt?: number;
  byModel: Array<{ modelId: string; credits: number; turns: number }>;
  recentRecords: CreditUsageRecord[];
}

export interface StorageDiskSummary {
  archivedThreadCount: number;
  activeThreadCount: number;
  archivedTimelineBytes: number;
  stateFileBytes: number;
  kiroSessionsBytes: number;
  kiroLogsBytes: number;
  oldKiroSessionsCount: number;
  oldKiroSessionsBytes: number;
  oldKiroLogsCount: number;
  oldKiroLogsBytes: number;
  totalCleanableBytes: number;
}

export interface CleanupResult {
  removedArchivedThreads: number;
  removedKiroSessionFiles: number;
  removedKiroLogFiles: number;
  freedBytes: number;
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

/** Pending image pasted/dropped/picked in renderer before saving to appData */
export interface ImageAttachmentInput {
  id: string;
  name: string;
  mimeType: string;
  /** Raw base64 payload (without data:...;base64, prefix) */
  dataBase64: string;
  sizeBytes?: number;
}

/** Persisted image attachment saved under userData/kiro-code-data/attachments/<threadId>/ */
export interface ImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  filePath: string;
  sizeBytes: number;
}

export type TimelineItem =
  | {
      id: string;
      kind: 'user';
      text: string;
      images?: ImageAttachment[];
      createdAt: number;
    }
  | {
      id: string;
      kind: 'assistant';
      text: string;
      thinking?: string;
      thinkingStartedAt?: number;
      thinkingDurationMs?: number;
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
      /** True when this tool_call is a Sub-agent invocation root card */
      isSubAgent?: boolean;
      /** Kiro _meta.kiro.agentSubtaskId linking parent sub-agent and its internal steps */
      agentSubtaskId?: string;
      /** Streamed internal thinking belonging to this sub-agent */
      subAgentThinking?: string;
      /** Streamed intermediate text belonging to this sub-agent */
      subAgentText?: string;
      createdAt: number;
      updatedAt: number;
    }
  | {
      id: string;
      kind: 'plan';
      entries: PlanEntry[];
      agentSubtaskId?: string;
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
  subAgentId?: string;
  subAgentName?: string;
  options: PermissionOption[];
  createdAt: number;
}

export interface QueuedPrompt {
  id: string;
  threadId: string;
  text: string;
  images?: ImageAttachment[];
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
  contextWindowTokens?: number;
  rateMultiplier?: number;
  rateUnit?: string;
  effortLevels?: string[];
  defaultEffortLevel?: string;
}

export interface KiroEnvironment {
  installed: boolean;
  binaryPath: string | null;
  version: string | null;
  authenticated: boolean;
  accountSummary: string | null;
  accountProvider?: string | null;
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
  defaultModel: string;
  /** Last reasoning effort the user picked; applied to new threads */
  defaultEffortLevel?: string;
  defaultContextLimitTokens?: number;
  autoCompactThresholdPercent: number;
  defaultPermissionMode: PermissionMode;
  fontSize: number;
  autoRefreshDiff: boolean;
  /** Show Windows desktop toast notifications when a background task finishes or needs input/approval */
  desktopNotifications?: boolean;
  autoArchiveDays: 0 | 7 | 14 | 30;
  autoCleanLogsDays: 0 | 7 | 14 | 30;
  quotaPlan: QuotaPlanSettings;
}

export interface PersistedState {
  projects: Project[];
  threads: Thread[];
  timelines: Record<string, TimelineItem[]>;
  usageRecords: CreditUsageRecord[];
  settings: AppSettings;
}

export interface ThreadStreamEvent {
  threadId: string;
  type:
    | 'status'
    | 'title_updated'
    | 'timeline_upsert'
    | 'timeline_append_text'
    | 'timeline_append_thinking'
    | 'permission_request'
    | 'permission_resolved'
    | 'available_commands'
    | 'models_updated'
    | 'effort_updated'
    | 'context_usage'
    | 'compaction_updated'
    | 'credit_usage'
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

export interface ActiveRunningThreadSummary {
  threadId: string;
  title: string;
  status: 'running' | 'waiting-approval' | 'compacting';
  queuedCount: number;
}
