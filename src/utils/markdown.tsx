import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkCjkFriendly from 'remark-cjk-friendly';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js';
import { Check, Copy } from 'lucide-react';
import { classifyExternalUrl } from '@shared/externalUrl';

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
    <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-subtle)]/80">
      <div className="flex items-center justify-between border-b border-[var(--border-color)] px-3.5 py-1.5 text-[11px] text-[var(--text-muted)]">
        <span className="font-mono uppercase tracking-wide">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="apple-press flex items-center gap-1 rounded-md px-2 py-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[12.5px] leading-relaxed font-mono">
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
          a({ href, children, title, ...props }) {
            const urlKind = classifyExternalUrl(href);
            const isWebOrMail = urlKind === 'web' || urlKind === 'mailto';
            const isOpenable = isWebOrMail || urlKind === 'file';
            return (
              <a
                {...props}
                href={href}
                title={title || href}
                target={isWebOrMail ? '_blank' : undefined}
                rel={isWebOrMail ? 'noopener noreferrer' : undefined}
                className="cursor-pointer"
                onClick={(e) => {
                  if (!href) return;
                  if (isOpenable) {
                    e.preventDefault();
                    void window.kiroApi?.openExternalUrl(href);
                    return;
                  }
                  if (!href.trim().startsWith('#')) {
                    e.preventDefault();
                  }
                }}
              >
                {children}
              </a>
            );
          },
          code({ className, children, ...props }) {
            const text = String(children ?? '');
            const isBlock = Boolean(className) || text.includes('\n');
            if (!isBlock) {
              return (
                <code
                  className="mx-[1.5px] rounded-[5px] bg-[var(--code-inline-bg)] px-1.5 py-[1.5px] font-mono text-[0.875em] text-[var(--code-inline-fg)]"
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
