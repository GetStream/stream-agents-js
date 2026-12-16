/** What makes a directory an agent: it names it and says what it runs on. */
export const AGENT_FILE = 'agent.yaml';

/** Where a directory records the fingerprint it was last synced under, and when. */
export const AGENT_STAMP = '.agent_sync';

/** What an agent directory calls its system prompt. */
export const INSTRUCTIONS_FILE = 'instructions.md';

/** What it calls the policy screening what may be asked of it. */
export const GUARDRAIL_FILE = 'guardrail.md';

export const SKILLS_DIR = 'skills';

/** What a skill written as a folder calls the file its frontmatter and instructions are in. */
export const SKILL_FILE = 'SKILL.md';

export const KNOWLEDGE_DIR = 'knowledge';

export const SIMULATIONS_DIR = 'simulations';

/** What a knowledge directory calls the pages it is kept filled from. */
export const KNOWLEDGE_URLS_FILE = 'urls.yaml';
