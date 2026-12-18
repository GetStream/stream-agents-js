import { useRef, useState } from 'react';
import { useIsomorphicLayoutEffect } from '../internal/hooks.js';
import type { Session } from '../../session/session.js';
import { Tools } from '../../tools/tools.js';
import type { Tool } from '../../tools/types.js';

/**
 * Offers `tool` to the session's agent while the component is mounted, with `addTools`, and
 * withdraws it with `removeTool` on unmount or when `session` or `tool.name` changes. What the
 * model is told of it is read once per session and name; the latest `run` is the one called,
 * so a re-render with new state does not offer it again. Answers why the last add or removal
 * failed, such as the 409 for a name the session already has, or undefined once one after it
 * worked: a failure that was put right is not still shown.
 */
export function useTool<In>(
  session: Session | undefined,
  tool: Tool<In>,
): Error | undefined {
  const latest = useRef(tool);
  const given = useRef(session);
  const queue = useRef(Promise.resolve());
  const [failure, setFailure] = useState<Error>();
  // Only committed renders can update the handler. A change of registration
  // withdraws the previous one before this effect publishes the new callback.
  useIsomorphicLayoutEffect(() => {
    latest.current = tool;
    given.current = session;
  });
  useIsomorphicLayoutEffect(() => {
    setFailure(undefined);
    if (!session) return;
    return offerTool(session, latest, queue, (reported) => {
      if (given.current === session) setFailure(reported);
    });
  }, [session, tool.name]);
  return failure;
}

/**
 * @internal What `useTool` does when it mounts, returning what it does when it unmounts. Each
 * change waits in `queue` for the one before, so a tool is withdrawn only once it was added:
 * withdrawn after a refused add, it would be the session's own of the same name that went.
 * `reported` is told each outcome: the error, or undefined for one that worked.
 */
export function offerTool<In>(
  session: Session,
  latest: { readonly current: Tool<In> },
  queue: { current: Promise<void> },
  reported: (failure: Error | undefined) => void,
): () => void {
  const declaration = latest.current;
  const { name } = declaration;
  let withdrawn = false;
  const report = (cause: unknown): void =>
    reported(cause instanceof Error ? cause : new Error(String(cause)));
  const added = queue.current.then(async () => {
    if (withdrawn) return false;
    try {
      await session.addTools(
        new Tools().register<In>({
          ...declaration,
          run: (input, context) => {
            if (withdrawn) throw new Error('Tool was withdrawn');
            return latest.current.run(input, context);
          },
        }),
      );
      reported(undefined);
      return true;
    } catch (cause) {
      report(cause);
      return false;
    }
  });
  queue.current = added.then(() => undefined);
  return () => {
    withdrawn = true;
    queue.current = added
      .then(async (offered) => {
        if (offered) {
          await session.removeTool(name);
          reported(undefined);
        }
      })
      .catch(report);
  };
}
