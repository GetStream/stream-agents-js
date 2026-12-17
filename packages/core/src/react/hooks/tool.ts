import { useEffect, useRef, useState } from 'react';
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
  latest.current = tool;
  const queue = useRef(Promise.resolve());
  const given = useRef(session);
  given.current = session;
  const [failure, setFailure] = useState<Error>();
  useEffect(() => {
    if (!session) {
      // What failed was on a session that is no longer the one given.
      setFailure(undefined);
      return undefined;
    }
    return offerTool(session, latest, queue, (reported) => {
      // A removal that settles once no session is given is of a session that is gone.
      if (given.current) {
        setFailure(reported);
      }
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
  const { name } = latest.current;
  const report = (cause: unknown): void =>
    reported(cause instanceof Error ? cause : new Error(String(cause)));
  const added = queue.current
    .then(() =>
      session.addTools(
        new Tools().register<In>({
          ...latest.current,
          run: (input, context) => latest.current.run(input, context),
        }),
      ),
    )
    .then(
      () => {
        reported(undefined);
        return true;
      },
      (cause: unknown) => {
        report(cause);
        return false;
      },
    );
  queue.current = added.then(() => undefined);
  return () => {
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
