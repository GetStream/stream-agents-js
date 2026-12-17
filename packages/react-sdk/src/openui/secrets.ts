import type { ElementNode, ParseResult } from '@openuidev/react-lang';
import { isRecord, withoutSecretValues } from '@stream-io/stream-agents/react';

/** The fields of a reply's program the person types secrets in, such as a password. */
export type OpenUISecrets = {
  /** The names of its password inputs. */
  fields: Set<string>;
  /** The `$variables` they are bound to. */
  variables: Set<string>;
};

/** The password inputs of a program as OpenUI read it, and what they are bound to. */
export const secretsOf = (parsed: ParseResult | null): OpenUISecrets => {
  const secrets: OpenUISecrets = { fields: new Set(), variables: new Set() };
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!isRecord(value)) return;
    if (value.type === 'element') {
      const { props, typeName } = value as unknown as ElementNode;
      if (typeName === 'Input' && props.type === 'password') {
        if (typeof props.name === 'string') secrets.fields.add(props.name);
        const bound = props.value;
        if (
          isRecord(bound) &&
          bound.k === 'StateRef' &&
          typeof bound.n === 'string'
        ) {
          secrets.variables.add(bound.n.replace(/^\$/, ''));
        }
      }
      Object.values(props).forEach(visit);
    }
  };
  visit(parsed?.root);
  return secrets;
};

const isSecretKey = (key: string, secrets: OpenUISecrets) =>
  secrets.fields.has(key) || secrets.variables.has(key.replace(/^\$/, ''));

// What the person typed in the program's secret fields, wherever the state holds it.
export const secretValuesIn = (
  state: Record<string, unknown>,
  secrets: OpenUISecrets,
) => {
  const values: string[] = [];
  const take = (item: unknown) => {
    const value = isRecord(item) && 'value' in item ? item.value : item;
    if (typeof value === 'string' && value !== '') values.push(value);
  };
  for (const [key, item] of Object.entries(state)) {
    if (isSecretKey(key, secrets)) take(item);
    else if (isRecord(item)) {
      for (const [field, entry] of Object.entries(item)) {
        if (isSecretKey(field, secrets)) take(entry);
      }
    }
  }
  return values;
};

/**
 * A program's state or a form's values without what the person typed in its secret fields,
 * such as a password, which neither reaches the agent nor is kept: the fields are left out, and
 * their values are taken out of anything else that holds them.
 */
export const withoutSecrets = (
  state: Record<string, unknown>,
  secrets: OpenUISecrets,
): Record<string, unknown> => {
  const values = secretValuesIn(state, secrets);
  const kept = Object.fromEntries(
    Object.entries(state).flatMap(([key, item]) => {
      if (isSecretKey(key, secrets)) return [];
      if (!isRecord(item) || 'value' in item) return [[key, item]];
      return [
        [
          key,
          Object.fromEntries(
            Object.entries(item).filter(
              ([field]) => !isSecretKey(field, secrets),
            ),
          ),
        ],
      ];
    }),
  );
  return withoutSecretValues(kept, values);
};
