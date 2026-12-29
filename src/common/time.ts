export interface CallingHours { timezone: string; days: number[]; start: string; end: string }

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const formatters = new Map<string, Intl.DateTimeFormat>();

export function localParts(date: Date, timezone: string): { day: number; minutes: number } {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formatters.set(timezone, f);
  }
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { day: DAYS.indexOf(p.weekday), minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export function isTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz.length > 60) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

export function isOpen(hours: CallingHours, at: Date): boolean {
  const { day, minutes } = localParts(at, hours.timezone);
  return hours.days.includes(day) && minutes >= toMinutes(hours.start) && minutes < toMinutes(hours.end);
}

/** Federal rules bar calls before 8am or after 9pm where the person called is. */
export function isLegalCallTime(at: Date, timezone: string): boolean {
  const { minutes } = localParts(at, timezone);
  return minutes >= 8 * 60 && minutes < 21 * 60;
}

const SLOT = 30 * 60_000;

/** Midnight in the business zone after seven days counting today, so the last day is never cut short. */
function bookingEnd(hours: CallingHours, now: Date): number {
  return now.getTime() + 7 * 86_400_000 - localParts(now, hours.timezone).minutes * 60_000;
}

export function isValidSlot(hours: CallingHours, timezone: string, slot: Date, now = new Date()): boolean {
  const t = slot.getTime();
  return t % SLOT === 0 && t >= now.getTime() + 10 * 60_000 && t < bookingEnd(hours, now)
    && isOpen(hours, slot) && isLegalCallTime(slot, timezone);
}

export function callbackSlots(hours: CallingHours, timezone: string, now = new Date()): string[] {
  const slots: string[] = [];
  const end = bookingEnd(hours, now);
  for (let t = Math.ceil(now.getTime() / SLOT) * SLOT; t < end; t += SLOT) {
    const slot = new Date(t);
    if (isValidSlot(hours, timezone, slot, now)) slots.push(slot.toISOString());
  }
  return slots;
}

export function hoursText(h: CallingHours): string {
  const clock = (v: string) => {
    const m = toMinutes(v);
    const hour = Math.floor(m / 60);
    return `${hour % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''}${hour % 24 < 12 ? 'am' : 'pm'}`;
  };
  const days = [...h.days].sort((a, b) => a - b);
  if (!days.length) return 'Currently closed';
  const run = days.length > 2 && days[days.length - 1] - days[0] === days.length - 1;
  const label = days.length === 7 ? 'Every day' : run ? `${DAY_NAMES[days[0]]} to ${DAY_NAMES[days[days.length - 1]]}` : days.map((d) => DAY_NAMES[d]).join(', ');
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: h.timezone, timeZoneName: 'longGeneric' })
    .formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value;
  return `${label}, ${clock(h.start)} to ${clock(h.end)} ${zone}`;
}
