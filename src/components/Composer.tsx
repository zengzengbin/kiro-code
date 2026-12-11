import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  AtSign,
  ChevronDown,
  Cpu,
  Gauge,
  ImagePlus,
  ListOrdered,
  Loader2,
  Minimize2,
  Shield,
  Slash,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { ImageAttachmentInput, KiroModelOption, PermissionMode, SlashCommand } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import {
  applySlashTrigger,
  filterSlashCommands,
  findSlashTrigger,
  insertSlashAtCursor,
  mergeDraftInjection,
} from '@/utils/slashTrigger';

const MAX_IMAGES_PER_PROMPT = 6;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

interface PendingImage extends ImageAttachmentInput {
  previewUrl: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export function extractClipboardImageFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const isImageFile = (f: File | null): f is File =>
    Boolean(f && (f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)));

  // Chromium exposes the exact same pasted screenshot in BOTH clipboardData.files and clipboardData.items
  // with different File instances / lastModified timestamps. Read from ONE source only to avoid duplicates.
  if (clipboardData.files && clipboardData.files.length > 0) {
    const fromFiles: File[] = [];
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      const f = clipboardData.files[i];
      if (isImageFile(f)) fromFiles.push(f);
    }
    if (fromFiles.length > 0) return fromFiles;
  }

  const fromItems: File[] = [];
  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i += 1) {
      const item = clipboardData.items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (isImageFile(f)) fromItems.push(f);
      }
    }
  }
  return fromItems;
}

async function readImageFilesToPending(
  files: File[],
  currentCount: number,
  onWarn: (msg: string) => void
): Promise<PendingImage[]> {
  const imageFiles = files.filter(
    (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)
  );
  if (imageFiles.length === 0) return [];
  const slots = MAX_IMAGES_PER_PROMPT - currentCount;
  if (slots <= 0) {
    onWarn(`单次最多附加 ${MAX_IMAGES_PER_PROMPT} 张图片`);
    return [];
  }
  const accepted = imageFiles.slice(0, slots);
  if (imageFiles.length > slots) {
    onWarn(`单次最多附加 ${MAX_IMAGES_PER_PROMPT} 张图片，已保留前 ${slots} 张`);
  }
  const results: PendingImage[] = [];
  for (const file of accepted) {
    if (file.size > MAX_IMAGE_BYTES) {
      onWarn(`图片「${file.name || '剪贴板图片'}」超过 10MB 限制，已跳过`);
      continue;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) continue;
      const mimeMatch = dataUrl.slice(0, commaIdx).match(/^data:([^;]+);base64$/i);
      const mimeType = file.type || mimeMatch?.[1] || 'image/png';
      const dataBase64 = dataUrl.slice(commaIdx + 1);
      const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
      const name = file.name && file.name !== 'image.png' ? file.name : `screenshot-${Date.now()}.${ext}`;
      results.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        mimeType,
        dataBase64,
        sizeBytes: file.size,
        previewUrl: dataUrl,
      });
    } catch {
      onWarn(`读取图片「${file.name || '剪贴板图片'}」失败`);
    }
  }
  return results;
}

const ImagePreviewStrip: React.FC<{
  images: PendingImage[];
  onRemove: (id: string) => void;
}> = ({ images, onRemove }) => {
  if (images.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 px-3.5 pt-3 pb-1">
      {images.map((img) => (
        <div
          key={img.id}
          title={`${img.name}${img.sizeBytes ? ` (${Math.max(1, Math.round(img.sizeBytes / 1024))} KB)` : ''}`}
          className="group relative h-14 w-14 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)] shadow-2xs"
        >
          <img src={img.previewUrl} alt={img.name} className="h-full w-full object-cover" />
          <button
            type="button"
            onClick={() => onRemove(img.id)}
            title="移除图片"
            className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/65 text-white opacity-90 transition hover:bg-rose-500"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

const DEFAULT_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

const EFFORT_LABELS: Record<string, string> = {
  low: '低思考',
  medium: '中思考',
  high: '高思考',
  xhigh: '超高思考',
  max: '极限思考',
};

function formatCtxWindow(tokens?: number): string {
  if (!tokens) return '';
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(tokens / 1000)}K`;
}

export function formatTurnCredits(credits?: number): string {
  if (credits === undefined || !Number.isFinite(credits)) return '0.000';
  if (credits === 0) return '0';
  if (credits < 0.01) return credits.toFixed(4);
  return credits.toFixed(3);
}

export function formatTurnElapsed(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const totalSecs = Math.round(ms / 1000);
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function formatModelLabel(m: KiroModelOption): string {
  const tags: string[] = [];
  if (typeof m.rateMultiplier === 'number') tags.push(`${m.rateMultiplier}x`);
  if (m.contextWindowTokens) tags.push(formatCtxWindow(m.contextWindowTokens));
  return tags.length > 0 ? `${m.name} (${tags.join(' · ')})` : m.name;
}

function formatCompactModelPill(m?: KiroModelOption): string {
  if (!m) return 'Model';
  const short = m.name
    .replace(/^claude-(opus|sonnet|haiku)-/i, (_, tier: string) => `${tier.charAt(0).toUpperCase()}${tier.slice(1)} `);
  if (typeof m.rateMultiplier === 'number') return `${short} · ${m.rateMultiplier}x`;
  return short;
}

function ContextRing({ pct }: { pct: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = 6;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);
  const stroke =
    clamped >= 75 ? '#ef4444' : clamped >= 50 ? '#f59e0b' : '#10b981';
  return (
    <svg className="h-4 w-4 -rotate-90" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        strokeLinecap="round"
      />
    </svg>
  );
}

const PERMISSION_LABELS: Record<PermissionMode, string> = {
  ask: '询问审批',
  'auto-edit': '自动编辑',
  'full-auto': '全自动',
};

const SOURCE_BADGE: Record<SlashCommand['source'], { label: string; cls: string }> = {
  skill: { label: '技能', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' },
  acp: { label: 'Kiro', cls: 'bg-blue-500/12 text-blue-700 dark:text-blue-400' },
  steering: { label: '规范', cls: 'bg-violet-500/12 text-violet-700 dark:text-violet-400' },
  agent: { label: '智能体', cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-400' },
  builtin: { label: '内置', cls: 'bg-[var(--bg-subtle)] text-[var(--text-muted)]' },
};

const SlashPopover: React.FC<{
  items: SlashCommand[];
  selectedIndex: number;
  onHover: (idx: number) => void;
  onPick: (cmd: SlashCommand) => void;
}> = ({ items, selectedIndex, onHover, onPick }) => {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, items.length]);

  return (
    <div
      style={{ ['--popover-origin' as string]: 'bottom left' }}
      className="apple-popover apple-glass absolute bottom-full left-0 right-0 z-30 mb-2.5 overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]/95"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-subtle)]/70 px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
        <span className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
          <Sparkles className="h-3 w-3" />
          <span>Kiro 技能与斜杠命令 ({items.length})</span>
        </span>
        <span>↑↓ 选择 · Tab/Enter 确认 · 可连续 / 叠加技能</span>
      </div>
      <div className="max-h-64 overflow-y-auto p-1">
        {items.map((cmd, idx) => {
          const badge = SOURCE_BADGE[cmd.source];
          const selected = idx === selectedIndex;
          return (
            <button
              key={`${cmd.source}-${cmd.name}`}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              type="button"
              onMouseEnter={() => onHover(idx)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(cmd)}
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                selected ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-mono font-semibold text-[var(--text-primary)]">/{cmd.name}</span>
                <span className="truncate text-[11.5px] text-[var(--text-secondary)]">{cmd.description}</span>
              </div>
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}>{badge.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/** Keep ONLY Claude 5.5 series models per user preference (thread-reported metadata wins). */
function getClaude55Models(globalModels: KiroModelOption[], threadScoped: KiroModelOption[]): KiroModelOption[] {
  const isClaude55 = (id: string) => /^claude-(opus|sonnet|haiku)-5\.5$/i.test(id);
  const map = new Map<string, KiroModelOption>();
  for (const m of globalModels) {
    if (isClaude55(m.id)) map.set(m.id, m);
  }
  for (const m of threadScoped) {
    if (!isClaude55(m.id)) continue;
    const prev = map.get(m.id);
    map.set(m.id, {
      ...prev,
      ...m,
      contextWindowTokens: m.contextWindowTokens ?? prev?.contextWindowTokens,
      rateMultiplier: m.rateMultiplier ?? prev?.rateMultiplier,
      rateUnit: m.rateUnit ?? prev?.rateUnit,
      description: m.description ?? prev?.description,
      effortLevels:
        m.effortLevels && m.effortLevels.length > 0
          ? m.effortLevels
          : prev?.effortLevels || DEFAULT_EFFORT_LEVELS,
      defaultEffortLevel: m.defaultEffortLevel ?? prev?.defaultEffortLevel,
    });
  }
  if (map.size === 0) {
    map.set('claude-opus-5.5', {
      id: 'claude-opus-5.5',
      name: 'claude-opus-5.5',
      contextWindowTokens: 1_000_000,
      rateMultiplier: 2.0,
      effortLevels: DEFAULT_EFFORT_LEVELS,
      defaultEffortLevel: 'medium',
    });
    map.set('claude-sonnet-5.5', {
      id: 'claude-sonnet-5.5',
      name: 'claude-sonnet-5.5',
      contextWindowTokens: 1_000_000,
      rateMultiplier: 1.3,
      effortLevels: DEFAULT_EFFORT_LEVELS,
      defaultEffortLevel: 'high',
    });
    map.set('claude-haiku-5.5', {
      id: 'claude-haiku-5.5',
      name: 'claude-haiku-5.5',
      contextWindowTokens: 1_000_000,
      rateMultiplier: 0.06,
      effortLevels: DEFAULT_EFFORT_LEVELS,
      defaultEffortLevel: 'medium',
    });
  }
  return Array.from(map.values());
}

/** Home-page composer: no thread yet; the first send creates a new thread in the active project. */
const HomeComposer: React.FC<{ projectId: string }> = ({ projectId }) => {
  const createThread = useAppStore((s) => s.createThread);
  const sendPrompt = useAppStore((s) => s.sendPrompt);
  const showToast = useAppStore((s) => s.showToast);
  const settings = useAppStore((s) => s.settings);
  const globalModels = useAppStore((s) => s.globalModels);
  const projects = useAppStore((s) => s.projects);
  const refreshResources = useAppStore((s) => s.refreshResources);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const activeProject = useMemo(() => projects.find((p) => p.id === projectId) || null, [projects, projectId]);
  const models = getClaude55Models(globalModels, []);
  const selectedModel = models.find((m) => m.id === settings.defaultModel) || models[0];
  const effortOptions =
    selectedModel?.effortLevels && selectedModel.effortLevels.length > 0 ? selectedModel.effortLevels : DEFAULT_EFFORT_LEVELS;
  const currentEffort =
    settings.defaultEffortLevel && effortOptions.includes(settings.defaultEffortLevel)
      ? settings.defaultEffortLevel
      : selectedModel?.defaultEffortLevel || effortOptions[0];
  const [text, setText] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [dismissedSlashKey, setDismissedSlashKey] = useState<string | null>(null);
  const [images, setImages] = useState<PendingImage[]>([]);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const retriedResourceKeyRef = useRef<string | null>(null);

  const appendImageFiles = async (files: File[]) => {
    const added = await readImageFilesToPending(files, images.length, (m) => showToast(m, 'error'));
    if (added.length > 0) {
      setImages((prev) => [...prev, ...added].slice(0, MAX_IMAGES_PER_PROMPT));
    }
  };

  // Skills / steering only: GUI built-ins (/clear, /diff…) need an existing thread
  const localSlashCommands = useAppStore((s) => s.localSlashCommands);
  const homeSlashCommands = useMemo(
    () => localSlashCommands.filter((c) => c.source !== 'builtin'),
    [localSlashCommands]
  );
  const rawSlashMatch = useMemo(() => findSlashTrigger(text, cursorPos), [text, cursorPos]);
  const slashKey = rawSlashMatch ? `${rawSlashMatch.start}:${rawSlashMatch.query}` : null;
  const slashMatch = slashKey && slashKey !== dismissedSlashKey ? rawSlashMatch : null;
  const filteredSlash = useMemo(
    () => filterSlashCommands(homeSlashCommands, slashMatch ? slashMatch.query : null, { allowBuiltin: false }),
    [homeSlashCommands, slashMatch]
  );
  const [slashIndex, setSlashIndex] = useState(0);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashKey]);

  useEffect(() => {
    if (dismissedSlashKey && slashKey !== dismissedSlashKey) {
      setDismissedSlashKey(null);
    }
  }, [slashKey, dismissedSlashKey]);

  // Self-heal if resources haven't loaded yet when opening a new project or typing `/`
  useEffect(() => {
    const projectPath = activeProject?.path;
    if (!projectPath) return;
    if (homeSlashCommands.length === 0) {
      const retryKey = `${projectPath}:${slashMatch ? 'slash' : 'mount'}`;
      if (retriedResourceKeyRef.current !== retryKey) {
        retriedResourceKeyRef.current = retryKey;
        void refreshResources(projectPath);
      }
    }
  }, [activeProject?.path, homeSlashCommands.length, slashMatch, refreshResources]);

  const syncCursorFromEl = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    setCursorPos(el.selectionStart ?? el.value.length);
  };

  const applySlashCommand = (cmd: SlashCommand) => {
    const activeMatch = slashMatch ?? findSlashTrigger(text, cursorPos);
    if (!activeMatch) return;
    const next = applySlashTrigger(text, activeMatch, cmd.name);
    setText(next.text);
    setCursorPos(next.cursor);
    setDismissedSlashKey(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const handleInsertSlash = () => {
    const el = textareaRef.current;
    const pos = el?.selectionStart ?? text.length;
    const next = insertSlashAtCursor(text, pos);
    setText(next.text);
    setCursorPos(next.cursor);
    setDismissedSlashKey(null);
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      target.setSelectionRange(next.cursor, next.cursor);
    });
  };

  useEffect(() => {
    textareaRef.current?.focus();
  }, [projectId]);

  // Starter prompt / skill pill clicked on the home page: fill or append to the box for editing
  const injection = useAppStore((s) => s.composerDraftInjection);
  const consumeInjection = useAppStore((s) => s.consumeComposerInjection);
  useEffect(() => {
    if (!injection) return;
    setText((prev) => {
      const next = mergeDraftInjection(prev, injection);
      setCursorPos(next.length);
      return next;
    });
    consumeInjection();
    setTimeout(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      setCursorPos(el.value.length);
    }, 20);
  }, [injection, consumeInjection]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if ((!trimmed && images.length === 0) || busy) return;
    const payloadImages: ImageAttachmentInput[] | undefined =
      images.length > 0
        ? images.map(({ id, name, mimeType, dataBase64, sizeBytes }) => ({
            id,
            name,
            mimeType,
            dataBase64,
            sizeBytes,
          }))
        : undefined;
    const prevImages = images;
    setBusy(true);
    setText('');
    setImages([]);
    try {
      const thread = await createThread(projectId, 'local');
      await sendPrompt(thread.id, trimmed, payloadImages);
    } catch (err) {
      setText(trimmed);
      setImages(prevImages);
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="shrink-0 px-6 sm:px-10 pb-5 pt-1.5">
      <div className="relative mx-auto max-w-[760px]">
        {slashMatch !== null && filteredSlash.length > 0 && (
          <SlashPopover
            items={filteredSlash}
            selectedIndex={slashIndex}
            onHover={setSlashIndex}
            onPick={applySlashCommand}
          />
        )}
        <div
          style={{ boxShadow: 'var(--shadow-composer)' }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setIsDraggingImage(true);
            }
          }}
          onDragLeave={() => setIsDraggingImage(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingImage(false);
            const dropped = Array.from(e.dataTransfer.files || []);
            if (dropped.length > 0) void appendImageFiles(dropped);
          }}
          className={`apple-glass rounded-[20px] border bg-[var(--bg-composer)] transition-colors focus-within:border-[var(--border-strong)] ${
            isDraggingImage ? 'border-[var(--accent-tint)] ring-2 ring-[var(--accent-tint)]/20' : 'border-[var(--border-color)]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const picked = Array.from(e.target.files || []);
              e.target.value = '';
              if (picked.length > 0) void appendImageFiles(picked);
            }}
          />
          <ImagePreviewStrip images={images} onRemove={(id) => setImages((prev) => prev.filter((x) => x.id !== id))} />
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            disabled={busy}
            onChange={(e) => {
              setText(e.target.value);
              setCursorPos(e.target.selectionStart ?? e.target.value.length);
            }}
            onClick={(e) => syncCursorFromEl(e.currentTarget)}
            onKeyUp={(e) => syncCursorFromEl(e.currentTarget)}
            onSelect={(e) => syncCursorFromEl(e.currentTarget)}
            onPaste={(e) => {
              const imgFiles = extractClipboardImageFiles(e.clipboardData);
              if (imgFiles.length > 0) {
                const hasText = Boolean(e.clipboardData?.getData('text/plain'));
                if (!hasText) e.preventDefault();
                void appendImageFiles(imgFiles);
              }
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (slashMatch !== null && filteredSlash.length > 0) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  setSlashIndex((i) => (i + step + filteredSlash.length) % filteredSlash.length);
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  applySlashCommand(filteredSlash[slashIndex] ?? filteredSlash[0]);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setDismissedSlashKey(slashKey);
                  return;
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder="描述要完成的任务，输入 / 调用技能（可叠加多个），支持粘贴或拖入图片…"
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 pb-2.5 pt-0.5">
            {/* New-thread defaults: remembered from the last choice */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={handleInsertSlash}
                title="调用 Kiro 技能（支持连续输入 / 叠加多个）"
                className="apple-press flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Slash className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">技能</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="添加图片（也支持 Ctrl+V 粘贴截图或拖入图片）"
                className="apple-press flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">图片</span>
              </button>
              <div className="mx-0.5 h-3.5 w-px bg-[var(--border-color)]" />
              <label
                className="apple-press relative inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--bg-subtle)]/80 px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                title={`新会话使用的模型：${selectedModel ? formatModelLabel(selectedModel) : ''}`}
              >
                <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="whitespace-nowrap">{formatCompactModelPill(selectedModel)}</span>
                <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                <select
                  value={selectedModel?.id}
                  onChange={(e) => void updateSettings({ defaultModel: e.target.value })}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {formatModelLabel(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label
                className="apple-press relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                title="模型推理思考深度"
              >
                <Gauge className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="whitespace-nowrap">{EFFORT_LABELS[currentEffort] || currentEffort}</span>
                <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                <select
                  value={currentEffort}
                  onChange={(e) => void updateSettings({ defaultEffortLevel: e.target.value })}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  {effortOptions.map((lvl) => (
                    <option key={lvl} value={lvl} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {EFFORT_LABELS[lvl] || lvl}
                    </option>
                  ))}
                </select>
              </label>
              <label className="apple-press relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
                <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="whitespace-nowrap">{PERMISSION_LABELS[settings.defaultPermissionMode]}</span>
                <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                <select
                  value={settings.defaultPermissionMode}
                  onChange={(e) => void updateSettings({ defaultPermissionMode: e.target.value as PermissionMode })}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  {(Object.keys(PERMISSION_LABELS) as PermissionMode[]).map((mode) => (
                    <option key={mode} value={mode} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {PERMISSION_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="button"
              disabled={(!text.trim() && images.length === 0) || busy}
              onClick={() => void handleSubmit()}
              title="发送 (Enter)"
              className="apple-press flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent-bg)] text-[var(--accent-fg)] shadow-2xs hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const Composer: React.FC = () => {
  const {
    threads,
    activeThreadId,
    activeProjectId,
    globalModels,
    localSlashCommands,
    acpSlashCommands,
    threadModels,
    threadEfforts,
    threadContextUsage,
    queues,
    compactingThreads,
    composerDraftInjection,
    consumeComposerInjection,
    refreshResources,
    sendPrompt,
    cancelTurn,
    removeQueuedPrompt,
    setThreadPermissionMode,
    setThreadModel,
    setThreadEffort,
    setThreadContextLimit,
    compactSession,
    showToast,
  } = useAppStore();

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const [text, setText] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [dismissedSlashKey, setDismissedSlashKey] = useState<string | null>(null);
  const [images, setImages] = useState<PendingImage[]>([]);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionFiles, setMentionFiles] = useState<string[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [contextPopoverOpen, setContextPopoverOpen] = useState(false);
  const [ctxPopoverPos, setCtxPopoverPos] = useState<{ left: number; bottom: number }>({ left: 16, bottom: 72 });
  const [customCtxInputK, setCustomCtxInputK] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ctxBtnRef = useRef<HTMLButtonElement>(null);
  const ctxPopoverRef = useRef<HTMLDivElement>(null);
  const retriedThreadResourceRef = useRef<string | null>(null);

  useEffect(() => {
    setImages([]);
  }, [activeThreadId]);

  const appendImageFiles = async (files: File[]) => {
    const added = await readImageFilesToPending(files, images.length, (m) => showToast(m, 'error'));
    if (added.length > 0) {
      setImages((prev) => [...prev, ...added].slice(0, MAX_IMAGES_PER_PROMPT));
    }
  };

  // Recalculate fixed viewport-safe popover coordinates so it is NEVER clipped by sidebars
  const updateCtxPopoverPos = () => {
    const btn = ctxBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popWidth = 320;
    const preferredLeft = rect.right - popWidth;
    const clampedLeft = Math.max(12, Math.min(preferredLeft, window.innerWidth - popWidth - 12));
    const clampedBottom = Math.max(12, window.innerHeight - rect.top + 8);
    setCtxPopoverPos({ left: clampedLeft, bottom: clampedBottom });
  };

  useEffect(() => {
    if (!contextPopoverOpen) return;
    updateCtxPopoverPos();
    const onResize = () => updateCtxPopoverPos();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        ctxPopoverRef.current &&
        !ctxPopoverRef.current.contains(target) &&
        ctxBtnRef.current &&
        !ctxBtnRef.current.contains(target)
      ) {
        setContextPopoverOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [contextPopoverOpen]);

  // External draft injection (e.g., clicking a skill pill, @mention from file panel, or diff review comment)
  useEffect(() => {
    if (!composerDraftInjection) return;
    setText((prev) => {
      const next = mergeDraftInjection(prev, composerDraftInjection);
      setCursorPos(next.length);
      return next;
    });
    consumeComposerInjection();
    setTimeout(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      setCursorPos(el.value.length);
    }, 20);
  }, [composerDraftInjection, consumeComposerInjection]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  // Merge slash commands: ACP-advertised + local Kiro skills + steering + built-in GUI commands
  const allSlashCommands = useMemo(() => {
    const map = new Map<string, SlashCommand>();
    const acpList = activeThread ? acpSlashCommands[activeThread.id] || [] : [];
    for (const c of localSlashCommands) map.set(c.name, c);
    for (const c of acpList) map.set(c.name, c);
    return Array.from(map.values());
  }, [localSlashCommands, acpSlashCommands, activeThread]);

  // Detect cursor-aware `/command` popup (supports multiple `/skill` triggers in one prompt)
  const rawSlashMatch = useMemo(() => findSlashTrigger(text, cursorPos), [text, cursorPos]);
  const slashKey = rawSlashMatch ? `${rawSlashMatch.start}:${rawSlashMatch.query}` : null;
  const slashMatch = slashKey && slashKey !== dismissedSlashKey ? rawSlashMatch : null;
  const filteredSlash = useMemo(
    () =>
      filterSlashCommands(allSlashCommands, slashMatch ? slashMatch.query : null, {
        allowBuiltin: Boolean(slashMatch?.atStart),
      }),
    [slashMatch, allSlashCommands]
  );

  useEffect(() => {
    setSlashIndex(0);
  }, [slashKey]);

  useEffect(() => {
    if (dismissedSlashKey && slashKey !== dismissedSlashKey) {
      setDismissedSlashKey(null);
    }
  }, [slashKey, dismissedSlashKey]);

  // Self-heal if local skills haven't loaded when entering a thread or typing `/`
  useEffect(() => {
    if (!activeThread) return;
    const hasNonBuiltin = localSlashCommands.some((c) => c.source !== 'builtin');
    if (!hasNonBuiltin) {
      const retryKey = `${activeThread.cwd}:${slashMatch ? 'slash' : 'mount'}`;
      if (retriedThreadResourceRef.current !== retryKey) {
        retriedThreadResourceRef.current = retryKey;
        void refreshResources(activeThread.cwd);
      }
    }
  }, [activeThread, localSlashCommands, slashMatch, refreshResources]);

  // Detect `@file` mention at end of text
  useEffect(() => {
    const m = text.match(/(?:^|\s)@([^\s@]*)$/);
    if (!m || !activeThread) {
      setMentionQuery(null);
      setMentionFiles([]);
      return;
    }
    const q = m[1];
    setMentionQuery(q);
    let cancelled = false;
    void window.kiroApi.searchFiles(activeThread.cwd, q).then((files) => {
      if (!cancelled) {
        setMentionFiles(files.slice(0, 10));
        setMentionIndex(0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [text, activeThread]);

  if (!activeThread) return activeProjectId ? <HomeComposer projectId={activeProjectId} /> : null;

  const isRunning = activeThread.status === 'running' || activeThread.status === 'waiting-approval';
  const isCompacting = Boolean(compactingThreads?.[activeThread.id]) || activeThread.status === 'compacting';
  const isQueueMode = isRunning || isCompacting;
  const queue = queues[activeThread.id] || [];

  const models = getClaude55Models(globalModels, threadModels[activeThread.id] || []);

  const selectedModelId =
    activeThread.modelId && /^claude-(opus|sonnet|haiku)-5\.5$/i.test(activeThread.modelId)
      ? activeThread.modelId
      : models.find((m) => m.id === 'claude-sonnet-5.5')?.id || models[0].id;
  const selectedModel = models.find((m) => m.id === selectedModelId) || models[0];
  const effortState = threadEfforts[activeThread.id];
  const effortOptions =
    (effortState?.effortOptions && effortState.effortOptions.length > 0
      ? effortState.effortOptions
      : selectedModel?.effortLevels && selectedModel.effortLevels.length > 0
        ? selectedModel.effortLevels
        : DEFAULT_EFFORT_LEVELS);
  const currentEffort =
    activeThread.effortLevel ||
    effortState?.currentEffort ||
    selectedModel?.defaultEffortLevel ||
    effortOptions[0];
  const ctxUsage = threadContextUsage[activeThread.id] || activeThread.contextUsage || null;
  const modelMaxTokens = selectedModel?.contextWindowTokens || ctxUsage?.modelMaxTokens || 1_000_000;
  const effectiveLimitTokens = activeThread.contextLimitTokens
    ? Math.min(activeThread.contextLimitTokens, modelMaxTokens)
    : modelMaxTokens;
  const ctxPct = ctxUsage
    ? effectiveLimitTokens > 0
      ? Math.min(100, (ctxUsage.totalTokens / effectiveLimitTokens) * 100)
      : ctxUsage.effectivePercentage
    : 0;
  const autoCompactThreshold = ctxUsage?.autoCompactThreshold || 95;
  const kiroNativeThresholdPct = ctxUsage?.summarizationThreshold || 80;
  const kiroNativeTriggerTokens = Math.round(modelMaxTokens * (kiroNativeThresholdPct / 100));
  const guiTriggerTokens = Math.round(effectiveLimitTokens * (autoCompactThreshold / 100));
  const kiroTriggersFirst = kiroNativeTriggerTokens <= guiTriggerTokens;
  const effectiveTriggerTokens = Math.min(kiroNativeTriggerTokens, guiTriggerTokens);
  const effectiveTriggerK = Math.round(effectiveTriggerTokens / 1000);
  const kiroNativeTriggerK = Math.round(kiroNativeTriggerTokens / 1000);
  const effectiveTriggerBarPct =
    effectiveLimitTokens > 0
      ? Math.min(99, Number(((effectiveTriggerTokens / effectiveLimitTokens) * 100).toFixed(1)))
      : autoCompactThreshold;
  const compactionCount = Math.max(activeThread.compactionCount || 0, ctxUsage?.compactionCount || 0);

  const applyCustomCtxLimit = () => {
    const numK = Number.parseFloat(customCtxInputK);
    if (!Number.isFinite(numK) || numK <= 0) {
      showToast('请输入有效的上下文大小数值（单位 K，例如 256）', 'error');
      return;
    }
    const tokens = Math.round(numK * 1000);
    const maxK = Math.floor(modelMaxTokens / 1000);
    if (tokens > modelMaxTokens) {
      showToast(`当前模型最大上下文为 ${maxK}K，已自动限制为 ${maxK}K`);
    }
    void setThreadContextLimit(activeThread.id, Math.min(tokens, modelMaxTokens));
    setCustomCtxInputK('');
  };

  const syncCursorFromEl = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    setCursorPos(el.selectionStart ?? el.value.length);
  };

  const applySlashCommand = (cmd: SlashCommand) => {
    const activeMatch = slashMatch ?? findSlashTrigger(text, cursorPos);
    if (cmd.source === 'builtin' && activeMatch?.atStart) {
      setText('');
      setCursorPos(0);
      setDismissedSlashKey(null);
      void sendPrompt(activeThread.id, `/${cmd.name}`);
      return;
    }
    if (!activeMatch) return;
    const next = applySlashTrigger(text, activeMatch, cmd.name);
    setText(next.text);
    setCursorPos(next.cursor);
    setDismissedSlashKey(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const handleInsertSlash = () => {
    const el = textareaRef.current;
    const pos = el?.selectionStart ?? text.length;
    const next = insertSlashAtCursor(text, pos);
    setText(next.text);
    setCursorPos(next.cursor);
    setDismissedSlashKey(null);
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      target.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const applyMentionFile = (relPath: string) => {
    setText((prev) => {
      const next = prev.replace(/(^|\s)@[^\s@]*$/, `$1@${relPath} `);
      setCursorPos(next.length);
      return next;
    });
    setMentionQuery(null);
    textareaRef.current?.focus();
  };

  const handleSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed && images.length === 0) return;
    const payloadImages: ImageAttachmentInput[] | undefined =
      images.length > 0
        ? images.map(({ id, name, mimeType, dataBase64, sizeBytes }) => ({
            id,
            name,
            mimeType,
            dataBase64,
            sizeBytes,
          }))
        : undefined;
    setText('');
    setCursorPos(0);
    setDismissedSlashKey(null);
    setImages([]);
    void sendPrompt(activeThread.id, trimmed, payloadImages);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Let an active IME (e.g. Chinese Pinyin) consume Enter/arrows/Tab while composing
    if (e.nativeEvent.isComposing) return;
    if (slashMatch !== null && filteredSlash.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % filteredSlash.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + filteredSlash.length) % filteredSlash.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        applySlashCommand(filteredSlash[slashIndex] ?? filteredSlash[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedSlashKey(slashKey);
        return;
      }
    }

    if (mentionQuery !== null && mentionFiles.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % mentionFiles.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + mentionFiles.length) % mentionFiles.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        applyMentionFile(mentionFiles[mentionIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="shrink-0 px-6 sm:px-10 pb-5 pt-1.5">
      <div className="relative mx-auto max-w-[760px]">
        {/* Slash Command / Skill Popover */}
        {slashMatch !== null && filteredSlash.length > 0 && (
          <SlashPopover
            items={filteredSlash}
            selectedIndex={slashIndex}
            onHover={setSlashIndex}
            onPick={applySlashCommand}
          />
        )}

        {/* @File Mention Popover */}
        {mentionQuery !== null && mentionFiles.length > 0 && (
          <div
            style={{ ['--popover-origin' as string]: 'bottom left' }}
            className="apple-popover apple-glass absolute bottom-full left-0 right-0 z-30 mb-2.5 overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]/95"
          >
            <div className="border-b border-[var(--border-color)] bg-[var(--bg-subtle)]/70 px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
              引用工作区文件 (@)
            </div>
            <div className="max-h-52 overflow-y-auto p-1">
              {mentionFiles.map((f, idx) => (
                <button
                  key={f}
                  type="button"
                  onMouseEnter={() => setMentionIndex(idx)}
                  onClick={() => applyMentionFile(f)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-xs ${
                    idx === mentionIndex
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <AtSign className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                  <span className="truncate">{f}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Codex Prompt Queue Dock */}
        {queue.length > 0 && (
          <div className="mb-2 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/80">
            <div className="flex items-center gap-1.5 border-b border-[var(--border-color)] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
              <ListOrdered className="h-3 w-3" />
              <span>
                待发送队列 ({queue.length}) · {isCompacting ? '上下文压缩完成后自动执行' : '当前轮次结束后自动执行'}
              </span>
            </div>
            <div className="divide-y divide-[var(--border-color)]">
              {queue.map((q, idx) => (
                <div key={q.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-[10.5px] text-[var(--text-muted)]">#{idx + 1}</span>
                    {q.images && q.images.length > 0 && (
                      <span className="shrink-0 rounded bg-[var(--bg-active)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                        {q.images.length} 张图
                      </span>
                    )}
                    <span className="truncate text-[var(--text-primary)]">{q.text || '（仅图片）'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeQueuedPrompt(activeThread.id, q.id)}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-500"
                    title="移出队列"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Main Floating Apple Composer Card */}
        <div
          style={{ boxShadow: 'var(--shadow-composer)' }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setIsDraggingImage(true);
            }
          }}
          onDragLeave={() => setIsDraggingImage(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingImage(false);
            const dropped = Array.from(e.dataTransfer.files || []);
            if (dropped.length > 0) void appendImageFiles(dropped);
          }}
          className={`apple-glass rounded-[20px] border bg-[var(--bg-composer)] transition-colors focus-within:border-[var(--border-strong)] ${
            isDraggingImage ? 'border-[var(--accent-tint)] ring-2 ring-[var(--accent-tint)]/20' : 'border-[var(--border-color)]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const picked = Array.from(e.target.files || []);
              e.target.value = '';
              if (picked.length > 0) void appendImageFiles(picked);
            }}
          />
          <ImagePreviewStrip images={images} onRemove={(id) => setImages((prev) => prev.filter((x) => x.id !== id))} />
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setCursorPos(e.target.selectionStart ?? e.target.value.length);
            }}
            onClick={(e) => syncCursorFromEl(e.currentTarget)}
            onKeyUp={(e) => syncCursorFromEl(e.currentTarget)}
            onSelect={(e) => syncCursorFromEl(e.currentTarget)}
            onPaste={(e) => {
              const imgFiles = extractClipboardImageFiles(e.clipboardData);
              if (imgFiles.length > 0) {
                const hasText = Boolean(e.clipboardData?.getData('text/plain'));
                if (!hasText) e.preventDefault();
                void appendImageFiles(imgFiles);
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              isCompacting
                ? '正在压缩上下文，请稍等… 继续输入将加入发送队列，压缩完成后自动执行'
                : isRunning
                  ? 'Kiro 正在执行，继续输入可加入发送队列…'
                  : '向 Kiro 下达开发指令… 输入 / 调用技能（可叠加多个）、@ 引用文件，或粘贴/拖入图片'
            }
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          {/* Bottom Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 pb-2.5 pt-0.5">
            <div className="flex flex-wrap items-center gap-1">
              {/* Quick / and @ triggers */}
              <button
                type="button"
                onClick={handleInsertSlash}
                title="调用 Kiro 技能或斜杠命令（支持连续输入 / 叠加多个）"
                className="apple-press flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Slash className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">技能</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@`);
                  textareaRef.current?.focus();
                }}
                title="引用工作区文件 (@)"
                className="apple-press flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <AtSign className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">文件</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="添加图片（也支持 Ctrl+V 粘贴截图或拖入图片）"
                className="apple-press flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">图片</span>
              </button>

              <div className="mx-0.5 h-3.5 w-px bg-[var(--border-color)]" />

              {/* Model selector (Claude 5.5 series) */}
              <label
                className="apple-press relative inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--bg-subtle)]/80 px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                title={selectedModel ? formatModelLabel(selectedModel) : '选择 Claude 5.5 模型'}
              >
                <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="whitespace-nowrap">{formatCompactModelPill(selectedModel)}</span>
                <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                <select
                  value={selectedModelId}
                  onChange={(e) => void setThreadModel(activeThread.id, e.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {formatModelLabel(m)}
                    </option>
                  ))}
                </select>
              </label>

              {/* Reasoning Effort selector */}
              {effortOptions.length > 0 && (
                <label
                  className="apple-press relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  title="模型推理思考深度"
                >
                  <Gauge className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span className="whitespace-nowrap">{EFFORT_LABELS[currentEffort || effortOptions[0]] || currentEffort}</span>
                  <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                  <select
                    value={currentEffort || effortOptions[0]}
                    onChange={(e) => void setThreadEffort(activeThread.id, e.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  >
                    {effortOptions.map((lvl) => (
                      <option key={lvl} value={lvl} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                        {EFFORT_LABELS[lvl] || lvl}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Permission mode selector */}
              <label className="apple-press relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
                <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="whitespace-nowrap">{PERMISSION_LABELS[activeThread.permissionMode]}</span>
                <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                <select
                  value={activeThread.permissionMode}
                  onChange={(e) =>
                    void setThreadPermissionMode(activeThread.id, e.target.value as PermissionMode)
                  }
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  {(Object.keys(PERMISSION_LABELS) as PermissionMode[]).map((mode) => (
                    <option key={mode} value={mode} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {PERMISSION_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Right Context Meter + Send / Stop Controls */}
            <div className="relative flex items-center gap-1.5">
              {/* Thread Context Occupancy + Active Cap Pill */}
              <button
                ref={ctxBtnRef}
                type="button"
                onClick={() => {
                  if (!contextPopoverOpen) updateCtxPopoverPos();
                  setContextPopoverOpen((v) => !v);
                }}
                title={
                  isCompacting
                    ? '正在压缩上下文，请稍等…'
                    : compactionCount > 0
                      ? `查看当前会话上下文占用（已压缩 ${compactionCount} 次）、调整上限与 95% 自动压缩`
                      : '查看当前会话上下文占用、调整上限（256K/512K/1M 或自定义）与 95% 自动压缩'
                }
                className={`apple-press flex h-7 items-center gap-1.5 rounded-full border px-2.5 font-mono text-[11px] tabular-nums transition ${
                  isCompacting
                    ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                    : 'border-[var(--border-color)] bg-[var(--bg-subtle)]/75 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isCompacting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                ) : (
                  <ContextRing pct={ctxPct} />
                )}
                <span>
                  {ctxPct < 10 ? ctxPct.toFixed(1) : Math.round(ctxPct)}% · {formatCtxWindow(effectiveLimitTokens)}
                </span>
                {isCompacting ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-1.5 py-0.2 font-sans text-[10.5px] font-medium text-indigo-600 dark:text-indigo-400">
                    <span>正在压缩…</span>
                  </span>
                ) : (
                  compactionCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-500/12 px-1.5 py-0.2 font-sans text-[10.5px] font-medium text-indigo-600 dark:text-indigo-400">
                      <Minimize2 className="h-2.5 w-2.5" />
                      <span>已压缩 {compactionCount} 次</span>
                    </span>
                  )
                )}
              </button>

              {contextPopoverOpen && (
                <div
                  ref={ctxPopoverRef}
                  style={{
                    left: `${ctxPopoverPos.left}px`,
                    bottom: `${ctxPopoverPos.bottom}px`,
                    ['--popover-origin' as string]: 'bottom right',
                  }}
                  className="apple-popover apple-glass fixed z-50 w-80 overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)]/95 p-4 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-[var(--text-primary)]">上下文上限与实时占用</span>
                      {compactionCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-500/12 px-2 py-0.5 text-[10.5px] font-medium text-indigo-600 dark:text-indigo-400">
                          <Minimize2 className="h-2.5 w-2.5" />
                          <span>已压缩 {compactionCount} 次</span>
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setContextPopoverOpen(false)}
                      className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Progress & Dual Auto-Compact Threshold Info */}
                  <div className="mt-2.5">
                    <div className="mb-1 flex items-center justify-between font-mono text-[11px]">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {ctxPct.toFixed(1)}%
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {ctxUsage ? `${ctxUsage.totalTokens.toLocaleString()} tokens` : '0 tokens'} /{' '}
                        {formatCtxWindow(effectiveLimitTokens)}
                      </span>
                    </div>
                    <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          ctxPct >= effectiveTriggerBarPct - 5
                            ? 'bg-rose-500'
                            : ctxPct >= 55
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, ctxPct)}%` }}
                      />
                      {/* Active Auto-compact marker (whichever fires first: Kiro native 80% or custom cap 95%) */}
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-rose-500/80"
                        style={{ left: `${effectiveTriggerBarPct}%` }}
                        title={
                          kiroTriggersFirst
                            ? `达到 Kiro 原生阈值 ${kiroNativeThresholdPct}%（约 ${effectiveTriggerK}K）自动压缩`
                            : `达到自定义上限 ${autoCompactThreshold}%（约 ${effectiveTriggerK}K）自动压缩（Kiro 原生线 ${kiroNativeTriggerK}K）`
                        }
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                      {kiroTriggersFirst ? (
                        <span>
                          达 <strong className="text-[var(--text-primary)]">{effectiveTriggerBarPct}%</strong>（约{' '}
                          {effectiveTriggerK}K）Kiro 原生自动压缩
                        </span>
                      ) : (
                        <span>
                          达自定义 <strong className="text-[var(--text-primary)]">{autoCompactThreshold}%</strong>（约{' '}
                          {effectiveTriggerK}K）自动压缩
                        </span>
                      )}
                      <span>
                        {kiroTriggersFirst
                          ? `模型最大 ${formatCtxWindow(modelMaxTokens)}`
                          : `原生线 ${kiroNativeTriggerK}K / ${formatCtxWindow(modelMaxTokens)}`}
                      </span>
                    </div>
                  </div>

                  {/* Context Window Size Presets (256K / 512K / 1M) + Custom Input */}
                  <div className="mt-3 space-y-2 border-t border-[var(--border-color)] pt-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[var(--text-secondary)]">设置上下文上限</span>
                      <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                        当前 {formatCtxWindow(effectiveLimitTokens)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { label: '256K', tokens: 256_000 },
                        { label: '512K', tokens: 512_000 },
                        { label: '1M', tokens: 1_000_000 },
                      ].map((preset) => {
                        const exceeds = preset.tokens > modelMaxTokens;
                        const active =
                          Math.abs(effectiveLimitTokens - Math.min(preset.tokens, modelMaxTokens)) < 15_000 &&
                          !exceeds;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            disabled={exceeds}
                            onClick={() => void setThreadContextLimit(activeThread.id, preset.tokens)}
                            title={
                              exceeds
                                ? `超出当前模型最大上下文 (${formatCtxWindow(modelMaxTokens)})`
                                : `将上限设为 ${preset.label}`
                            }
                            className={`rounded-lg py-1 font-mono text-[11.5px] font-medium transition ${
                              active
                                ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                                : exceeds
                                ? 'cursor-not-allowed border border-[var(--border-color)] bg-[var(--bg-subtle)]/40 text-[var(--text-muted)] opacity-45'
                                : 'border border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          min={32}
                          max={Math.floor(modelMaxTokens / 1000)}
                          value={customCtxInputK}
                          onChange={(e) => setCustomCtxInputK(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') applyCustomCtxLimit();
                          }}
                          placeholder={`自定义数值 (32~${Math.floor(modelMaxTokens / 1000)})`}
                          className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] py-1 pl-2.5 pr-7 font-mono text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                        />
                        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10.5px] text-[var(--text-muted)]">
                          K
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={applyCustomCtxLimit}
                        className="rounded-lg bg-[var(--accent-bg)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent-fg)] hover:opacity-90"
                      >
                        应用
                      </button>
                    </div>
                  </div>

                  {ctxUsage && (
                    <div className="mt-3 space-y-1 border-t border-[var(--border-color)] pt-2.5 text-[11px]">
                      {[
                        { label: '工具定义 (内置+MCP)', tokens: ctxUsage.breakdown.tools.tokens },
                        { label: '上下文文件 (Steering/Rules)', tokens: ctxUsage.breakdown.contextFiles.tokens },
                        { label: '你的提问 (Prompts)', tokens: ctxUsage.breakdown.yourPrompts.tokens },
                        { label: 'Kiro 回复文本 (Responses)', tokens: ctxUsage.breakdown.kiroResponses.tokens },
                        ...((ctxUsage.breakdown.toolResults?.tokens || 0) > 0
                          ? [{ label: '工具返回结果与思考上下文', tokens: ctxUsage.breakdown.toolResults?.tokens || 0 }]
                          : []),
                        {
                          label: '记忆与会话文件',
                          tokens: ctxUsage.breakdown.memory.tokens + ctxUsage.breakdown.sessionFiles.tokens,
                        },
                      ].map((row) => (
                        <div key={row.label} className="flex items-center justify-between text-[var(--text-secondary)]">
                          <span>{row.label}</span>
                          <span className="font-mono text-[var(--text-primary)]">
                            {row.tokens.toLocaleString()}
                          </span>
                        </div>
                      ))}

                      {ctxUsage.breakdown.contextFiles.items.length > 0 && (
                        <div className="pt-1.5">
                          <div className="mb-1 text-[10.5px] text-[var(--text-muted)]">已注入上下文文件</div>
                          <div className="max-h-20 space-y-0.5 overflow-y-auto">
                            {ctxUsage.breakdown.contextFiles.items.map((it, idx) => (
                              <div key={idx} className="flex items-center justify-between font-mono text-[10.5px] text-[var(--text-secondary)]">
                                <span className="truncate">{it.name}</span>
                                <span className="ml-2 shrink-0 text-[var(--text-muted)]">{it.tokens}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-color)] pt-2.5">
                    <div className="space-y-0.5 text-[10.5px] text-[var(--text-muted)]">
                      {(activeThread.lastTurnCredits !== undefined || activeThread.lastTurnElapsedMs !== undefined) && (
                        <div>
                          最近一轮{' '}
                          {activeThread.lastTurnCredits !== undefined && (
                            <span className="font-mono font-medium text-[var(--text-primary)]">
                              {formatTurnCredits(activeThread.lastTurnCredits)}
                            </span>
                          )}
                          {activeThread.lastTurnCredits !== undefined && ' 积分'}
                          {activeThread.lastTurnElapsedMs !== undefined && (
                            <>
                              {activeThread.lastTurnCredits !== undefined ? ' · ' : ''}
                              <span className="font-mono font-medium text-[var(--text-primary)]">
                                {formatTurnElapsed(activeThread.lastTurnElapsedMs)}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                      <div>
                        本会话累计{' '}
                        <span className="font-mono font-medium text-[var(--text-primary)]">
                          {formatTurnCredits(activeThread.creditsUsed || 0)}
                        </span>{' '}
                        积分
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isCompacting || isRunning}
                      onClick={() => {
                        if (isCompacting || isRunning) return;
                        setContextPopoverOpen(false);
                        void compactSession(activeThread.id);
                      }}
                      title={
                        isCompacting
                          ? '正在压缩上下文，请稍等…'
                          : isRunning
                            ? '当前会话正在执行任务，请等待本轮完成后再压缩'
                            : '立即压缩当前会话上下文'
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        isCompacting
                          ? 'cursor-not-allowed border-indigo-500/35 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                          : isRunning
                            ? 'cursor-not-allowed border-[var(--border-color)] bg-[var(--bg-subtle)]/50 text-[var(--text-muted)] opacity-55'
                            : 'border-[var(--border-color)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {isCompacting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Minimize2 className="h-3 w-3" />}
                      <span>{isCompacting ? '正在压缩中…' : '立即压缩'}</span>
                    </button>
                  </div>
                </div>
              )}

              {isRunning && (
                <button
                  type="button"
                  onClick={() => void cancelTurn(activeThread.id)}
                  className="apple-press flex h-7 items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
                  title="停止当前执行"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  <span>停止</span>
                </button>
              )}

              <button
                type="button"
                disabled={!text.trim() && images.length === 0}
                onClick={handleSubmit}
                title={isQueueMode ? '加入发送队列' : '发送 (Enter)'}
                className={`apple-press flex h-7 items-center justify-center gap-1 rounded-full bg-[var(--accent-bg)] text-xs font-medium text-[var(--accent-fg)] shadow-2xs hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30 ${
                  isQueueMode ? 'px-2.5' : 'w-7'
                }`}
              >
                {isQueueMode ? (
                  <>
                    <ListOrdered className="h-3.5 w-3.5" />
                    <span>排队</span>
                  </>
                ) : (
                  <ArrowUp className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
