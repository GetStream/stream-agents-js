import {
  A2uiExpressionError,
  analyzeRegex,
  MAX_REGEX_VALUE_CODE_POINTS,
} from '@a2ui/web_core';

type Validation = {
  valid: boolean;
  code?: string;
  message?: string;
  severity?: string;
};

export const validateRequired = (value: unknown): Validation => {
  const valid = !(
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
  return { valid, ...(valid ? {} : { message: 'This field is required.' }) };
};

// The patterns compiled last, the most recently used last, as the A2UI core keeps them.
const REGEX_CACHE_SIZE = 256;

const regexes = new Map<string, RegExp>();

// A pattern of the A2UI regex dialect, compiled in Unicode mode as the A2UI core runs it: a
// portable subset of ECMAScript's, without the patterns that could backtrack catastrophically.
const compiledRegex = (pattern: string) => {
  const cached = regexes.get(pattern);
  if (cached) {
    regexes.delete(pattern);
    regexes.set(pattern, cached);
    return cached;
  }
  const analysis = analyzeRegex(pattern);
  if (!analysis.ok) {
    throw new A2uiExpressionError(
      `Invalid or unsafe regex pattern (${analysis.reason}): ${pattern}`,
      'regex',
    );
  }
  let compiled: RegExp;
  try {
    compiled = new RegExp(pattern, 'u');
  } catch (error) {
    throw new A2uiExpressionError(
      `Invalid regex pattern (UNSUPPORTED_SYNTAX): ${pattern}`,
      'regex',
      error,
    );
  }
  if (regexes.size >= REGEX_CACHE_SIZE) {
    const oldest = regexes.keys().next().value;
    if (oldest !== undefined) regexes.delete(oldest);
  }
  regexes.set(pattern, compiled);
  return compiled;
};

export const validateRegex = (value: unknown, pattern: string): Validation => {
  const compiled = compiledRegex(pattern);
  const text = String(value ?? '');
  // A value longer than the A2UI core matches against fails, rather than being matched.
  let codePoints = 0;
  for (const _ of text) {
    if (++codePoints > MAX_REGEX_VALUE_CODE_POINTS) {
      return {
        message: 'Value exceeds the maximum length for pattern matching.',
        valid: false,
      };
    }
  }
  const valid = compiled.test(text);
  return {
    valid,
    ...(valid ? {} : { message: 'Value does not match required pattern.' }),
  };
};

export const validateLength = (
  value: unknown,
  min?: number,
  max?: number,
): Validation => {
  const length =
    typeof value === 'string' || Array.isArray(value) ? value.length : 0;
  if (min !== undefined && !isNaN(min) && length < min) {
    return { message: `Minimum length is ${min}.`, valid: false };
  }
  if (max !== undefined && !isNaN(max) && length > max) {
    return { message: `Maximum length is ${max}.`, valid: false };
  }
  return { valid: true };
};

const DECIMAL_NUMBER =
  /^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;

// A number, or one written as decimal text, as a TextField of numbers keeps it. Anything else,
// blank text, `null` and a missing value included, is no number rather than 0.
export const parseNumericValue = (value: unknown) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return DECIMAL_NUMBER.test(trimmed) ? Number(trimmed) : Number.NaN;
  }
  return Number.NaN;
};

export const validateNumeric = (
  value: unknown,
  min?: number,
  max?: number,
): Validation => {
  const number = parseNumericValue(value);
  if (!Number.isFinite(number))
    return { message: 'Value must be a valid number.', valid: false };
  if (min !== undefined && !isNaN(min) && number < min) {
    return { message: `Minimum value is ${min}.`, valid: false };
  }
  if (max !== undefined && !isNaN(max) && number > max) {
    return { message: `Maximum value is ${max}.`, valid: false };
  }
  return { valid: true };
};

const EMAIL = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export const validateEmail = (value: unknown): Validation => {
  const valid = typeof value === 'string' && EMAIL.test(value);
  return valid
    ? { valid }
    : {
        code: 'INVALID_EMAIL',
        message: 'Please enter a valid email address (e.g. user@example.com).',
        severity: 'error',
        valid,
      };
};
