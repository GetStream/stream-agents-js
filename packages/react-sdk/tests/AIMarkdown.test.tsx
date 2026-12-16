import { Prism } from 'prism-react-renderer';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import {
  type AICodeHighlighterProps,
  AIMarkdown,
  type AIMarkdownCodeBlockProps,
  AIMarkdownImageUrlProvider,
  AIMarkdownPluginsProvider,
  aiUIPublicMediaURL,
  StreamingMessageView,
  StreamingReasoningView,
} from '../src/index.js';
import { aiChartsPlugin } from '../src/plugins/charts/index.js';
import { aiCodePlugin } from '../src/plugins/code/index.js';
import { render, waitFor } from './render.js';

const PLUGINS = [aiChartsPlugin(), aiCodePlugin()];

// The Markdown as an app that opted into both plugins shows it.
const withPlugins = (children: ReactNode) => (
  <AIMarkdownPluginsProvider plugins={PLUGINS}>
    {children}
  </AIMarkdownPluginsProvider>
);

const fence = (language: string, body: string) =>
  `\`\`\`${language}\n${body}\n\`\`\``;

const barChart = JSON.stringify({
  type: 'bar',
  data: {
    labels: ['a', 'b', 'c'],
    datasets: [{ label: 'Fares', data: [1, 2, 3] }],
  },
});

describe('AIMarkdown', () => {
  it('renders inline code as inline code, without the highlighter', () => {
    const { container } = render(
      <AIMarkdown>{'run `yarn build` now'}</AIMarkdown>,
    );

    expect(container.querySelector('code.str-agents__code')?.textContent).toBe(
      'yarn build',
    );
    expect(container.querySelector('pre')).toBeNull();
  });

  it('renders a fenced block without a language as block code, not inline code', () => {
    const { container } = render(
      <AIMarkdown>{fence('', 'plain text')}</AIMarkdown>,
    );

    expect(
      container.querySelector('pre.str-agents__syntax-highlighter-pre > code')
        ?.textContent,
    ).toBe('plain text');
    expect(container.querySelector('.str-agents__code')).toBeNull();
  });

  it('numbers the lines of a fenced block without a language, as it does those of one with', async () => {
    const { container } = render(
      withPlugins(<AIMarkdown>{fence('', 'first\nsecond')}</AIMarkdown>),
    );

    const numbers = await waitFor(() => {
      const found = [...container.querySelectorAll('.linenumber')];
      expect(found).toHaveLength(2);
      return found;
    }, 5000);
    expect(numbers.map((number) => number.textContent)).toEqual(['1', '2']);
    expect(container.querySelector('.token.keyword')).toBeNull();
  });

  it.each([
    ['inline code', 'run `yarn build` now'],
    ['a fenced block without a language', fence('', 'plain')],
    ['a fenced block with a language', fence('ts', 'const a = 1;')],
  ])('does not leak a renderer prop to the page for %s', (_, markdown) => {
    const { container } = render(<AIMarkdown>{markdown}</AIMarkdown>);

    expect(container.querySelector('code')).not.toBeNull();
    expect(container.querySelector('[node]')).toBeNull();
  });

  it('highlights a fenced block in a language once its highlighter loads, showing it plain meanwhile', async () => {
    const { container } = render(
      withPlugins(<AIMarkdown>{fence('ts', 'const a = 1;')}</AIMarkdown>),
    );

    expect(container.querySelector('pre code')?.textContent).toContain(
      'const a = 1;',
    );
    await waitFor(
      () => expect(container.querySelector('.linenumber')).not.toBeNull(),
      5000,
    );
    expect(
      container.querySelector('pre.str-agents__syntax-highlighter-pre')
        ?.textContent,
    ).toContain('const a = 1;');
  });

  it('draws a block of a language with a view of its own with that view, handing it the code and the fallback', () => {
    const Weather = ({ data, fallback }: AIMarkdownCodeBlockProps) => (
      <figure>
        <figcaption>{data}</figcaption>
        {fallback}
      </figure>
    );
    const { container } = render(
      <AIMarkdown codeBlocks={{ weather: Weather }}>
        {fence('weather', '{"c":21}')}
      </AIMarkdown>,
    );

    expect(container.querySelector('figcaption')?.textContent).toBe('{"c":21}');
    expect(container.querySelector('figure pre')?.textContent).toContain(
      '{"c":21}',
    );
  });

  it('keeps drawing charts when an app adds a view for another language', () => {
    const { container } = render(
      withPlugins(
        <AIMarkdown codeBlocks={{ weather: () => null }}>
          {fence('chartjs', barChart)}
        </AIMarkdown>,
      ),
    );

    expect(container.textContent).toContain('Loading chart…');
  });

  it.each(['ChartJS', 'JSON'])(
    'draws a chart tagged %s, whatever the case of its language',
    (language) => {
      const { container } = render(
        withPlugins(<AIMarkdown>{fence(language, barChart)}</AIMarkdown>),
      );

      expect(container.textContent).toContain('Loading chart…');
    },
  );

  it('says a chart is loading while its chunk loads', () => {
    const { container } = render(
      withPlugins(<AIMarkdown>{fence('chartjs', barChart)}</AIMarkdown>),
    );

    expect(
      container.querySelector('.str-agents__chart--loading')?.textContent,
    ).toBe('Loading chart…');
  });

  it('draws a json block that holds a Chart.js config as a chart, and any other json as code', () => {
    const { container } = render(
      withPlugins(
        <>
          <AIMarkdown>{fence('json', barChart)}</AIMarkdown>
          <AIMarkdown>
            {fence('json', '{ "status": "ok", "items": [1, 2] }')}
          </AIMarkdown>
        </>,
      ),
    );

    expect(
      container.querySelectorAll('.str-agents__chart--loading'),
    ).toHaveLength(1);
    expect(container.querySelector('pre')?.textContent).toContain('"status"');
  });

  it('names the chart it draws for assistive technology', async () => {
    const { container } = render(
      withPlugins(<AIMarkdown>{fence('chartjs', barChart)}</AIMarkdown>),
    );

    const canvas = await waitFor(() => {
      const found = container.querySelector('.str-agents__chart canvas');
      expect(found).not.toBeNull();
      return found!;
    }, 5000);
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe('Chart: Fares');
  });

  it.each([
    ['invalid JSON', '{not json'],
    [
      'JSON that is not a chart this package draws',
      '{"type":"bar","data":{"datasets":"nope"}}',
    ],
    [
      'a chart with a callback in it',
      '{"type":"bar","data":{"datasets":[{"data":[1],"backgroundColor":{"fn":"x"}}]}}',
    ],
  ])('shows %s in a chart block as its code, with no chart', (_, body) => {
    const { container } = render(
      withPlugins(<AIMarkdown>{fence('chartjs', body)}</AIMarkdown>),
    );

    expect(container.textContent).toContain(body);
    expect(container.textContent).not.toContain('Loading chart…');
    expect(container.querySelector('.str-agents__chart')).toBeNull();
    expect(container.querySelector('canvas')).toBeNull();
  });

  it("opens the agent's links in a new tab without an opener, and drops a javascript: link's target", () => {
    const { container } = render(
      <AIMarkdown>
        {'[docs](https://stream.io/docs) and [prize](javascript:alert(1))'}
      </AIMarkdown>,
    );

    const [docs, prize] = [...container.querySelectorAll('a')];
    expect(docs?.getAttribute('href')).toBe('https://stream.io/docs');
    expect(docs?.target).toBe('_blank');
    expect(docs?.rel).toBe('noopener noreferrer');
    expect(prize?.textContent).toBe('prize');
    expect(container.innerHTML).not.toContain('javascript:');
  });

  it.each([
    'valueOf',
    'constructor',
    'toString',
    'hasOwnProperty',
    '__proto__',
  ])(
    "shows a block in a language named %s, as every object's keys are, as code",
    (language) => {
      const { container } = render(
        <>
          <AIMarkdown>{fence(language, '1 + 1')}</AIMarkdown>
          <AIMarkdown codeBlocks={{ weather: () => null }}>
            {fence(language, '1 + 1')}
          </AIMarkdown>
        </>,
      );

      const blocks = [...container.querySelectorAll('pre')];
      expect(blocks).toHaveLength(2);
      blocks.forEach((block) => expect(block.textContent).toContain('1 + 1'));
    },
  );

  it("shows the agent's images as links to them by default, loading none", () => {
    const { container } = render(
      <AIMarkdown>
        {
          '![a cat](https://evil.example/cat.png?q=secret) and ![](https://img.example/x.png)'
        }
      </AIMarkdown>,
    );

    expect(container.querySelector('img')).toBeNull();
    const [cat, unnamed] = [...container.querySelectorAll('a')];
    expect(cat?.textContent).toBe('Image: a cat');
    expect(cat?.getAttribute('href')).toBe(
      'https://evil.example/cat.png?q=secret',
    );
    expect(cat?.target).toBe('_blank');
    expect(cat?.rel).toBe('noopener noreferrer');
    expect(unnamed?.textContent).toBe('Image: img.example');
  });

  it('loads the images the app allows, over https only, and shows the others as links', () => {
    const allowed = (url: string) =>
      new URL(url).hostname === 'img.example' ? url : null;
    const markdown =
      '![ok](https://img.example/a.png) ![plain](http://img.example/b.png) ![other](https://evil.example/c.png)';
    const { container } = render(
      <AIMarkdown imageUrl={allowed}>{markdown}</AIMarkdown>,
    );

    const images = [...container.querySelectorAll('img')];
    expect(images.map((image) => image.getAttribute('src'))).toEqual([
      'https://img.example/a.png',
    ]);
    expect(images[0]?.alt).toBe('ok');
    expect(images[0]?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(
      [...container.querySelectorAll('a')].map((link) => link.textContent),
    ).toEqual(['Image: plain', 'Image: other']);
  });

  it('loads images as the nearest provider allows, in a reply and in a prop over it', () => {
    const { container } = render(
      <AIMarkdownImageUrlProvider imageUrl={aiUIPublicMediaURL}>
        <StreamingMessageView text="![a](https://img.example/a.png)" />
        <AIMarkdown imageUrl={() => null}>
          {'![b](https://img.example/b.png)'}
        </AIMarkdown>
      </AIMarkdownImageUrlProvider>,
    );

    expect(
      [...container.querySelectorAll('img')].map((image) =>
        image.getAttribute('src'),
      ),
    ).toEqual(['https://img.example/a.png']);
    expect(container.querySelector('a')?.textContent).toBe('Image: b');
  });

  it.each([
    ['javascript:', '![x](javascript:alert(1))'],
    ['data:', '![x](data:image/png;base64,AAAA)'],
    [
      "a decision of the app's that isn't a web URL",
      '![x](https://img.example/a.png)',
    ],
  ])('never makes a %s image an image or a link', (_, markdown) => {
    const { container } = render(
      <AIMarkdown imageUrl={() => 'javascript:alert(1)'}>
        {markdown}
      </AIMarkdown>,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('javascript:');
    expect(container.innerHTML).not.toContain('data:');
    expect(container.textContent).toContain('Image');
  });

  it('shows an image inside a link as words, leaving the link the only one', () => {
    const { container } = render(
      <AIMarkdown>
        {'[![logo](https://img.example/logo.png)](https://stream.io)'}
      </AIMarkdown>,
    );

    const links = [...container.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe('https://stream.io');
    expect(links[0]?.textContent).toBe('Image: logo');
  });

  it("renders GitHub's flavor: tables, task lists and strikethrough", () => {
    const { container } = render(
      <AIMarkdown>
        {'| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n~~old~~'}
      </AIMarkdown>,
    );

    expect(container.querySelectorAll('table td')).toHaveLength(2);
    expect(container.querySelector('input[type="checkbox"]')).toHaveProperty(
      'checked',
      true,
    );
    expect(container.querySelector('del')?.textContent).toBe('old');
  });
});

describe('AIMarkdown plugins', () => {
  it('shows code plain and charts as code when the app opted into no plugin', () => {
    const { container } = render(
      <>
        <AIMarkdown>{fence('ts', 'const a = 1;')}</AIMarkdown>
        <AIMarkdown>{fence('chartjs', barChart)}</AIMarkdown>
        <AIMarkdown>{fence('json', barChart)}</AIMarkdown>
      </>,
    );

    const blocks = [...container.querySelectorAll('pre')];
    expect(blocks.map((block) => block.textContent)).toEqual([
      'const a = 1;',
      barChart,
      barChart,
    ]);
    expect(container.querySelector('.token, .linenumber')).toBeNull();
    expect(container.querySelector('.str-agents__chart--loading')).toBeNull();
  });

  it("colors a block's tokens with the code plugin, by class, with no inline styles", async () => {
    const { container } = render(
      withPlugins(<AIMarkdown>{fence('ts', 'const a = "b";')}</AIMarkdown>),
    );

    const keyword = await waitFor(() => {
      const found = container.querySelector('.token.keyword');
      expect(found).not.toBeNull();
      return found!;
    }, 5000);
    expect(keyword.textContent).toBe('const');
    expect(container.querySelector('.token.string')?.textContent).toBe('"b"');
    expect(container.querySelector('pre [style]')).toBeNull();
    expect(container.querySelector('.linenumber')?.textContent).toBe('1');
  });

  it('shows a blank line in highlighted code once, numbering each line', async () => {
    const { container } = render(
      withPlugins(<AIMarkdown>{fence('py', 'a = 1\n\nb = 2')}</AIMarkdown>),
    );

    const code = await waitFor(() => {
      const found = container.querySelector('pre .token');
      expect(found).not.toBeNull();
      return container.querySelector('pre code')!;
    }, 5000);
    expect(
      [...code.querySelectorAll('.linenumber')].map((n) => n.textContent),
    ).toEqual(['1', '2', '3']);
    const text = code.cloneNode(true) as Element;
    text.querySelectorAll('.linenumber').forEach((number) => number.remove());
    expect(text.textContent).toBe('a = 1\n\nb = 2');
  });

  it.each([
    ['bash', 'echo "hi"'],
    ['sh', 'echo "hi"'],
    ['java', 'class A { String s = "hi"; }'],
    ['php', '<?php echo "hi"; ?>'],
  ])(
    'loads the grammar of %s the first time a block is written in it',
    async (language, body) => {
      const { container } = render(
        withPlugins(<AIMarkdown>{fence(language, body)}</AIMarkdown>),
      );

      await waitFor(
        () => expect(container.querySelector('pre .token')).not.toBeNull(),
        5000,
      );
      expect(container.querySelector('pre')?.textContent).toContain('"hi"');
    },
  );

  it.each([['zsh'], ['Bash'], ['SH']])(
    'highlights a %s block with the Bash grammar',
    async (language) => {
      const { container } = render(
        withPlugins(<AIMarkdown>{fence(language, 'echo "hi"')}</AIMarkdown>),
      );

      await waitFor(
        () => expect(container.querySelector('pre .token')).not.toBeNull(),
        5000,
      );
      expect(container.querySelector('pre')?.className).toContain(
        'language-bash',
      );
    },
  );

  it('highlights the languages the app adds, as React Native takes them, with their aliases', async () => {
    // Grammars as `refractor` writes them: one builds on the other through `register`.
    const base = Object.assign(
      (prism: { languages: Record<string, unknown> }) => {
        prism.languages['basetalk'] = { keyword: /\bHAI\b/ };
      },
      { aliases: [], displayName: 'basetalk' },
    );
    const lolcode = Object.assign(
      (prism: {
        languages: Record<string, unknown>;
        register: (grammar: unknown) => void;
      }) => {
        prism.register(base);
        prism.languages['lolcode'] = {
          ...(prism.languages['basetalk'] as object),
          string: /"[^"]*"/,
        };
      },
      { aliases: ['lol'], displayName: 'lolcode' },
    );

    const { container } = render(
      <AIMarkdownPluginsProvider
        plugins={[aiCodePlugin({ languages: [lolcode] })]}
      >
        <AIMarkdown>{fence('LOL', 'HAI "hi"')}</AIMarkdown>
      </AIMarkdownPluginsProvider>,
    );

    await waitFor(
      () =>
        expect(container.querySelector('pre .token.keyword')).not.toBeNull(),
      5000,
    );
    expect(container.querySelector('pre .token.string')?.textContent).toBe(
      '"hi"',
    );
    expect(Prism.languages['basetalk']).toBeDefined();
  });

  it('highlights the markup around PHP code in a PHP template as markup', async () => {
    const { container } = render(
      withPlugins(
        <AIMarkdown>
          {fence('php', '<h1><?php echo $title; ?></h1>')}
        </AIMarkdown>,
      ),
    );

    await waitFor(
      () => expect(container.querySelector('pre .token.tag')).not.toBeNull(),
      5000,
    );
    expect(container.querySelector('pre .token.variable')?.textContent).toBe(
      '$title',
    );
    expect(container.querySelector('pre')?.textContent).toContain(
      '<h1><?php echo $title; ?></h1>',
    );
  });

  it('makes one highlighter, however often the plugin is made', () => {
    expect(aiCodePlugin({ languages: [] }).highlighter).toBe(
      aiCodePlugin().highlighter,
    );
  });

  it("hands an app's own highlighter the code and its language", () => {
    const Mine = ({ code, language }: AICodeHighlighterProps) => (
      <output data-language={language}>{code}</output>
    );
    const { container } = render(
      <AIMarkdownPluginsProvider plugins={[{ highlighter: Mine }]}>
        <AIMarkdown>{fence('rust', 'fn main() {}')}</AIMarkdown>
      </AIMarkdownPluginsProvider>,
    );

    const output = container.querySelector('output');
    expect(output?.dataset.language).toBe('rust');
    expect(output?.textContent).toBe('fn main() {}');
  });

  it('draws a language with the later plugin, a nested provider and the prop over those around them', () => {
    const view = (name: string) => {
      const View = ({ data }: AIMarkdownCodeBlockProps) => (
        <i data-view={name}>{data}</i>
      );
      return View;
    };
    const viewOf = (container: HTMLElement) =>
      container.querySelector('i')?.dataset.view;

    const outer = render(
      <AIMarkdownPluginsProvider
        plugins={[
          { codeBlocks: { x: view('first') } },
          { codeBlocks: { x: view('second') } },
        ]}
      >
        <AIMarkdown>{fence('x', '1')}</AIMarkdown>
      </AIMarkdownPluginsProvider>,
    );
    expect(viewOf(outer.container)).toBe('second');

    const nested = render(
      <AIMarkdownPluginsProvider
        plugins={[{ codeBlocks: { x: view('outer') } }]}
      >
        <AIMarkdownPluginsProvider plugins={[{ codeBlocks: { y: view('y') } }]}>
          <AIMarkdown>{fence('x', '1')}</AIMarkdown>
        </AIMarkdownPluginsProvider>
        <AIMarkdownPluginsProvider
          plugins={[{ codeBlocks: { x: view('inner') } }]}
        >
          <AIMarkdown codeBlocks={{ x: view('prop') }}>
            {fence('x', '2')}
          </AIMarkdown>
        </AIMarkdownPluginsProvider>
      </AIMarkdownPluginsProvider>,
    );
    expect(
      [...nested.container.querySelectorAll('i')].map((i) => i.dataset.view),
    ).toEqual(['outer', 'prop']);
  });

  it('reaches the Markdown of the agent’s thinking, not only its replies', () => {
    const Mine = ({ code }: AICodeHighlighterProps) => <output>{code}</output>;
    const { container } = render(
      <AIMarkdownPluginsProvider plugins={[{ highlighter: Mine }]}>
        <StreamingReasoningView isThinking text={fence('py', 'print(1)')} />
      </AIMarkdownPluginsProvider>,
    );

    expect(container.querySelector('output')?.textContent).toBe('print(1)');
  });

  it('shows a block as code when a highlighter throws', () => {
    const Broken = (): never => {
      throw new Error('no grammar');
    };
    const { container } = render(
      <AIMarkdownPluginsProvider plugins={[{ highlighter: Broken }]}>
        <AIMarkdown>{fence('ts', 'const a = 1;')}</AIMarkdown>
      </AIMarkdownPluginsProvider>,
    );

    expect(container.querySelector('pre')?.textContent).toBe('const a = 1;');
  });
});

describe('AIMarkdown safety', () => {
  const hrefs = (container: HTMLElement) =>
    [...container.querySelectorAll('a')].map((link) =>
      link.getAttribute('href'),
    );

  it.each([
    ['javascript:', '[a](javascript:alert(1))'],
    ['mixed-case javascript:', '[a](JaVaScRiPt:alert(1))'],
    ['entity-encoded javascript:', '[a](java&#115;cript:alert(1))'],
    ['hex-entity javascript:', '[a](&#x6A;avascript:alert(1))'],
    ['vbscript:', '[a](vbscript:msgbox(1))'],
    ['data:', '[a](data:text/html,alert(1))'],
    ['reference-style javascript:', '[a][1]\n\n[1]: javascript:alert(1)'],
    ['an autolink to javascript:', '<javascript:alert(1)>'],
  ])('drops a link to %s, keeping its words', (_, markdown) => {
    const { container } = render(<AIMarkdown>{markdown}</AIMarkdown>);

    expect(hrefs(container)).toEqual([null]);
    expect(container.querySelector('a')?.textContent).not.toBe('');
  });

  it('keeps web, relative and email links', () => {
    const { container } = render(
      <AIMarkdown>
        {
          '[a](https://stream.io) [b](/docs) [c](mailto:hi@stream.io) <https://x.io> www.y.io [d](xmpp:hi@stream.io) [e](ircs://irc.libera.chat/stream)'
        }
      </AIMarkdown>,
    );

    expect(hrefs(container)).toEqual([
      'https://stream.io',
      '/docs',
      'mailto:hi@stream.io',
      'https://x.io',
      'http://www.y.io',
      'xmpp:hi@stream.io',
      'ircs://irc.libera.chat/stream',
    ]);
  });

  it.each([
    ['a script', '<script>window.pwned = 1</script>', 'script'],
    [
      'an image with an onerror',
      '<img src="x" onerror="window.pwned = 1">',
      'img',
    ],
    ['a javascript: anchor', '<a href="javascript:alert(1)">x</a>', 'a'],
    ['an iframe', '<iframe src="https://evil.example"></iframe>', 'iframe'],
    ['inline markup in a sentence', 'hi <b onclick="alert(1)">there</b>', 'b'],
    ['an svg with an onload', '<svg onload="alert(1)"></svg>', 'svg'],
  ])(
    'shows %s the agent wrote as text, making no element of it',
    (_, markdown, tag) => {
      const { container } = render(<AIMarkdown>{markdown}</AIMarkdown>);

      expect(container.querySelector(tag)).toBeNull();
      expect(
        container.querySelector('[onerror], [onclick], [onload]'),
      ).toBeNull();
      expect(container.textContent).toContain(markdown.replace(/^hi /, ''));
      expect((window as { pwned?: number }).pwned).toBeUndefined();
    },
  );

  it('never turns a link title into an attribute of its own', () => {
    const { container } = render(
      <AIMarkdown>
        {'[x](https://stream.io "a\\" onmouseover=\\"alert(1)")'}
      </AIMarkdown>,
    );

    const link = container.querySelector('a');
    expect(link?.getAttribute('onmouseover')).toBeNull();
    expect(link?.getAttribute('title')).toContain('onmouseover');
  });

  it('shows entities as the characters they stand for, once, and code as written', () => {
    const { container } = render(
      <AIMarkdown>
        {'a &lt;b&gt; &amp; c `&amp;` \\<i\\>\n\n' + fence('html', '<a> & b')}
      </AIMarkdown>,
    );

    expect(container.querySelector('p')?.textContent).toBe(
      'a <b> & c &amp; <i>',
    );
    expect(container.querySelector('p b, p i')).toBeNull();
    expect(container.querySelector('pre')?.textContent).toBe('<a> & b');
  });

  it('shows every named entity as its character, and an unknown one as written', () => {
    const { container } = render(
      <AIMarkdown>
        {'Paris &rarr; Berlin &mdash; 3h &copy; &hellip; &notanentity;'}
      </AIMarkdown>,
    );

    expect(container.querySelector('p')?.textContent).toBe(
      'Paris → Berlin — 3h © … &notanentity;',
    );
  });

  it("keeps an autolink's address as literal as its words", () => {
    const { container } = render(
      <AIMarkdown>{'<https://example.org/a&amp;b>'}</AIMarkdown>,
    );

    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://example.org/a&amp;b');
    expect(link?.textContent).toBe('https://example.org/a&amp;b');
  });

  it("keeps a link whose words start with a caret a link, when there's no such note", () => {
    const { container } = render(<AIMarkdown>{'[^tag](/docs)'}</AIMarkdown>);

    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/docs');
    expect(link?.textContent).toBe('^tag');
  });

  it("describes an image in words, without the Markdown it's written in", () => {
    const { container } = render(
      <AIMarkdown>
        {'![**Map** of [Paris](https://p.io) `v2`](https://x.io/map.png)'}
      </AIMarkdown>,
    );

    expect(container.querySelector('a')?.textContent).toBe(
      'Image: Map of Paris v2',
    );
  });

  it("aligns a table's cells, setting no other style", () => {
    const { container } = render(
      <AIMarkdown>{'| a | b |\n|:-:|--:|\n| 1 | 2 |'}</AIMarkdown>,
    );

    expect(
      [...container.querySelectorAll('[style]')].map((cell) =>
        cell.getAttribute('style'),
      ),
    ).toEqual([
      'text-align: center;',
      'text-align: right;',
      'text-align: center;',
      'text-align: right;',
    ]);
  });
});

describe('AIMarkdown footnotes', () => {
  const markdown = [
    'Fares rose[^a] and fell[^b], again[^a]; see[^missing].',
    '',
    '[^b]: Second note.',
    '[^a]: First note, [the report](https://stream.io/report).',
    '    Continued here.',
  ].join('\n');

  it('numbers references in the order they are first made, linking each to its note', () => {
    const { container } = render(<AIMarkdown>{markdown}</AIMarkdown>);

    const refs = [...container.querySelectorAll('sup a')];
    expect(refs.map((ref) => ref.textContent)).toEqual(['1', '2', '1']);
    const notes = [...container.querySelectorAll('.str-agents__footnotes li')];
    expect(notes.map((note) => note.id)).toEqual(
      refs.slice(0, 2).map((ref) => ref.getAttribute('href')!.slice(1)),
    );
    expect(notes[0]?.textContent).toContain('First note, the report.');
    expect(notes[0]?.textContent).toContain('Continued here.');
    expect(
      notes[0]?.querySelector('a[href="https://stream.io/report"]'),
    ).not.toBeNull();
    expect(notes[1]?.textContent).toContain('Second note.');
    expect(
      [...notes[0]!.querySelectorAll('.str-agents__footnote-back')].map(
        (back) => back.getAttribute('href')!.slice(1),
      ),
    ).toEqual([refs[0]!.id, refs[2]!.id]);
  });

  it('keeps a reference to a note the reply has not got as text, and makes no link of a note', () => {
    const { container } = render(<AIMarkdown>{markdown}</AIMarkdown>);

    expect(container.querySelector('p')?.textContent).toContain(
      'see[^missing].',
    );
    expect(
      [...container.querySelectorAll('a')].map((a) => a.getAttribute('href')),
    ).not.toContain('Second');
  });

  it('gives the notes of two replies on one page ids of their own', () => {
    const { container } = render(
      <>
        <AIMarkdown>{markdown}</AIMarkdown>
        <AIMarkdown>{markdown}</AIMarkdown>
      </>,
    );

    const ids = [...container.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  const notesOf = (container: HTMLElement) =>
    [...container.querySelectorAll('.str-agents__footnotes li')].map((note) =>
      note.textContent?.replace(/\s*↩/g, '').trim(),
    );

  it('reads a note indented by up to three spaces', () => {
    const { container } = render(
      <AIMarkdown>{'Cite[^a].\n\n   [^a]: source'}</AIMarkdown>,
    );

    expect(container.querySelector('p')?.textContent).toBe('Cite1.');
    expect(notesOf(container)).toEqual(['source']);
  });

  it('runs a note on over the lines that follow it, as a paragraph would', () => {
    const { container } = render(
      <AIMarkdown>
        {'Cite[^a].\n\n[^a]: first line\nsecond line\n\nAfter.'}
      </AIMarkdown>,
    );

    expect(notesOf(container)).toEqual(['first line\nsecond line']);
    expect(
      [...container.querySelectorAll(':scope > p')].map((p) => p.textContent),
    ).toEqual(['Cite1.', 'After.']);
  });

  it('ends a note at a heading or list that follows it', () => {
    const { container } = render(
      <AIMarkdown>{'Cite[^a].\n\n[^a]: source\n# Next\n- item'}</AIMarkdown>,
    );

    expect(notesOf(container)).toEqual(['source']);
    expect(container.querySelector('h1')?.textContent).toBe('Next');
    expect(container.querySelector('ul li')?.textContent).toBe('item');
  });

  it('reads a note written in a quote or a list', () => {
    const { container } = render(
      <AIMarkdown>
        {'Cite[^a] and[^b].\n\n> [^a]: quoted source\n\n- [^b]: listed source'}
      </AIMarkdown>,
    );

    expect(container.querySelector('p')?.textContent).toBe('Cite1 and2.');
    expect(notesOf(container)).toEqual(['quoted source', 'listed source']);
  });

  it('shows only the notes the reply refers to, or a note that shows does', () => {
    const { container } = render(
      <AIMarkdown>
        {[
          'Cite[^a].',
          '',
          '[^a]: A, see[^c].',
          '[^u]: Unused, cites[^b].',
          '[^b]: B.',
          '[^c]: C.',
        ].join('\n')}
      </AIMarkdown>,
    );

    expect(notesOf(container)).toEqual(['A, see2.', 'C.']);
    const refIds = new Set(
      [...container.querySelectorAll('sup a')].map((ref) => ref.id),
    );
    for (const back of container.querySelectorAll(
      '.str-agents__footnote-back',
    )) {
      expect(refIds.has(back.getAttribute('href')!.slice(1))).toBe(true);
    }
  });

  it('ends a note with nothing on its line at the line after it', () => {
    const { container } = render(
      <AIMarkdown>{'[^a]:\nVisible reply'}</AIMarkdown>,
    );

    expect(container.querySelector('p')?.textContent).toBe('Visible reply');
  });

  it('ends a note at its closed code block, keeping the reply after it', () => {
    const { container } = render(
      <AIMarkdown>
        {[
          'Cite[^a].',
          '',
          '[^a]: note',
          '    ```',
          '    code',
          '    ```',
          'Visible reply',
        ].join('\n')}
      </AIMarkdown>,
    );

    expect(
      [...container.querySelectorAll(':scope > p')].map((p) => p.textContent),
    ).toEqual(['Cite1.', 'Visible reply']);
    expect(
      container.querySelector('.str-agents__footnotes pre')?.textContent,
    ).toBe('code');
  });

  it("leaves a reference in an image's description out of the notes", () => {
    const { container } = render(
      <AIMarkdown>
        {'Cite[^b] ![figure[^a]](https://x.io/m.png)\n\n[^a]: A.\n[^b]: B.'}
      </AIMarkdown>,
    );

    expect(notesOf(container)).toEqual(['B.']);
    expect(container.querySelector('sup a')?.textContent).toBe('1');
    const ids = new Set(
      [...container.querySelectorAll('[id]')].map((el) => el.id),
    );
    for (const back of container.querySelectorAll(
      '.str-agents__footnote-back',
    )) {
      expect(ids.has(back.getAttribute('href')!.slice(1))).toBe(true);
    }
  });
});
