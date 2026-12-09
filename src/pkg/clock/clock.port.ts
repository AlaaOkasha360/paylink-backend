export interface ClockPort {
  now(): Date;
}

export class SystemClock implements ClockPort {
  now(): Date {
    return new Date();
  }
}

export class FakeClock implements ClockPort {
  private current: Date;

  constructor(initial: Date = new Date('2026-12-09T10:00:00.000Z')) {
    this.current = new Date(initial.getTime());
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  advanceByMinutes(minutes: number): void {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }

  advanceBySeconds(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1_000);
  }

  set(date: Date): void {
    this.current = new Date(date.getTime());
  }
}
