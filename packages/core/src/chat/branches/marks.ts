import { RouterError } from '../../errors/index.js';
import { messageField } from '../message-field.js';

/**
 * The codes a regenerate, an edit or an activation is refused with that a page shows the
 * person, since each says to carry on in a new chat or that the branch is gone:
 *
 * - `branch_limit_reached` (409): the conversation has used its 100 edit and regenerate
 *   points. Asking and reading still work; only another regenerate or edit is refused.
 * - `branch_too_long` (409): bringing the branch back would send more than 100 messages again.
 * - `branch_unavailable` (410): the branch's copies were deleted, as a memory truncate deletes
 *   them, so it can be neither read nor brought back.
 */
export type BranchErrorCode =
  'branch_limit_reached' | 'branch_too_long' | 'branch_unavailable';

const BRANCH_ERROR_CODES: ReadonlySet<string> = new Set<BranchErrorCode>([
  'branch_limit_reached',
  'branch_too_long',
  'branch_unavailable',
]);

/** The branch refusal `error` is, or undefined for any other failure. */
export function branchErrorOf(error: unknown): BranchErrorCode | undefined {
  return error instanceof RouterError &&
    error.code &&
    BRANCH_ERROR_CODES.has(error.code)
    ? (error.code as BranchErrorCode)
    : undefined;
}

/**
 * Where a message stands among its alternatives, as the router marked it in Stream Chat: what
 * a ‹ i/n › control shows, and the response `responses.siblings` lists it by.
 */
export interface SupportBranch {
  /** reply for an answer and its regenerations, question for a question and its edits. */
  readonly of: 'reply' | 'question';
  /** Its place, from 1, oldest first: the i of ‹ i/n ›. */
  readonly index: number;
  /** How many there are: the n. */
  readonly count: number;
  /** The response the message belongs to. */
  readonly responseId: string;
  /** The response it was answered after, or the empty string for a conversation's first. */
  readonly parentResponseId: string;
  /** The first response that answered its question, or the empty string. */
  readonly questionResponseId: string;
}

/**
 * The `support_branch` mark of a Stream Chat message, or undefined for a message without one:
 * one somebody else wrote, one from before branches, or one typed during a call.
 *
 * The router leaves `of`, `index` and `count` out of the mark of a message with no
 * alternatives, which is 1 of 1, a reply or a question by who wrote it (`support_runtime.role`);
 * a place it cannot read is 1 of 1 too, as the router reads it.
 *
 * For an app rendering ‹ i/n › without the React components, whose `fromStreamMessage` reads
 * the same mark. It takes a message from stream-chat 9 or 10, or a `BranchMessage` that
 * `responses.branch` read back.
 */
export function supportBranchOf(message: object): SupportBranch | undefined {
  const mark = messageField(message, 'support_branch');
  if (typeof mark !== 'object' || mark === null || Array.isArray(mark)) {
    return undefined;
  }
  const field = (key: string): unknown =>
    (mark as Record<string, unknown>)[key];
  const responseId = field('response_id');
  if (typeof responseId !== 'string' || !responseId) {
    return undefined;
  }
  const of = field('of');
  const index = field('index');
  const count = field('count');
  const placed =
    (of === 'reply' || of === 'question') &&
    typeof index === 'number' &&
    typeof count === 'number' &&
    index >= 1 &&
    index <= count;
  const alone = placed ? undefined : roleOf(message);
  if (!placed && !alone) {
    return undefined;
  }
  const parent = field('parent_response_id');
  const question = field('question_response_id');
  return {
    of: placed ? of : (alone as 'reply' | 'question'),
    index: placed ? index : 1,
    count: placed ? count : 1,
    responseId,
    parentResponseId: typeof parent === 'string' ? parent : '',
    questionResponseId: typeof question === 'string' ? question : '',
  };
}

/** reply for a message of the agent's, question for one of the person's, by `support_runtime.role`. */
function roleOf(message: object): 'reply' | 'question' | undefined {
  const runtime = messageField(message, 'support_runtime');
  const role =
    typeof runtime === 'object' && runtime !== null
      ? (runtime as Record<string, unknown>)['role']
      : undefined;
  return role === 'assistant'
    ? 'reply'
    : role === 'user'
      ? 'question'
      : undefined;
}
