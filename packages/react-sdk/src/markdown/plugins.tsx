import {
  Component,
  type ComponentType,
  createContext,
  type ReactNode,
  Suspense,
  useContext,
  useMemo,
} from 'react';

/** What a code block of a language with a view of its own is drawn from. */
export type AIMarkdownCodeBlockProps = {
  /** The block's text, such as a chart's JSON. */
  readonly data: string;
  /** The block as code, highlighted when a plugin highlights it, for a view that can't draw it. */
  readonly fallback: ReactNode;
};

/** The views of code blocks by their language, such as `chartjs`, in place of code. */
export type AIMarkdownCodeBlocks = Readonly<
  Record<string, ComponentType<AIMarkdownCodeBlockProps>>
>;

/** What a highlighter draws: a fenced block's code, in the language it names. */
export type AICodeHighlighterProps = {
  readonly code: string;
  readonly language: string;
};

/**
 * What the agent's Markdown draws beyond text, opted into by the app: views of code blocks by
 * their language, and a highlighter for the others. Made by the plugins under
 * `@stream-io/stream-agents-react/plugins/*`, whose libraries an app installs only for what it
 * uses, or by the app itself.
 */
export type AIMarkdownPlugin = {
  /** Views of code blocks by their language, such as `{ chartjs: AIChart }`. */
  readonly codeBlocks?: AIMarkdownCodeBlocks | undefined;
  /** Draws a fenced block in a language it names. Without one, code shows plain. */
  readonly highlighter?: ComponentType<AICodeHighlighterProps> | undefined;
};

/** What the Markdown inside reads: every plugin's views and the last highlighter. */
type MarkdownPlugins = {
  readonly codeBlocks: AIMarkdownCodeBlocks;
  readonly highlighter: ComponentType<AICodeHighlighterProps> | undefined;
};

const NO_PLUGINS: MarkdownPlugins = { codeBlocks: {}, highlighter: undefined };

const PluginsContext = createContext<MarkdownPlugins>(NO_PLUGINS);

/** The plugins in effect where it is read. */
export const useMarkdownPlugins = () => useContext(PluginsContext);

/** `plugins` over `inherited`: a later plugin's view of a language over an earlier one's. */
export const mergePlugins = (
  inherited: MarkdownPlugins,
  plugins: readonly AIMarkdownPlugin[],
): MarkdownPlugins =>
  plugins.reduce<MarkdownPlugins>(
    (merged, { codeBlocks, highlighter }) => ({
      codeBlocks: codeBlocks
        ? { ...merged.codeBlocks, ...codeBlocks }
        : merged.codeBlocks,
      highlighter: highlighter ?? merged.highlighter,
    }),
    inherited,
  );

/** Sets what the Markdown inside it draws with: `plugins` over those of a provider around it. */
export const MarkdownPluginsScope = ({
  children,
  plugins,
}: {
  children?: ReactNode;
  plugins: readonly AIMarkdownPlugin[];
}) => {
  const inherited = useMarkdownPlugins();
  const merged = useMemo(
    () => (plugins.length ? mergePlugins(inherited, plugins) : inherited),
    [inherited, plugins],
  );
  return (
    <PluginsContext.Provider value={merged}>{children}</PluginsContext.Provider>
  );
};

export type AIMarkdownPluginsProviderProps = {
  /**
   * What the agent's Markdown draws beyond text, later ones over earlier ones. Keep the array
   * the same between renders, declared outside the component or memoised.
   */
  readonly plugins: readonly AIMarkdownPlugin[];
  readonly children?: ReactNode;
};

/**
 * Sets what the agent's Markdown inside it draws beyond text: replies, thinking and the text of
 * the UI it writes. Without a plugin, code blocks show as plain code.
 *
 * ```tsx
 * import { aiChartsPlugin } from "@stream-io/stream-agents-react/plugins/charts";
 * import { aiCodePlugin } from "@stream-io/stream-agents-react/plugins/code";
 *
 * const plugins = [aiChartsPlugin(), aiCodePlugin()];
 *
 * <AIMarkdownPluginsProvider plugins={plugins}>
 *   <AgentSessionView state={state} />
 * </AIMarkdownPluginsProvider>
 * ```
 */
export const AIMarkdownPluginsProvider = ({
  children,
  plugins,
}: AIMarkdownPluginsProviderProps) => (
  <MarkdownPluginsScope plugins={plugins}>{children}</MarkdownPluginsScope>
);

/** Shows what its children throw, such as a chunk that failed to load, as `fallback`. */
class Fallback extends Component<
  { children: ReactNode; fallback: ReactNode; resetKey: string },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(previous: { resetKey: string }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export type AIMarkdownLazyViewProps = {
  /** A view that may suspend while its library loads, or throw when it can't draw. */
  readonly children?: ReactNode;
  /** What shows when the view throws, such as the block as code. */
  readonly fallback: ReactNode;
  /** What shows while it loads; `fallback` when not given. */
  readonly loading?: ReactNode;
  /** What the view draws, such as the block's code: a new one tries the view again after a failure. */
  readonly resetKey: string;
};

/**
 * A plugin's view of a block, kept from breaking the reply: `loading` while its library loads,
 * and `fallback` when it fails to load or to draw.
 */
export const AIMarkdownLazyView = ({
  children,
  fallback,
  loading,
  resetKey,
}: AIMarkdownLazyViewProps) => (
  <Fallback fallback={fallback} resetKey={resetKey}>
    <Suspense fallback={loading === undefined ? fallback : loading}>
      {children}
    </Suspense>
  </Fallback>
);
