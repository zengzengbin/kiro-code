import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkCjkFriendly from 'remark-cjk-friendly';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js';
import { Check, Copy } from 'lucide-react';

function CodeBlock({ className, children }: { className?: string; children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const raw = String(children ?? '').replace(/\n$/, '');
  const match = /language-([\w-]+)/.exec(className || '');
  const lang = match?.[1] || '';

  let highlighted = raw;
  try {
    if (lang && hljs.getLanguage(lang)) {
      highlighted = hljs.highlight(raw, { language: lang }).value;
    } else if (raw.includes('\n')) {
      highlighted = hljs.highlightAuto(raw).value;
    }
  } catch {
    highlighted = raw;
  }

  const handleCopy = () => {
    void navigator.clipboard.writeText(raw);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-[var(--border-color)] bg-[var(--bg-subtle)]">
      <div className="flex items-center justify-between border-b border-[var(--border-color)] px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
        <span className="font-mono uppercase tracking-wide">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[12.5px] leading-relaxed font-mono">
        <code
          className={`hljs ${lang ? `language-${lang}` : ''}`}
          dangerouslySetInnerHTML={{ __html: highlighted }}
        />
      </pre>
    </div>
  );
}

export const MarkdownContent: React.FC<{ content: string }> = React.memo(({ content }) => {
  return (
    <div className="codex-markdown">
      <ReactMarkdown
        // remark-cjk-friendly: let **加粗** work next to Chinese punctuation (CommonMark flanking rule fix)
        remarkPlugins={[remarkGfm, remarkCjkFriendly]}
        components={{
          code({ className, children, ...props }) {
            const text = String(children ?? '');
            const isBlock = Boolean(className) || text.includes('\n');
            if (!isBlock) {
              return (
                <code
                  className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[12.5px] text-[var(--text-primary)] border border-[var(--border-color)]"
                  {...props}
                >
                  {children}
                </code>
              );
            }
            return <CodeBlock className={className}>{children}</CodeBlock>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
MarkdownContent.displayName = 'MarkdownContent';
