/** A moment as the field reads and writes it: its day, and its time when it has one. */
export type Moment = {
  day?: { date: number; month: number; year: number };
  hours?: number;
  minutes?: number;
};

export const two = (number: number) => String(number).padStart(2, '0');

// What the agent wrote, or the person picked: `yyyy-MM-dd`, `HH:mm`, or both with a `T` (or a
// space) between, seconds and an offset left out.
export const parseMoment = (text: string): Moment => {
  const match = /^(?:(\d{4})-(\d{2})-(\d{2}))?(?:[T ]?(\d{2}):(\d{2}))?/.exec(
    text.trim(),
  );
  if (!match) return {};
  const [, year, month, date, hours, minutes] = match;
  return {
    ...(year
      ? {
          day: {
            date: Number(date),
            month: Number(month) - 1,
            year: Number(year),
          },
        }
      : {}),
    ...(hours !== undefined
      ? { hours: Number(hours), minutes: Number(minutes) }
      : {}),
  };
};

/** The moment as A2UI writes it: `yyyy-MM-dd`, `HH:mm`, or `yyyy-MM-ddTHH:mm`. */
export const formatMoment = (
  moment: Moment,
  { enableDate, enableTime }: { enableDate: boolean; enableTime: boolean },
) => {
  const day =
    moment.day &&
    `${moment.day.year}-${two(moment.day.month + 1)}-${two(moment.day.date)}`;
  const time =
    moment.hours !== undefined
      ? `${two(moment.hours)}:${two(moment.minutes ?? 0)}`
      : undefined;
  if (enableDate && enableTime)
    return day && time ? `${day}T${time}` : (day ?? '');
  if (enableTime) return time ?? '';
  return day ?? '';
};

export const sameDay = (a: Moment['day'], b: Moment['day']) =>
  !!a && !!b && a.year === b.year && a.month === b.month && a.date === b.date;

export const dayNumber = ({ date, month, year }: NonNullable<Moment['day']>) =>
  year * 10000 + month * 100 + date;

// The days of a month as the calendar lays them out, a week to a row, from the locale's Monday.
export const weeksOf = (year: number, month: number) => {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | undefined)[] = [
    ...Array.from({ length: lead }, () => undefined),
    ...Array.from({ length: days }, (_, index) => index + 1),
  ];
  while (cells.length % 7) cells.push(undefined);
  return Array.from({ length: cells.length / 7 }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7),
  );
};
