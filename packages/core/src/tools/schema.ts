import { ConfigurationError } from '../errors/index.js';
import type { Schemas } from '../client/client.js';
import type {
  ParameterSchema,
  StandardIssue,
  StandardToolSchema,
  Tool,
  ToolApproval,
} from './types.js';

export function isStandard(
  parameters: unknown,
): parameters is StandardToolSchema {
  return (
    typeof parameters === 'object' &&
    parameters !== null &&
    '~standard' in parameters
  );
}

/** The JSON Schema a tool's parameters tell the model, refusing one that is not an object. */
export function parametersOf(
  name: string,
  parameters: Tool<unknown>['parameters'],
): ParameterSchema | undefined {
  if (!isStandard(parameters)) {
    return parameters;
  }
  const standard = parameters['~standard'];
  if (typeof standard.jsonSchema?.input !== 'function') {
    throw new ConfigurationError(
      `${name}'s parameters are a Standard Schema with no JSON Schema to tell the model, ` +
        `such as a recent Zod 4 schema has (this one is ${standard.vendor}'s)`,
    );
  }
  const { $schema: _, ...schema } = standard.jsonSchema.input({
    target: 'draft-2020-12',
  });
  if (schema['type'] !== 'object') {
    throw new ConfigurationError(
      `${name}'s parameters describe ${String(schema['type'] ?? 'something else')}, and a tool takes an object`,
    );
  }
  return schema;
}

/** What a schema found wrong with a call's arguments, in words the model can correct. */
export function describeIssues(issues: ReadonlyArray<StandardIssue>): string {
  return issues
    .map((issue) => {
      const path = (issue.path ?? [])
        .map((segment) =>
          String(typeof segment === 'object' ? segment.key : segment),
        )
        .join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join('; ');
}

export function approvalOf(
  approval: ToolApproval,
): Schemas['SessionToolApproval'] {
  return {
    title: approval.title,
    ...(approval.message ? { message: approval.message } : {}),
    ...(approval.reasonArgument
      ? { reason_argument: approval.reasonArgument }
      : {}),
    ...(approval.allowTitle ? { allow_title: approval.allowTitle } : {}),
    ...(approval.declineTitle ? { decline_title: approval.declineTitle } : {}),
  };
}
