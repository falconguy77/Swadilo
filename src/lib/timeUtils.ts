import { DAYS_OF_WEEK, type DayOfWeek } from '../types';

const JS_DAY_TO_LABEL: DayOfWeek[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function getCurrentDayLabel(now = new Date()): DayOfWeek {
  return JS_DAY_TO_LABEL[now.getDay()];
}

export function timeStringToMinutes(timeStr: string): number {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number.parseInt(hStr || '0', 10);
  const m = Number.parseInt(mStr || '0', 10);
  return h * 60 + m;
}

export function isWithinSchedule(
  allowedDays: DayOfWeek[],
  startTime: string,
  endTime: string,
  now = new Date()
): boolean {
  const today = getCurrentDayLabel(now);
  if (!allowedDays.includes(today)) return false;

  const currentMins = now.getHours() * 60 + now.getMinutes();
  const startMins = timeStringToMinutes(startTime);
  const endMins = timeStringToMinutes(endTime);

  if (endMins >= startMins) {
    return currentMins >= startMins && currentMins <= endMins;
  }
  return currentMins >= startMins || currentMins <= endMins;
}

export function formatDaysSummary(days: DayOfWeek[]): string {
  if (!days || days.length === 0) return 'No days';
  if (days.length === 7) return 'Daily';

  const indices = days
    .map((d) => DAYS_OF_WEEK.indexOf(d))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);

  const isContiguous = indices.every((val, idx) => idx === 0 || val === indices[idx - 1] + 1);
  if (isContiguous && indices.length >= 3) {
    return `${DAYS_OF_WEEK[indices[0]]}–${DAYS_OF_WEEK[indices[indices.length - 1]]}`;
  }
  return indices.map((i) => DAYS_OF_WEEK[i]).join(', ');
}

export function buildQrPayload(code: string, redemptionId: string): string {
  return `TABLEPASS:CODE:${code}:ID:${redemptionId}`;
}

export function toDateSafe(value?: string | Date | null): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface CooldownInfo {
  inCooldown: boolean;
  remainingDays: number;
  remainingHours: number;
  nextEligibleDate: Date | null;
}

export function evaluateCooldown(nextEligibleAt?: string | Date | null, now = new Date()): CooldownInfo {
  const target = toDateSafe(nextEligibleAt);
  if (!target) {
    return { inCooldown: false, remainingDays: 0, remainingHours: 0, nextEligibleDate: null };
  }
  const diffMs = target.getTime() - now.getTime();
  if (diffMs <= 0) {
    return { inCooldown: false, remainingDays: 0, remainingHours: 0, nextEligibleDate: target };
  }
  const remainingDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const remainingHours = Math.ceil((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  return {
    inCooldown: true,
    remainingDays,
    remainingHours,
    nextEligibleDate: target,
  };
}

export function formatShortDate(value?: string | Date | null): string {
  const date = toDateSafe(value);
  if (!date) return '—';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(value?: string | Date | null): string {
  const date = toDateSafe(value);
  if (!date) return '—';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatCountdownMs(ms: number): string {
  if (ms <= 0) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
