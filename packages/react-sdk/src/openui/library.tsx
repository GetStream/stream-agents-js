import { useContext } from 'react';
import {
  type ComponentRenderer,
  defineComponent,
  type Library,
  type PromptOptions,
  type ToolSpec,
} from '@openuidev/react-lang';
import {
  openuiChatLibrary,
  openuiChatPromptOptions,
} from '@openuidev/react-ui/genui-lib';
import { z } from 'zod/v4';
import {
  type AIUIClientToolDefinition,
  type AIUIComponent,
  type AIUIComponentDefinition,
  AIUIComponentView,
  aiUISentence,
  aiUITypeName,
  isRecord,
} from '@stream-io/stream-agents/react';
import {
  aiUIMediaSource,
  type AIUIMediaURL,
} from '../generative-ui/AIUIMedia.js';
import type { OpenUIEngine, OpenUIError } from './OpenUIRenderer.js';
import { OpenUIReplyContext } from './replyContext.js';

/** A library of OpenUI components, as `createLibrary` of `@openuidev/react-lang` makes one. */
export type OpenUILibrary = Library;

/** The OpenUI type of one of the app's components, named as the library names its own. */
export const openUITypeName = aiUITypeName;

/**
 * What an app's component is for, as the agent reads it: what it shows, what each parameter
 * holds, since OpenUI passes them by position and its signatures name only their types, and
 * what its events do, since it reports them itself. As StreamChatOpenUI describes it.
 */
export const openUIDescriptionOf = ({
  description,
  events,
  parameters,
}: AIUIComponentDefinition) =>
  [
    description,
    ...parameters.flatMap(({ description: about, name }) =>
      about ? [`${name}: ${about}`] : [],
    ),
    ...events.map((event) => event.description),
  ]
    .filter((note) => note.trim() !== '')
    .map(aiUISentence)
    .join(' ');

/** An app's component's parameters as the props of an OpenUI component, in their order. */
export const openUIPropsOf = ({ parameters }: AIUIComponentDefinition) =>
  z.object(
    Object.fromEntries(
      parameters.map(({ isRequired, name, type }) => {
        const schema = z.fromJSONSchema(type as never);
        return [name, isRequired ? schema : schema.optional()];
      }),
    ),
  );

// The props of the library's components that hold its content, such as a Card's children or a
// TabItem's content, which the app's components join: the ones that already take TextContent.
const contentSlotsOf = (library: Library) => {
  const { $defs } = library.toJSONSchema() as {
    $defs?: Record<string, { properties?: Record<string, unknown> }>;
  };
  return Object.entries($defs ?? {}).flatMap(([name, schema]) =>
    Object.entries(schema.properties ?? {})
      .filter(([, prop]) =>
        JSON.stringify(prop).includes('"#/$defs/TextContent"'),
      )
      .map(([prop]) => `${name}.${prop}`),
  );
};

// One of the app's components where the agent placed it in a reply's program.
const PlacedComponent = ({
  component,
  props,
}: {
  component: AIUIComponent;
  props: Record<string, unknown>;
}) => {
  const reply = useContext(OpenUIReplyContext);
  if (!reply) return null;
  const { engine, isStreaming, messageId } = reply;
  const { name } = component.definition;
  // A prop the agent left out is no argument, rather than one of no value.
  const args = Object.fromEntries(
    Object.entries(props).filter(
      ([, value]) => value !== undefined && value !== null,
    ),
  );
  return (
    <AIUIComponentView
      args={args}
      component={component}
      context={{
        emit: (event, label, payload = {}) =>
          void engine.host.send({
            format: 'openui',
            label,
            messageId,
            name: event,
            payload: { ...payload, component: name },
          }),
        host: engine.host,
        isStreaming,
        messageId,
      }}
    />
  );
};

// The app's components as OpenUI components, each where the library's own content goes. One
// whose parameters OpenUI can't take, or whose name the library already has, is left out, so it
// never replaces one of the library's own.
const withAppComponents = (
  library: Library,
  components: AIUIComponent[],
  report?: (error: OpenUIError) => void,
): Library => {
  const taken = new Set(Object.keys(library.components));
  const slots = contentSlotsOf(library);
  const added = components.flatMap((component) => {
    const name = openUITypeName(component.definition.name);
    if (taken.has(name)) {
      report?.({
        code: 'component-name-taken',
        component: name,
        message: `The component ${component.definition.name} is left out of OpenUI: its name ${name} is taken`,
      });
      return [];
    }
    try {
      const defined = defineComponent({
        component: ({ props }) => (
          <PlacedComponent
            component={component}
            props={props as Record<string, unknown>}
          />
        ),
        description: openUIDescriptionOf(component.definition),
        name,
        props: openUIPropsOf(component.definition),
      });
      taken.add(name);
      return [{ component: defined, slots }];
    } catch (error) {
      report?.({
        code: 'component-error',
        component: name,
        message: `The component ${component.definition.name} can't join OpenUI: ${String(error)}`,
      });
      return [];
    }
  });
  if (added.length === 0 || !library.extend) return library;
  return library.extend({ components: { add: added } });
};

// Each `src` the agent wrote in a component's props, as `mediaURL` allows it, or left out.
const withMediaSources = (value: unknown, mediaURL: AIUIMediaURL): unknown => {
  if (Array.isArray(value))
    return value.map((item) => withMediaSources(item, mediaURL));
  if (!isRecord(value) || value.type === 'element') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === 'src'
        ? (aiUIMediaSource(item, mediaURL) ?? '')
        : withMediaSources(item, mediaURL),
    ]),
  );
};

// The library's components that draw media the agent links to, each loading only what
// `mediaURL` allows, as it is drawn rather than once it is on the page.
const withMediaURL = (library: Library, mediaURL: AIUIMediaURL): Library => {
  if (!library.extend) return library;
  const { $defs } = library.toJSONSchema() as {
    $defs?: Record<string, unknown>;
  };
  const override = Object.values(library.components)
    .filter((component) =>
      JSON.stringify($defs?.[component.name] ?? {}).includes('"src"'),
    )
    .map((component) => {
      const Draw = component.component as ComponentRenderer;
      return defineComponent({
        component: (({ props, ...rest }) => (
          <Draw
            {...rest}
            props={withMediaSources(props, mediaURL) as typeof props}
          />
        )) as ComponentRenderer,
        description: component.description,
        name: component.name,
        props: component.props,
      });
    });
  return override.length
    ? library.extend({ components: { override } })
    : library;
};

const librariesByEngine = new WeakMap<OpenUIEngine, Library>();

/** The library a conversation's replies are written with: the renderer's, with the app's components. */
export const libraryOf = (engine: OpenUIEngine) => {
  let library = librariesByEngine.get(engine);
  if (!library) {
    library = withMediaURL(
      withAppComponents(
        engine.options.library ?? openuiChatLibrary,
        engine.host.components,
        (error) => engine.report(error),
      ),
      engine.mediaURL,
    );
    librariesByEngine.set(engine, library);
  }
  return library;
};

// One of the app's tools as the model's instructions list it, saying whether a Query can run it.
const toolSpecOf = ({
  description,
  inputSchema,
  name,
  readOnly,
}: AIUIClientToolDefinition): ToolSpec => ({
  annotations: { readOnlyHint: readOnly === true },
  description: [
    description,
    readOnly
      ? 'Read-only: use it in Query() or Mutation().'
      : 'It changes something: use it only in Mutation(), which runs when the person taps.',
  ]
    .filter((part) => part && part.trim() !== '')
    .join(' '),
  inputSchema: inputSchema ?? { type: 'object' },
  name,
  outputSchema: {},
});

/**
 * The instructions that teach a model to write OpenUI with `library` and `components`, call
 * the app's `tools`, and heed the app's own `instructions`, which come first.
 */
export const instructionsFor = (
  components: AIUIComponent[],
  {
    instructions,
    library,
    tools = [],
  }: {
    instructions?: string;
    library?: Library;
    tools?: AIUIClientToolDefinition[];
  } = {},
) => {
  const base: PromptOptions = library ? {} : openuiChatPromptOptions;
  const options: PromptOptions = {
    ...base,
    ...(instructions?.trim()
      ? {
          preamble: [instructions.trim(), base.preamble]
            .filter(Boolean)
            .join('\n\n'),
        }
      : {}),
    ...(tools.length
      ? { tools: [...(base.tools ?? []), ...tools.map(toolSpecOf)] }
      : {}),
  };
  return withAppComponents(library ?? openuiChatLibrary, components).prompt(
    options,
  );
};
