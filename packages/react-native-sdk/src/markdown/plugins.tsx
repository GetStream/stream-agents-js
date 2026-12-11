import React, {
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
} from 'react';

/** What a code block of a language with a view of its own is drawn from. */
export type AIMarkdownCodeBlockProps = {
  /** The block's text, such as a chart's JSON. */
  readonly data: string;
  /** The block's language, as the reply names it. */
  readonly language: string;
  /** The block as code, highlighted when a plugin highlights it, for a view that can't draw it. */
  readonly fallback: ReactNode;
};

/** The views of code blocks by their language, such as `mermaid`, in place of code. */
export type AIMarkdownCodeBlocks = Readonly<
  Record<string, ComponentType<AIMarkdownCodeBlockProps>>
>;

/**
 * What a highlighter draws: a fenced block's code, in the language it names, as text the code
 * block lays out.
 */
export type AICodeHighlighterProps = {
  readonly code: string;
  readonly language: string;
};

/**
 * What the agent's Markdown draws beyond text, opted into by the app: views of code blocks by
 * their language, and a highlighter for the others. Made by the plugins under
 * `@stream-io/stream-agents-react-native/plugins/*`, whose libraries an app installs only for
 * what it uses, or by the app itself.
 */
export type AIMarkdownPlugin = {
  /** Views of code blocks by their language, such as `{ mermaid: MyChart }`. */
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

export type AIMarkdownPluginsProviderProps = {
  /**
   * What the agent's Markdown draws beyond text, later ones over earlier ones. Keep the array
   * the same between renders, declared outside the component or memoised.
   */
  readonly plugins: readonly AIMarkdownPlugin[];
  readonly children?: ReactNode;
};

/**
 * Sets what the agent's Markdown inside it draws beyond text, over the plugins of a provider
 * around it. Without a plugin, code blocks show as plain code.
 *
 * ```tsx
 * import { aiChartsPlugin } from "@stream-io/stream-agents-react-native/plugins/charts";
 * import { aiCodePlugin } from "@stream-io/stream-agents-react-native/plugins/code";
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
}: AIMarkdownPluginsProviderProps) => {
  const inherited = useMarkdownPlugins();
  const merged = useMemo(
    () => (plugins.length ? mergePlugins(inherited, plugins) : inherited),
    [inherited, plugins],
  );
  return (
    <PluginsContext.Provider value={merged}>{children}</PluginsContext.Provider>
  );
};
