import type { ContextBreakdownCategory, ContextFileItem, ThreadContextUsage } from '@shared/types';

export interface ParseKiroContextUsageInput {
  kiroMeta: Record<string, unknown>;
  prev?: ThreadContextUsage | null;
  modelMaxTokens: number;
  effectiveLimitTokens: number;
  autoCompactThreshold: number;
  compactionCount: number;
  now?: number;
}

/**
 * Calibrates Kiro CLI ACP `context_usage` updates:
 * 1. Uses Kiro's authoritative `usagePercentage * modelMaxTokens` for total occupancy (fixing 2-3x underreporting
 *    where Kiro's `breakdown.*.tokens` omits tool call outputs and thinking blocks, or sends `tokens: 0` mid-turn).
 * 2. Updates live even on intermediate streaming notifications that omit `breakdown`.
 * 3. Reconciles category tokens (inferring `tokens=0, percent>0` categories and surfacing `toolResults` delta)
 *    so itemized breakdown rows always sum cleanly to `totalTokens`.
 */
export function parseKiroContextUsageUpdate(input: ParseKiroContextUsageInput): ThreadContextUsage {
  const {
    kiroMeta,
    prev,
    modelMaxTokens,
    effectiveLimitTokens,
    autoCompactThreshold,
    compactionCount,
    now = Date.now(),
  } = input;

  const cu = (kiroMeta.contextUsage || {}) as Record<string, unknown>;
  const hasBreakdown = Boolean(kiroMeta.breakdown && typeof kiroMeta.breakdown === 'object');
  const bd = (hasBreakdown ? kiroMeta.breakdown : {}) as Record<string, unknown>;

  const rawPct =
    typeof cu.usagePercentage === 'number'
      ? cu.usagePercentage
      : typeof kiroMeta.usagePercentage === 'number'
      ? kiroMeta.usagePercentage
      : prev?.usagePercentage ?? 0;
  const usagePct = Math.max(0, rawPct);

  const summarizationThreshold =
    typeof cu.summarizationThreshold === 'number'
      ? cu.summarizationThreshold
      : typeof kiroMeta.summarizationThreshold === 'number'
      ? kiroMeta.summarizationThreshold
      : prev?.summarizationThreshold || 80;

  const readRawCat = (
    raw: unknown,
    fallback: ContextBreakdownCategory
  ): { tokens: number; percent: number; hasZeroTokensWithPercent: boolean } => {
    if (!hasBreakdown || !raw || typeof raw !== 'object') {
      return { tokens: fallback.tokens, percent: fallback.percent, hasZeroTokensWithPercent: false };
    }
    const o = raw as Record<string, unknown>;
    const tokens = typeof o.tokens === 'number' ? Math.max(0, Math.round(o.tokens)) : fallback.tokens;
    const percent = typeof o.percent === 'number' ? Math.max(0, o.percent) : fallback.percent;
    return {
      tokens,
      percent,
      hasZeroTokensWithPercent: typeof o.tokens === 'number' && tokens === 0 && percent > 0,
    };
  };

  const cfRaw = (bd.contextFiles || {}) as Record<string, unknown>;
  const toolsRaw = (bd.tools || {}) as Record<string, unknown>;
  const cfItems: ContextFileItem[] =
    hasBreakdown && Array.isArray(cfRaw.items)
      ? (cfRaw.items as Array<Record<string, unknown>>).map((it) => ({
          name: String(it.name || ''),
          uri: typeof it.uri === 'string' ? it.uri : undefined,
          tokens: typeof it.tokens === 'number' ? it.tokens : 0,
          percent: typeof it.percent === 'number' ? it.percent : 0,
          progressivelyLoaded: Boolean(it.progressivelyLoaded),
        }))
      : prev?.breakdown.contextFiles.items || [];

  const cfParsed = readRawCat(cfRaw, prev?.breakdown.contextFiles || { tokens: 0, percent: 0 });
  const toolsParsed = readRawCat(toolsRaw, prev?.breakdown.tools || { tokens: 0, percent: 0 });
  const memoryParsed = readRawCat(bd.memory, prev?.breakdown.memory || { tokens: 0, percent: 0 });
  const responsesParsed = readRawCat(bd.kiroResponses, prev?.breakdown.kiroResponses || { tokens: 0, percent: 0 });
  const promptsParsed = readRawCat(bd.yourPrompts, prev?.breakdown.yourPrompts || { tokens: 0, percent: 0 });
  const sessionFilesParsed = readRawCat(bd.sessionFiles, prev?.breakdown.sessionFiles || { tokens: 0, percent: 0 });

  const pctTokens = Math.round((usagePct / 100) * modelMaxTokens);
  const exactSum =
    cfParsed.tokens +
    toolsParsed.tokens +
    memoryParsed.tokens +
    responsesParsed.tokens +
    promptsParsed.tokens +
    sessionFilesParsed.tokens;

  // Determine authoritative totalTokens
  let totalTokens: number;
  if (usagePct > 0) {
    // On fresh session/new before first turn, Kiro rounds ~1.02% to integer 1 while breakdown sum (e.g. 10,215) is exact
    if (
      hasBreakdown &&
      Number.isInteger(usagePct) &&
      exactSum > pctTokens &&
      modelMaxTokens > 0 &&
      (exactSum - pctTokens) / modelMaxTokens < 0.005
    ) {
      totalTokens = exactSum;
    } else {
      totalTokens = pctTokens;
    }
  } else {
    totalTokens = hasBreakdown ? exactSum : 0;
  }

  // Fill categories where Kiro sent `tokens: 0` alongside a non-zero `percent` (e.g. mid-turn `yourPrompts`)
  let remainingBudget = Math.max(0, totalTokens - exactSum);
  const fillPercentFallback = (cat: { tokens: number; percent: number; hasZeroTokensWithPercent: boolean }) => {
    if (!cat.hasZeroTokensWithPercent || remainingBudget <= 0) return cat.tokens;
    const estimated = Math.min(remainingBudget, Math.round((cat.percent / 100) * modelMaxTokens));
    remainingBudget -= estimated;
    return estimated;
  };

  let cfTokens = fillPercentFallback(cfParsed);
  let toolsTokens = fillPercentFallback(toolsParsed);
  let promptsTokens = fillPercentFallback(promptsParsed);
  let responsesTokens = fillPercentFallback(responsesParsed);
  let memoryTokens = fillPercentFallback(memoryParsed);
  let sessionFilesTokens = fillPercentFallback(sessionFilesParsed);

  const filledSum = cfTokens + toolsTokens + promptsTokens + responsesTokens + memoryTokens + sessionFilesTokens;
  let toolResultsTokens = 0;

  if (totalTokens >= filledSum) {
    // Remainder is tool call outputs, thinking blocks, and message framing counted in Kiro's API input_tokens
    toolResultsTokens = totalTokens - filledSum;
  } else if (filledSum > 0) {
    // Post-compaction drop before fresh breakdown arrives: preserve static defs if they fit, scale dynamic history
    const staticSum = cfTokens + toolsTokens;
    if (staticSum <= totalTokens) {
      const dynamicBudget = totalTokens - staticSum;
      const dynamicSum = promptsTokens + responsesTokens + memoryTokens + sessionFilesTokens;
      if (dynamicSum > 0) {
        const ratio = dynamicBudget / dynamicSum;
        promptsTokens = Math.round(promptsTokens * ratio);
        memoryTokens = Math.round(memoryTokens * ratio);
        sessionFilesTokens = Math.round(sessionFilesTokens * ratio);
        responsesTokens = Math.max(0, dynamicBudget - promptsTokens - memoryTokens - sessionFilesTokens);
      }
    } else {
      const ratio = totalTokens / filledSum;
      toolsTokens = Math.round(toolsTokens * ratio);
      cfTokens = Math.max(0, totalTokens - toolsTokens);
      promptsTokens = 0;
      responsesTokens = 0;
      memoryTokens = 0;
      sessionFilesTokens = 0;
    }
  }

  const toPct = (t: number) => (modelMaxTokens > 0 ? Number(((t / modelMaxTokens) * 100).toFixed(2)) : 0);

  const contextFiles = {
    tokens: cfTokens,
    percent: cfParsed.percent || toPct(cfTokens),
    items: cfItems,
  };
  const tools = {
    tokens: toolsTokens,
    percent: toolsParsed.percent || toPct(toolsTokens),
    builtinTokens:
      hasBreakdown && typeof (toolsRaw.builtin as Record<string, unknown> | undefined)?.tokens === 'number'
        ? Number((toolsRaw.builtin as Record<string, unknown>).tokens)
        : prev?.breakdown.tools.builtinTokens || toolsTokens,
    mcpTokens:
      hasBreakdown && typeof (toolsRaw.mcp as Record<string, unknown> | undefined)?.tokens === 'number'
        ? Number((toolsRaw.mcp as Record<string, unknown>).tokens)
        : prev?.breakdown.tools.mcpTokens || 0,
  };

  const resolvedUsagePct =
    usagePct > 0
      ? Number(usagePct.toFixed(2))
      : modelMaxTokens > 0
      ? Number(((totalTokens / modelMaxTokens) * 100).toFixed(2))
      : 0;

  const effectivePct =
    effectiveLimitTokens > 0
      ? Number(((totalTokens / effectiveLimitTokens) * 100).toFixed(2))
      : resolvedUsagePct;

  return {
    usagePercentage: resolvedUsagePct,
    summarizationThreshold,
    totalTokens,
    modelMaxTokens,
    effectiveLimitTokens,
    effectivePercentage: effectivePct,
    autoCompactThreshold,
    compactionCount,
    breakdown: {
      contextFiles,
      tools,
      memory: { tokens: memoryTokens, percent: memoryParsed.percent || toPct(memoryTokens) },
      kiroResponses: { tokens: responsesTokens, percent: responsesParsed.percent || toPct(responsesTokens) },
      yourPrompts: { tokens: promptsTokens, percent: promptsParsed.percent || toPct(promptsTokens) },
      sessionFiles: { tokens: sessionFilesTokens, percent: sessionFilesParsed.percent || toPct(sessionFilesTokens) },
      toolResults: { tokens: toolResultsTokens, percent: toPct(toolResultsTokens) },
    },
    updatedAt: now,
  };
}
