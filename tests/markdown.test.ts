import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarkdownContent } from '../src/utils/markdown';
import { classifyExternalUrl, isOpenableExternalUrl } from '../shared/externalUrl';

const render = (content: string) => renderToStaticMarkup(React.createElement(MarkdownContent, { content }));

describe('MarkdownContent CJK emphasis', () => {
  it('renders **bold** adjacent to Chinese text and full-width punctuation', () => {
    const html = render('多了**"无需反复确认"**（without reconfirming），已授权的工作直接做完。');
    expect(html).toContain('<strong>&quot;无需反复确认&quot;</strong>');
    expect(html).not.toContain('**');

    const html2 = render('外部内容还写明了**"绝不当作授权"**。');
    expect(html2).toContain('<strong>&quot;绝不当作授权&quot;</strong>');
  });
});

describe('MarkdownContent external links and URL safety', () => {
  it('renders Feishu doc markdown links and bare URLs with safe external attributes and URL tooltips', () => {
    const url = 'https://demo.feishu.cn/docx/AbCdEf123';
    const html = render(`查看 [飞书云文档](${url}) 或直接访问 ${url}`);
    expect(html).toContain(`href="${url}"`);
    expect(html).toContain(`title="${url}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('classifies safe external URLs and rejects unsafe schemes', () => {
    expect(classifyExternalUrl('https://demo.feishu.cn/docx/123')).toBe('web');
    expect(classifyExternalUrl('http://localhost:3000')).toBe('web');
    expect(classifyExternalUrl('mailto:test@example.com')).toBe('mailto');
    expect(classifyExternalUrl('file:///D:/docs/report.md')).toBe('file');
    expect(classifyExternalUrl('javascript:alert(1)')).toBe('unsupported');
    expect(classifyExternalUrl('data:text/html,<script>alert(1)</script>')).toBe('unsupported');
    expect(isOpenableExternalUrl('https://demo.feishu.cn/docx/123')).toBe(true);
    expect(isOpenableExternalUrl('javascript:alert(1)')).toBe(false);
  });
});
