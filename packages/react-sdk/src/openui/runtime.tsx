// The part of the OpenUI renderer that runs the official OpenUI packages. It loads when a reply
// first shows OpenUI: the component library is large, and of no use to an app whose agent never
// writes OpenUI.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type OpenUIError as LangError,
  type ParseResult,
  Renderer,
} from '@openuidev/react-lang';
import {
  type AIUIDocument,
  aiUIDocumentText,
  isRecord,
} from '@stream-io/stream-agents/react';

import { aiUILinkOpener } from '../generative-ui/AIUIHelpers.js';
import type { OpenUIEngine, OpenUIError } from './OpenUIRenderer.js';
import {
  actOn,
  hostToolProvider,
  isControl,
  mutationToolsOf,
  type Pressed,
  pressedOf,
  TOOL_PRESS_MS,
} from './actions.js';
import { type instructionsFor, libraryOf } from './library.js';
import { OpenUIReplyContext } from './replyContext.js';
import { secretsOf, withoutSecrets } from './secrets.js';

const errorOf = ({
  code,
  component,
  message,
  statementId,
}: LangError): OpenUIError => ({
  code,
  message,
  ...(component ? { component } : {}),
  ...(statementId ? { statementId } : {}),
});

// Each error of a reply once, and only once the reply is written: while it streams, a program
// is unfinished, and what it lacks is still coming.
const reportOnce = (
  engine: OpenUIEngine,
  messageId: string,
  errors: LangError[],
) => {
  let reported = engine.reported.get(messageId);
  if (!reported) engine.reported.set(messageId, (reported = new Set()));
  for (const error of errors) {
    if (error.severity === 'warning') continue;
    const key = [error.code, error.message, error.statementId].join('\u0000');
    if (reported.has(key)) continue;
    reported.add(key);
    engine.report(errorOf(error), messageId);
  }
};

// Whether a program, as OpenUI read it, draws nothing: no root, such as words that aren't
// OpenUI at all.
const drawsNothing = (parsed: ParseResult | null) =>
  !!parsed && !parsed.root && !parsed.rootExpression;

/** A reply's UI, following its program as the agent writes it. */
export const OpenUIReplyContent = ({
  document,
  engine,
  messageId,
}: {
  document: AIUIDocument;
  engine: OpenUIEngine;
  messageId: string;
}) => {
  const library = libraryOf(engine);
  const { isStreaming } = document;
  const program = aiUIDocumentText(document);
  const errors = useRef<LangError[]>([]);
  const parsed = useRef<ParseResult | null>(null);
  const reply = useMemo(
    () => ({ engine, isStreaming, messageId }),
    [engine, isStreaming, messageId],
  );
  // What the person entered, kept by the host, so it survives scrolling and remounts.
  const [initialState] = useState(() => {
    const kept = engine.host.state(messageId);
    return isRecord(kept) ? kept : undefined;
  });
  // What the person last pressed, whose words their message says.
  const pressed = useRef<Pressed | undefined>(undefined);
  // The program's state as OpenUI last gave it, secrets and all, which never leaves this reply.
  const state = useRef<Record<string, unknown> | undefined>(initialState);
  // When the person last pressed a control in this reply's UI, which the tools it runs count as
  // theirs for a moment.
  const pressedAt = useRef(-Infinity);
  // The tools a program's Query() and Mutation() run: the renderer's, else the host's.
  const toolProvider = useMemo(
    () =>
      engine.options.toolProvider ??
      hostToolProvider(
        engine,
        (name) =>
          // Read when a tool runs, not while rendering.
          // eslint-disable-next-line react-hooks/purity
          Date.now() - pressedAt.current < TOOL_PRESS_MS &&
          mutationToolsOf(parsed.current).has(name),
      ),
    [engine],
  );
  // Once the reply is written: what is wrong with its program, and whether it draws anything,
  // as OpenUI last read it.
  useEffect(() => {
    if (isStreaming) return;
    reportOnce(engine, messageId, errors.current);
    if (drawsNothing(parsed.current)) engine.drewNothing(messageId, program);
  }, [engine, isStreaming, messageId, program]);
  const follow = aiUILinkOpener(engine.host);
  const secrets = () => secretsOf(parsed.current);
  return (
    <OpenUIReplyContext.Provider value={reply}>
      <div
        className="str-agents__openui"
        onAuxClickCapture={follow}
        onClickCapture={(event) => {
          if (isControl(event.target)) pressedAt.current = Date.now();
          pressed.current = pressedOf(event.target) ?? pressed.current;
          follow(event);
        }}
      >
        <Renderer
          {...(initialState ? { initialState } : {})}
          isStreaming={isStreaming}
          library={library}
          onAction={(event) => {
            actOn(engine, messageId, event, {
              pressed: pressed.current,
              secrets: secrets(),
              state: state.current,
            });
            pressed.current = undefined;
          }}
          onError={(found) => {
            errors.current = found;
            if (!isStreaming) reportOnce(engine, messageId, found);
          }}
          onParseResult={(result) => {
            parsed.current = result;
            if (!isStreaming && drawsNothing(result))
              engine.drewNothing(messageId, program);
          }}
          onStateUpdate={(next) => {
            state.current = next;
            engine.host.setState(messageId, withoutSecrets(next, secrets()));
          }}
          response={program}
          toolProvider={toolProvider}
        />
      </div>
    </OpenUIReplyContext.Provider>
  );
};

// The library's instructions load with the runtime, for the renderer's entry to reach.
export { instructionsFor } from './library.js';

/** What the renderer's entry reaches once the runtime loads. */
export type OpenUIRuntime = {
  instructionsFor: typeof instructionsFor;
  OpenUIReplyContent: typeof OpenUIReplyContent;
};
