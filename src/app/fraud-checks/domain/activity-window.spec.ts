import { activityWindow, startOfCairoDay } from './activity-window';

describe('activity window', () => {
  it.each([
    ['winter, UTC+2', '2026-12-15T10:00:00Z', '2026-12-14T22:00:00.000Z'],
    ['just after midnight in Cairo', '2026-12-14T22:30:00Z', '2026-12-14T22:00:00.000Z'],
    ['just before midnight in Cairo', '2026-12-14T21:59:00Z', '2026-12-13T22:00:00.000Z'],
    ['summer time, UTC+3', '2026-07-15T10:00:00Z', '2026-07-14T21:00:00.000Z'],
    // Clocks jump from 00:00 to 01:00, so this day starts at 01:00 local time.
    ['first day of summer time', '2026-04-24T10:00:00Z', '2026-04-23T22:00:00.000Z'],
    ['first day of winter time', '2026-10-30T10:00:00Z', '2026-10-29T22:00:00.000Z'],
  ])('starts the day at Cairo midnight: %s', (_name, now, expected) => {
    expect(startOfCairoDay(new Date(now)).toISOString()).toBe(expected);
  });

  it('looks back 60 seconds for velocity and 10 minutes for a block', () => {
    const now = new Date('2026-12-15T10:00:00Z');

    const window = activityWindow(now, 60, 10);

    expect(window.windowStart.toISOString()).toBe('2026-12-15T09:59:00.000Z');
    expect(window.blockStart.toISOString()).toBe('2026-12-15T09:50:00.000Z');
  });
});
