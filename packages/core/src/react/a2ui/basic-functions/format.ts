import {
  computed,
  type DataContext,
  ExpressionParser,
  getValue,
  isAtLeastVersion,
  isSignal,
} from '@a2ui/web_core';

/** The locale formatting falls back to when neither the app nor the device names one it has. */
const DEFAULT_LOCALE = 'en-US';

// The device's locale, as the person reads numbers and dates elsewhere.
const deviceLocale = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
};

export const resolveLocale = (asked?: string) => {
  const locale = asked || deviceLocale();
  try {
    return Intl.NumberFormat.supportedLocalesOf(locale).length > 0
      ? locale
      : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
};

const coerceToString = (value: unknown) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value) ?? String(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

const numberFormats = new Map<string, Intl.NumberFormat>();

const numberFormat = (locale: string, options: Intl.NumberFormatOptions) => {
  const key = JSON.stringify([locale, options]);
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    numberFormats.set(key, format);
  }
  return format;
};

export const formatNumber = (
  value: number,
  decimals?: number,
  grouping?: boolean,
  locale = DEFAULT_LOCALE,
) =>
  !Number.isFinite(value)
    ? ''
    : numberFormat(locale, {
        maximumFractionDigits: decimals,
        minimumFractionDigits: decimals,
        useGrouping: grouping,
      }).format(value);

// A currency's amount with `decimals` decimals, or as many as the currency has, such as none for
// yen.
export const formatCurrency = (
  value: number,
  code: unknown,
  decimals?: number,
  grouping?: boolean,
  locale = DEFAULT_LOCALE,
) => {
  if (!Number.isFinite(value)) return '';
  const currency = String(code).toUpperCase();
  const options = {
    ...(decimals === undefined
      ? {}
      : { maximumFractionDigits: decimals, minimumFractionDigits: decimals }),
    useGrouping: grouping,
  };
  try {
    return numberFormat(locale, {
      ...options,
      currency,
      style: 'currency',
    }).format(value);
  } catch {
    // Intl throws only for a code that isn't three letters. The layout is the locale's all the
    // same, so a placeholder currency is formatted as a code and replaced.
    return numberFormat(locale, {
      ...options,
      currency: 'USD',
      currencyDisplay: 'code',
      style: 'currency',
    })
      .formatToParts(value)
      .map((part) => (part.type === 'currency' ? currency : part.value))
      .join('');
  }
};

type DateNames = {
  monthsLong: string[];
  monthsShort: string[];
  weekdaysLong: string[];
  weekdaysShort: string[];
};

const dateNamesByLocale = new Map<string, DateNames>();

const dateNamesOf = (locale: string) => {
  let names = dateNamesByLocale.get(locale);
  if (!names) {
    const render = (options: Intl.DateTimeFormatOptions, dates: Date[]) => {
      const format = new Intl.DateTimeFormat(locale, {
        ...options,
        timeZone: 'UTC',
      });
      return dates.map((date) => format.format(date));
    };
    const months = Array.from(
      { length: 12 },
      (_, index) => new Date(Date.UTC(2021, index, 15)),
    );
    const weekdays = Array.from(
      { length: 7 },
      (_, index) => new Date(Date.UTC(2021, 2, 1 + index)),
    );
    names = {
      monthsLong: render({ month: 'long' }, months),
      monthsShort: render({ month: 'short' }, months),
      weekdaysLong: render({ weekday: 'long' }, weekdays),
      weekdaysShort: render({ weekday: 'short' }, weekdays),
    };
    dateNamesByLocale.set(locale, names);
  }
  return names;
};

const DATE_TOKENS = /yyyy|yy|MMMM|MMM|MM|M|EEEE|E|dd|d|HH|H|hh|h|mm|ss|a/g;

const ISO_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/;

const WRITTEN_FIELDS =
  /^([+-]?\d{4,6})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2}))?)?)?/;

// The fields as written, so a date the calendar doesn't have, such as the 31st of February, is no
// date rather than the 3rd of March.
const fieldsRoundTrip = (value: string, shifted: Date) => {
  const written = WRITTEN_FIELDS.exec(value);
  if (!written) return false;
  const field = (group: number) =>
    written[group] === undefined ? undefined : Number(written[group]);
  return (
    field(1) === shifted.getUTCFullYear() &&
    field(2) === shifted.getUTCMonth() + 1 &&
    field(3) === shifted.getUTCDate() &&
    (field(4) ?? shifted.getUTCHours()) === shifted.getUTCHours() &&
    (field(5) ?? shifted.getUTCMinutes()) === shifted.getUTCMinutes() &&
    (field(6) ?? shifted.getUTCSeconds()) === shifted.getUTCSeconds()
  );
};

// A timestamp as written, in the offset it was written in, and as an instant.
const parseTimestamp = (value: string) => {
  const instant = new Date(ISO_OFFSET.test(value) ? value : `${value}Z`);
  if (isNaN(instant.getTime())) return null;
  let offsetMinutes = 0;
  const offset = /([+-])(\d{2}):?(\d{2})$/.exec(value);
  if (offset) {
    offsetMinutes =
      (offset[1] === '-' ? -1 : 1) *
      (Number(offset[2]) * 60 + Number(offset[3]));
  }
  const shifted = new Date(instant.getTime() + offsetMinutes * 60_000);
  return fieldsRoundTrip(value, shifted) ? { instant, shifted } : null;
};

// Epoch milliseconds start beyond this; a smaller number is epoch seconds.
const EPOCH_MILLISECONDS_FROM = 100_000_000_000;

const TIME_OF_DAY = /^\d{2}:\d{2}(:\d{2})?$/;

// An epoch timestamp, in seconds or milliseconds, as the device's clock reads it.
const parseEpoch = (value: number) => {
  const instant = new Date(
    Math.abs(value) > EPOCH_MILLISECONDS_FROM ? value : value * 1000,
  );
  if (isNaN(instant.getTime())) return null;
  return {
    instant,
    shifted: new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000),
  };
};

export const formatDate = (
  value: unknown,
  pattern = 'yyyy-MM-dd',
  locale = DEFAULT_LOCALE,
) => {
  if (value === undefined || value === null || value === '') return '';
  const parsed =
    typeof value === 'number'
      ? parseEpoch(value)
      : TIME_OF_DAY.test(String(value))
        ? parseTimestamp(`1970-01-01T${String(value)}`)
        : parseTimestamp(String(value));
  if (!parsed) return '';
  const { instant, shifted } = parsed;
  const format = pattern || 'yyyy-MM-dd';
  if (format === 'ISO') return instant.toISOString();
  const names = dateNamesOf(locale);
  const weekday = (shifted.getUTCDay() + 6) % 7;
  const hours = shifted.getUTCHours();
  const hours12 = hours % 12 || 12;
  const two = (number: number) => String(number).padStart(2, '0');
  return format.replace(DATE_TOKENS, (token) => {
    switch (token) {
      case 'yyyy':
        return String(shifted.getUTCFullYear());
      case 'yy':
        return String(shifted.getUTCFullYear()).slice(-2);
      case 'MMMM':
        return names.monthsLong[shifted.getUTCMonth()]!;
      case 'MMM':
        return names.monthsShort[shifted.getUTCMonth()]!;
      case 'MM':
        return two(shifted.getUTCMonth() + 1);
      case 'M':
        return String(shifted.getUTCMonth() + 1);
      case 'EEEE':
        return names.weekdaysLong[weekday]!;
      case 'E':
        return names.weekdaysShort[weekday]!;
      case 'dd':
        return two(shifted.getUTCDate());
      case 'd':
        return String(shifted.getUTCDate());
      case 'HH':
        return two(hours);
      case 'H':
        return String(hours);
      case 'hh':
        return two(hours12);
      case 'h':
        return String(hours12);
      case 'mm':
        return two(shifted.getUTCMinutes());
      case 'ss':
        return two(shifted.getUTCSeconds());
      case 'a':
        return hours < 12 ? 'AM' : 'PM';
      default:
        return token;
    }
  });
};

const pluralRulesByLocale = new Map<string, Intl.PluralRules>();

export const pluralize = (
  value: number,
  forms: Record<string, unknown>,
  locale = DEFAULT_LOCALE,
) => {
  let category: string;
  if (value === 0 && forms.zero !== undefined) category = 'zero';
  else if (value === 1 && forms.one !== undefined) category = 'one';
  else if (value === 2 && forms.two !== undefined) category = 'two';
  else if (!Number.isFinite(value)) category = 'other';
  else {
    let rules = pluralRulesByLocale.get(locale);
    if (!rules) {
      rules = new Intl.PluralRules(locale);
      pluralRulesByLocale.set(locale, rules);
    }
    category = rules.select(value);
  }
  return String(forms[category] ?? forms.other ?? '');
};

// A 1.0 expression's part as the processor reads it, from the form the expression parser writes.
const adaptPart = (part: unknown): unknown => {
  if (typeof part !== 'object' || part === null || Array.isArray(part))
    return part;
  const written = part as Record<string, unknown>;
  if (typeof written.path === 'string' && !('@path' in written))
    return { '@path': written.path };
  if (typeof written.call === 'string' && !('@call' in written)) {
    const args: Record<string, unknown> = {};
    if (written.args && typeof written.args === 'object') {
      for (const [key, value] of Object.entries(written.args))
        args[key] = adaptPart(value);
    }
    return { '@call': written.call, args, returnType: written.returnType };
  }
  return part;
};

export const formatString = (template: string, context: DataContext) => {
  const parts = new ExpressionParser().parse(template);
  if (parts.length === 0) return '';
  const { surface } = context as unknown as {
    surface?: {
      defaultCatalog?: { protocolVersion?: string };
      protocolVersion?: string;
    };
  };
  const isV1 = isAtLeastVersion(
    surface?.protocolVersion ?? surface?.defaultCatalog?.protocolVersion,
    '1.0',
  );
  const dynamic = parts.map((part: unknown) =>
    typeof part !== 'object' || part === null || Array.isArray(part)
      ? part
      : context.resolveSignal((isV1 ? adaptPart(part) : part) as never),
  );
  return computed(() =>
    dynamic
      .map((part) => coerceToString(isSignal(part) ? getValue(part) : part))
      .join(''),
  );
};
