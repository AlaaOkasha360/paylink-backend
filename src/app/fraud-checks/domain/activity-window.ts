const TIME_ZONE = 'Africa/Cairo';

/** UTC offset of Cairo at a given instant, in milliseconds (handles summer time). */
function cairoOffset(instant: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((part) => part.type === 'timeZoneName')?.value;
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? '');
  if (!match) return 0;
  const sign = match[1] === '-' ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3])) * 60_000;
}

/** The instant at which the current calendar day started in Egypt. */
export function startOfCairoDay(now: Date): Date {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(now);
  const utcMidnight = new Date(`${day}T00:00:00Z`).getTime();
  const guess = new Date(utcMidnight - cairoOffset(new Date(utcMidnight)));
  // The offset may differ at the guessed instant on the day the clocks change.
  return new Date(utcMidnight - cairoOffset(guess));
}

/** The periods over which the daily limit and the velocity rule look at past payments. */
export function activityWindow(now: Date, velocityWindowSeconds: number, blockMinutes: number) {
  return {
    dayStart: startOfCairoDay(now),
    windowStart: new Date(now.getTime() - velocityWindowSeconds * 1000),
    blockStart: new Date(now.getTime() - blockMinutes * 60_000),
  };
}
