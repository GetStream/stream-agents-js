const two = (value: number) => String(value).padStart(2, '0');

/** How long a call lasted, as `04:32`, or `01:04:32` from one hour. */
export const callTimeOf = (durationMs: number) => {
  const seconds = Math.floor(Math.max(durationMs, 0) / 1000);
  const hours = Math.floor(seconds / 3600);
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return hours > 0 ? `${two(hours)}:${rest}` : rest;
};
