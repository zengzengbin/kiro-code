import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { AppSettings, PersistedState, Project, Thread, TimelineItem } from '@shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  kiroBinaryPath: '',
  defaultAgent: 'kiro_default',
  defaultPermissionMode: 'ask',
  fontSize: 14,
  autoRefreshDiff: true,
};

function createEmptyState(): PersistedState {
  return {
    projects: [],
    threads: [],
    timelines: {},
    settings: { ...DEFAULT_SETTINGS },
  };
}

export class AppStore {
  private readonly filePath: string;
  private state: PersistedState;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(customDir?: string) {
    const dir = customDir || path.join(app.getPath('userData'), 'kiro-code-data');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'state.json');
    this.state = this.load();
  }

  private load(): PersistedState {
    try {
      if (!fs.existsSync(this.filePath)) {
        return createEmptyState();
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const threads = (parsed.threads || []).map((t) => ({
        ...t,
        // Never restore stale running state across restarts
        status: t.status === 'running' || t.status === 'waiting-approval' ? 'idle' : t.status,
      }));
      return {
        projects: parsed.projects || [],
        threads,
        timelines: parsed.timelines || {},
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      };
    } catch {
      return createEmptyState();
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.flush();
    }, 250);
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  getState(): PersistedState {
    return this.state;
  }

  getSettings(): AppSettings {
    return this.state.settings;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.state.settings = { ...this.state.settings, ...patch };
    this.scheduleSave();
    return this.state.settings;
  }

  getProjects(): Project[] {
    return this.state.projects;
  }

  upsertProject(project: Project): Project {
    const idx = this.state.projects.findIndex((p) => p.id === project.id || p.path.toLowerCase() === project.path.toLowerCase());
    if (idx >= 0) {
      this.state.projects[idx] = { ...this.state.projects[idx], ...project };
      this.scheduleSave();
      return this.state.projects[idx];
    }
    this.state.projects.unshift(project);
    this.scheduleSave();
    return project;
  }

  deleteProject(projectId: string): void {
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId);
    const removedThreadIds = new Set(this.state.threads.filter((t) => t.projectId === projectId).map((t) => t.id));
    this.state.threads = this.state.threads.filter((t) => t.projectId !== projectId);
    for (const id of removedThreadIds) {
      delete this.state.timelines[id];
    }
    this.scheduleSave();
  }

  getThreads(): Thread[] {
    return this.state.threads;
  }

  getThread(threadId: string): Thread | undefined {
    return this.state.threads.find((t) => t.id === threadId);
  }

  upsertThread(thread: Thread): Thread {
    const idx = this.state.threads.findIndex((t) => t.id === thread.id);
    if (idx >= 0) {
      this.state.threads[idx] = { ...this.state.threads[idx], ...thread };
      this.scheduleSave();
      return this.state.threads[idx];
    }
    this.state.threads.unshift(thread);
    if (!this.state.timelines[thread.id]) {
      this.state.timelines[thread.id] = [];
    }
    this.scheduleSave();
    return thread;
  }

  updateThread(threadId: string, patch: Partial<Thread>): Thread | undefined {
    const existing = this.getThread(threadId);
    if (!existing) return undefined;
    const updated: Thread = { ...existing, ...patch, updatedAt: Date.now() };
    return this.upsertThread(updated);
  }

  deleteThread(threadId: string): void {
    this.state.threads = this.state.threads.filter((t) => t.id !== threadId);
    delete this.state.timelines[threadId];
    this.scheduleSave();
  }

  getTimeline(threadId: string): TimelineItem[] {
    return this.state.timelines[threadId] || [];
  }

  setTimeline(threadId: string, items: TimelineItem[]): void {
    this.state.timelines[threadId] = items;
    this.scheduleSave();
  }

  upsertTimelineItem(threadId: string, item: TimelineItem): TimelineItem[] {
    const list = this.state.timelines[threadId] || [];
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) {
      list[idx] = item;
    } else {
      list.push(item);
    }
    this.state.timelines[threadId] = list;
    this.scheduleSave();
    return list;
  }

  clearTimeline(threadId: string): void {
    this.state.timelines[threadId] = [];
    this.scheduleSave();
  }
}
