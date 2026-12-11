import {
  escapeRegExp,
  generateMarkdownText,
  parseLinksFromText,
} from '../src/markdown/utils/generate-markdown-text';

describe('generateMarkdownText', () => {
  it('returns null for empty input', () => {
    expect(generateMarkdownText(undefined)).toBeNull();
    expect(generateMarkdownText('')).toBeNull();
  });

  it('converts a raw link into a markdown link', () => {
    expect(generateMarkdownText('Visit getstream.io today')).toBe(
      'Visit [getstream.io](http://getstream.io) today',
    );
  });

  // Regression: every link used to be replaced on the original text, so only the last one survived.
  it('converts every raw link in the text', () => {
    expect(generateMarkdownText('See getstream.io and reactnative.dev')).toBe(
      'See [getstream.io](http://getstream.io) and [reactnative.dev](http://reactnative.dev)',
    );
  });

  it('keeps emails as mailto links', () => {
    expect(generateMarkdownText('Mail hello@getstream.io')).toBe(
      'Mail [hello@getstream.io](mailto:hello@getstream.io)',
    );
  });

  it('closes an unterminated code fence', () => {
    const result = generateMarkdownText('Code:\n```js\nconst a = 1;');
    expect((result?.match(/```/g) ?? []).length % 2).toBe(0);
  });

  it('collapses indentation after newlines but keeps nested list indentation', () => {
    expect(generateMarkdownText('Line one\n    indented line')).toBe(
      'Line one\nindented line',
    );
    expect(generateMarkdownText('- parent\n  - child')).toBe(
      '- parent\n  - child',
    );
  });

  it('preserves code blocks verbatim', () => {
    const result = generateMarkdownText('```py\ndef f():\n    return 1\n```');
    expect(result).toContain('def f():\n    return 1');
  });

  it('leaves links in inline code and code blocks as they are', () => {
    const result = generateMarkdownText(
      'See `https://example.com/a` and https://example.com/c\n```python\nurl = "https://example.com/b"\n```',
    );
    expect(result).toContain(
      'See `https://example.com/a` and [https://example.com/c](https://example.com/c)',
    );
    expect(result).toContain('url = "https://example.com/b"\n');
  });

  it('leaves links in a code block still streaming in as they are', () => {
    expect(
      generateMarkdownText(
        '```json\n{ "$schema": "https://vega.github.io/schema"',
      ),
    ).toBe('```json\n{ "$schema": "https://vega.github.io/schema"```');
  });

  it('leaves links in inline code opened and closed by more than one backtick as they are', () => {
    expect(generateMarkdownText('Run `` curl https://x.com/a `` now')).toBe(
      'Run `` curl https://x.com/a `` now',
    );
    expect(generateMarkdownText('Type `` a`b `` at https://x.com/c')).toBe(
      'Type `` a`b `` at [https://x.com/c](https://x.com/c)',
    );
  });

  it('links outside code and not inside a later fence when a lone backtick comes first', () => {
    const result = generateMarkdownText(
      'A lone ` here, then https://x.com/a\n```\nfetch("https://x.com/b")\n```',
    );
    expect(result).toContain('then [https://x.com/a](https://x.com/a)');
    expect(result).toContain('fetch("https://x.com/b")');
  });

  it('ends inline code at a line opening a fence', () => {
    const result = generateMarkdownText(
      'An open ` tick\n```\nfetch("https://x.com/b")\n```\nthen https://x.com/a and `',
    );
    expect(result).toContain('fetch("https://x.com/b")');
    expect(result).toContain('then [https://x.com/a](https://x.com/a) and `');
  });

  it('ends inline code at a blank line', () => {
    expect(
      generateMarkdownText(
        'An open ` tick\n\nthen https://x.com/a and a `close`',
      ),
    ).toBe(
      'An open ` tick\n\nthen [https://x.com/a](https://x.com/a) and a `close`',
    );
  });

  it('takes three backticks in the middle of a line for inline code, not a fence to the end', () => {
    expect(
      generateMarkdownText('Type ``` to open a block, see https://x.com/a'),
    ).toBe(
      'Type ``` to open a block, see [https://x.com/a](https://x.com/a)```',
    );
  });

  it('keeps the indentation in a code block after a lone backtick or double backtick code', () => {
    for (const before of ['A lone ` here', 'Run `` a`b `` then']) {
      expect(
        generateMarkdownText(before + '\n```python\nif x:\n    y()\n```\n'),
      ).toContain('if x:\n    y()');
    }
  });

  it('keeps the indentation in a code block still streaming in', () => {
    expect(generateMarkdownText('Here:\n```python\nif x:\n    y()')).toContain(
      'if x:\n    y()',
    );
  });

  it('parses links and emails, ignoring markdown links', () => {
    expect(
      parseLinksFromText('a getstream.io b [x](https://example.com) c me@x.io'),
    ).toEqual([
      { raw: 'getstream.io', url: 'http://getstream.io' },
      { raw: 'me@x.io', url: 'mailto:me@x.io' },
    ]);
    expect(parseLinksFromText(undefined)).toEqual([]);
  });

  it('cuts a link longer than 200 characters to 197 and an ellipsis, keeping its whole URL', () => {
    const long = `getstream.io/${'a'.repeat(250)}`;
    expect(generateMarkdownText(long)).toBe(
      `[${long.slice(0, 197)}...](http://${long})`,
    );
  });

  // Regression: each link replaced every copy of itself, wrapped ones included, so the text
  // doubled for every repeat and 20 copies of one URL threw "Invalid string length".
  it('wraps a repeated link once per copy', () => {
    const text = Array.from(
      { length: 30 },
      () => 'see https://getstream.io/docs',
    ).join(' and ');
    const link = '[https://getstream.io/docs](https://getstream.io/docs)';
    expect(generateMarkdownText(text)).toBe(
      Array.from({ length: 30 }, () => `see ${link}`).join(' and '),
    );
  });

  it('keeps a `$` in a URL as it is', () => {
    for (const url of [
      "https://a.com/x$'y",
      'https://a.com/x$&y',
      'https://a.com/x$`y',
    ]) {
      expect(generateMarkdownText(`go ${url} now`)).toBe(
        `go [${url}](${url}) now`,
      );
    }
    const urls = Array.from(
      { length: 6 },
      (_, index) => `https://a.com/${index}$'z`,
    );
    const result = generateMarkdownText(urls.join(' '));
    expect(result).toBe(urls.map((url) => `[${url}](${url})`).join(' '));
  });

  it("doesn't wrap a link inside a longer one it starts", () => {
    expect(generateMarkdownText('https://a.com and https://a.com/docs')).toBe(
      '[https://a.com](https://a.com) and [https://a.com/docs](https://a.com/docs)',
    );
  });

  it('leaves a link right after `@` as plain text', () => {
    expect(generateMarkdownText('ask @getstream.io or getstream.io')).toBe(
      'ask @getstream.io or [getstream.io](http://getstream.io)',
    );
  });

  // Regression: a narrower strip left these links in place, so their URL was wrapped again
  // inside them.
  it('leaves a markdown link with a title, brackets in its label or parentheses in its URL as it is', () => {
    for (const text of [
      '[docs](https://a.com/x "Docs")',
      "[docs](https://a.com/x 'Docs')",
      '[a [b] c](https://a.com/y)',
      '[x](<https://a.com/q r>)',
      '[Foo](https://en.wikipedia.org/wiki/Foo_(bar))',
      '![logo](https://a.com/logo.png)',
    ]) {
      expect(generateMarkdownText(text)).toBe(text);
    }
  });

  it('strips markdown links in linear time', () => {
    const started = Date.now();
    expect(parseLinksFromText('[]('.repeat(3000))).toEqual([]);
    expect(parseLinksFromText('['.repeat(5000))).toEqual([]);
    expect(parseLinksFromText(`[${'[a]'.repeat(3000)}`)).toEqual([]);
    expect(parseLinksFromText(`[a](${'(b)'.repeat(3000)}`)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('escapes regular expression characters', () => {
    expect(escapeRegExp('a.b*c')).toBe('a\\.b\\*c');
  });
});
