import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarkdownContent } from '../src/utils/markdown';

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
