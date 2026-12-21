/*
 * Copyright 2024 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// The basic catalog's functions, ported from `@a2ui/web_core` 0.15.0
// (`src/common/basic_functions.js` and `src/catalogs/basic/v1/functions/basic_functions.js`), with
// the regex dialect and the numbers written as text of 0.18.0. The
// package only exports them from entries that also define its web components, which React Native
// cannot load. Their schemas come from the basic catalog's own document; drop this file once the
// package exports them on their own.
import {
  A2uiExpressionError,
  createFunctionImplementation,
  type DataContext,
  type FunctionApi,
  type FunctionImplementation,
} from '@a2ui/web_core';

import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatString,
  pluralize,
  resolveLocale,
} from './format.js';
import {
  parseNumericValue,
  validateEmail,
  validateLength,
  validateNumeric,
  validateRegex,
  validateRequired,
} from './validation.js';

// A check's result counts as its `valid`, so `and` and `or` combine checks as well as booleans.
const isTruthyOrValid = (value: unknown) => {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const { valid } = value as { valid?: unknown };
    if (typeof valid === 'boolean') return valid;
  }
  return !!value;
};

const atLeastTwo = (values: unknown, name: string): unknown[] => {
  if (!Array.isArray(values) || values.length < 2) {
    throw new A2uiExpressionError(`${name} requires at least 2 values`, name);
  }
  return values;
};

type Args = Record<string, unknown>;

type Execute = (args: Args, context: DataContext) => unknown;

// The functions whose `value` may also be text, `null` or missing, as the A2UI core runs them.
const NUMBERS_AS_TEXT = new Set([
  'formatCurrency',
  'formatNumber',
  'numeric',
  'pluralize',
]);

type Schema = { parse: (args: unknown, ...rest: unknown[]) => unknown };

// `schema`, whose `value` may also be text, `null` or `undefined`, as a number the person typed
// or a binding to nothing arrives. The rest of the arguments are checked as the schema has them,
// and what the catalog writes for the agent is the schema's own: only the call is widened.
const withNumberAsText = <T extends Schema>(schema: T): T => {
  const widened = Object.create(schema) as T;
  widened.parse = (args, ...rest) => {
    if (typeof args === 'object' && args !== null && 'value' in args) {
      const { value } = args as Args;
      if (value === null || value === undefined || typeof value === 'string') {
        const parsed = schema.parse({ ...args, value: 0 }, ...rest);
        return { ...(parsed as Args), value };
      }
    }
    return schema.parse(args, ...rest);
  };
  return widened;
};

/**
 * The basic catalog's functions, for the function definitions `apis` of its document, with
 * `openUrl` run by `openUrl`, which decides which links open. Formatting follows `locale`, or the device's.
 */
export const basicFunctionsOf = (
  apis: Map<string, FunctionApi>,
  {
    locale,
    openUrl,
    openUrlSchemes,
  }: {
    openUrl: (url: string) => void;
    locale?: string | undefined;
    openUrlSchemes?: readonly string[] | undefined;
  },
): FunctionImplementation[] => {
  const schemes =
    openUrlSchemes &&
    new Set(openUrlSchemes.map((scheme) => scheme.toLowerCase()));
  const resolved = resolveLocale(locale);
  const number = parseNumericValue;
  const optionalNumber = (value: unknown) =>
    value === undefined ? undefined : Number(value);
  const executors: Record<string, Execute> = {
    and: ({ values }) => atLeastTwo(values, 'and').every(isTruthyOrValid),
    email: ({ value }) => validateEmail(value),
    formatCurrency: ({ currency, decimals, grouping, value }) =>
      formatCurrency(
        number(value),
        currency,
        optionalNumber(decimals),
        grouping as boolean | undefined,
        resolved,
      ),
    formatDate: ({ format, value }) =>
      formatDate(value, format as string | undefined, resolved),
    formatNumber: ({ decimals, grouping, value }) =>
      formatNumber(
        number(value),
        optionalNumber(decimals),
        grouping as boolean | undefined,
        resolved,
      ),
    formatString: ({ value }, context) =>
      formatString(String(value ?? ''), context),
    length: ({ max, min, value }) =>
      validateLength(value, optionalNumber(min), optionalNumber(max)),
    not: ({ value }) => !isTruthyOrValid(value),
    numeric: ({ max, min, value }) =>
      validateNumeric(value, optionalNumber(min), optionalNumber(max)),
    // The host decides which links open: by default web and email links, and with the app's own
    // `open`, whatever the app opens, such as its own deep links. A platform that names
    // `openUrlSchemes` refuses the rest first, as the A2UI core's own openUrl reports them.
    openUrl: ({ url }) => {
      if (typeof url !== 'string') return;
      if (schemes) {
        const scheme = /^([a-z][a-z0-9+.-]*):/i
          .exec(url.trim())?.[1]
          ?.toLowerCase();
        if (!scheme || !schemes.has(scheme)) {
          throw new A2uiExpressionError(
            `Unsupported URL scheme: ${scheme ?? url}`,
            'openUrl',
          );
        }
      }
      openUrl(url);
    },
    or: ({ values }) => atLeastTwo(values, 'or').some(isTruthyOrValid),
    pluralize: (args) => pluralize(number(args.value), args, resolved),
    regex: ({ pattern, value }) => validateRegex(value, String(pattern)),
    required: ({ value }) => validateRequired(value),
  };
  return [...apis.values()].flatMap((api) => {
    const execute = executors[api.name];
    if (!execute) return [];
    const implementation = createFunctionImplementation(
      api as never,
      execute as never,
    ) as FunctionImplementation;
    return [
      NUMBERS_AS_TEXT.has(api.name)
        ? {
            ...implementation,
            schema: withNumberAsText(implementation.schema as Schema),
          }
        : implementation,
    ] as FunctionImplementation[];
  });
};
