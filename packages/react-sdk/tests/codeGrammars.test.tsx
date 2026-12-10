import { Prism } from 'prism-react-renderer';
import { describe, expect, it } from 'vitest';

import { AIMarkdown, AIMarkdownPluginsProvider } from '../src/index.js';
import { aiCodePlugin } from '../src/plugins/code/index.js';
import { render, waitFor } from './render.js';

// Its own file: a grammar module runs once per module graph, and this one starts with none run.
describe('code plugin grammars', () => {
  it('highlights Scala when the app loaded Java into its own Prism first', async () => {
    // As an app that uses `prismjs` itself does: its Prism is the global one, Java loaded into it.
    const { default: appPrism } = await import('prismjs');
    await import('prismjs/components/prism-java.js');
    expect(appPrism.languages['java']).toBeDefined();
    expect(Prism.languages['java']).toBeUndefined();

    const { container } = render(
      <AIMarkdownPluginsProvider plugins={[aiCodePlugin()]}>
        <AIMarkdown>
          {'```scala\nobject A { val s: String = "hi" }\n```'}
        </AIMarkdown>
      </AIMarkdownPluginsProvider>,
    );

    await waitFor(
      () => expect(container.querySelector('pre .token')).not.toBeNull(),
      5000,
    );
    expect(container.querySelector('pre .token.string')?.textContent).toBe(
      '"hi"',
    );
  });
});
