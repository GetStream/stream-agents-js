import type { Schemas } from '../client/client.js';
import { ConfigurationError } from '../errors/index.js';
import type { Declaration, Harness, Pipeline, Skill } from './types.js';

/** Renders a skill the way the sync request takes it. */
export function skillRequest(
  skill: Skill,
): Omit<Schemas['SkillRequest'], 'config_id'> {
  return {
    name: skill.name,
    description: skill.description,
    instructions: skill.instructions,
    ...(skill.captureVideo === undefined
      ? {}
      : { capture_video: skill.captureVideo }),
    ...(skill.deadlineMs ? { deadline_ms: skill.deadlineMs } : {}),
    ...(skill.files && Object.keys(skill.files).length > 0
      ? { files: skill.files }
      : {}),
  };
}

/**
 * Renders what agent.yaml declared into a sync request. Only what it names is sent, so the
 * router leaves whatever is stored for the rest.
 */
export function declaredRequest(
  declared: Declaration,
): Partial<Schemas['SyncAgentRequest']> {
  return {
    ...(declared.mode ? { mode: declared.mode } : {}),
    ...(declared.region ? { region: declared.region } : {}),
    ...(declared.stt ? { stt: declared.stt } : {}),
    ...(declared.tts ? { tts: declared.tts } : {}),
    ...(declared.sts === undefined ? {} : { sts: declared.sts }),
    ...(declared.voice ? { voice: declared.voice } : {}),
    ...(declared.llm ? { llm: declared.llm } : {}),
    ...(declared.harness ? { harness: declared.harness } : {}),
    ...(declared.role ? { role: declared.role } : {}),
    ...(declared.search ? { search: declared.search } : {}),
    ...(declared.image === undefined ? {} : { image: declared.image }),
    ...(declared.promptCacheTtl
      ? { prompt_cache_ttl: declared.promptCacheTtl }
      : {}),
    ...(declared.greeting ? { greeting: declared.greeting } : {}),
    // An empty list is sent, since that is how a file removes the stored groups.
    ...(declared.tools ? { tools: declared.tools } : {}),
    ...(declared.channels ? { channels: declared.channels } : {}),
    // An empty list is sent, since that is how a file leaves the agent its own channel alone.
    ...(declared.chatChannels ? { chat_channels: declared.chatChannels } : {}),
    // An empty list is sent, since that is how a file removes the stored agents.
    ...(declared.agents ? { agents: declared.agents } : {}),
    ...(declared.calls ? { calls: declared.calls } : {}),
    ...(declared.scheduling ? { scheduling: declared.scheduling } : {}),
    ...(declared.moderation === undefined
      ? {}
      : { moderation: declared.moderation }),
    ...(declared.floorControl ? { floor_control: declared.floorControl } : {}),
    // An empty object is sent, since that is how a file sets every limit back to its default.
    ...(declared.limits ? { limits: declared.limits } : {}),
    ...(declared.keyterms?.length ? { keyterms: declared.keyterms } : {}),
    ...(declared.video ? { video: declared.video } : {}),
    ...(declared.dispatch ? { dispatch: declared.dispatch } : {}),
    ...(declared.sandboxOptions
      ? { sandbox_options: declared.sandboxOptions }
      : {}),
  };
}

/** The pipeline's greeting as the wire takes it, or nothing when it has none. */
export function greetingOf(pipeline: Pipeline): {
  greeting?: Schemas['Greeting'];
} {
  if (!pipeline.greeting) {
    return {};
  }
  return {
    greeting: {
      text: pipeline.greeting,
      ...(pipeline.greetingMode ? { mode: pipeline.greetingMode } : {}),
    },
  };
}

/**
 * A fingerprint of everything a sync would write.
 *
 * The router does nothing when it has seen the same one, so what goes into it has to be
 * everything that could change: keys are sorted so the same directory hashes the same way
 * twice regardless of the order the request was built in.
 */
export async function fingerprint(body: unknown): Promise<string> {
  const canonical = JSON.stringify(body, (_, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([one], [other]) =>
            one.localeCompare(other),
          ),
        )
      : value,
  );
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Refuses a harness that would mean something different on every run. */
export function validate(harness: Harness | undefined): void {
  if (!harness) {
    return;
  }
  for (const skill of harness.skills ?? []) {
    if (!skill.name) {
      throw new ConfigurationError('a skill needs a name');
    }
    if (!skill.description) {
      throw new ConfigurationError(
        `${skill.name} needs a description, since it is all the fast model sees`,
      );
    }
    if (!skill.instructions) {
      throw new ConfigurationError(
        `${skill.name} needs instructions, since they are what the subagent answers under`,
      );
    }
  }
}
