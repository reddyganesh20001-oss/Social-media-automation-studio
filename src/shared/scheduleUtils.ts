export interface ScheduleValidationSuccess {
  ok: true;
  iso: string;
  date: Date;
}

export interface ScheduleValidationError {
  ok: false;
  error: string;
}

export type ScheduleValidationResult = ScheduleValidationSuccess | ScheduleValidationError;

/**
 * Returns a clean upcoming default schedule time in the user's local timezone:
 * today at 10:00 AM if before 09:00 local time, otherwise tomorrow at 10:00 AM.
 */
export function getDefaultScheduleDate(now = new Date()): Date {
  const target = new Date(now.getTime());
  target.setSeconds(0, 0);
  if (now.getHours() < 9) {
    target.setHours(10, 0, 0, 0);
  } else {
    target.setDate(target.getDate() + 1);
    target.setHours(10, 0, 0, 0);
  }
  return target;
}

export function splitDateAndTimeInputs(date: Date): { dateValue: string; timeValue: string } {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return {
    dateValue: `${year}-${month}-${day}`,
    timeValue: `${hours}:${minutes}`,
  };
}

export function combineDateAndTimeLocal(dateValue: string, timeValue: string): Date | null {
  const dateTrimmed = (dateValue || '').trim();
  const timeTrimmed = (timeValue || '').trim();
  const dateMatch = dateTrimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = timeTrimmed.match(/^(\d{2}):(\d{2})$/);
  if (!dateMatch || !timeMatch) return null;

  const year = Number.parseInt(dateMatch[1], 10);
  const month = Number.parseInt(dateMatch[2], 10);
  const day = Number.parseInt(dateMatch[3], 10);
  const hour = Number.parseInt(timeMatch[1], 10);
  const minute = Number.parseInt(timeMatch[2], 10);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  const parsed = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }

  return parsed;
}

export function getLocalTimezoneLabel(date = new Date(), timeZone?: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZoneName: 'short',
      ...(timeZone ? { timeZone } : {}),
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (tzPart && tzPart.trim()) return tzPart.trim();
  } catch {
    // Fall back to offset formatting below
  }

  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const hh = String(Math.floor(absMin / 60));
  const mm = String(absMin % 60).padStart(2, '0');
  return absMin % 60 === 0 ? `UTC${sign}${hh}` : `UTC${sign}${hh}:${mm}`;
}

export function formatDisplayDateTimeWithTz(iso: string, timeZone?: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;

  const dateStr = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  }).format(parsed);

  const timeStr = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    ...(timeZone ? { timeZone } : {}),
  }).format(parsed);

  const tzLabel = getLocalTimezoneLabel(parsed, timeZone);
  return `${dateStr} at ${timeStr} ${tzLabel}`;
}

export function formatScheduledTimestamp(iso: string, timeZone?: string): string {
  return `Scheduled for ${formatDisplayDateTimeWithTz(iso, timeZone)}`;
}

export function formatPublishedTimestamp(iso: string, timeZone?: string): string {
  return `Published ${formatDisplayDateTimeWithTz(iso, timeZone)}`;
}

export function validateScheduledAtInput(
  rawIso: string | undefined | null,
  nowMs = Date.now()
): ScheduleValidationResult {
  const trimmed = (rawIso || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Please choose a date and time before scheduling.' };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: 'Invalid schedule date or time. Pick a valid date and time.' };
  }

  if (parsed.getTime() <= nowMs) {
    return { ok: false, error: 'Scheduled date and time must be in the future.' };
  }

  return {
    ok: true,
    iso: parsed.toISOString(),
    date: parsed,
  };
}

export function validateScheduledDateTimeParts(
  dateValue: string | undefined | null,
  timeValue: string | undefined | null,
  nowMs = Date.now()
): ScheduleValidationResult {
  if (!(dateValue || '').trim() || !(timeValue || '').trim()) {
    return { ok: false, error: 'Please select both a date and a time before scheduling.' };
  }

  const combined = combineDateAndTimeLocal(dateValue || '', timeValue || '');
  if (!combined) {
    return { ok: false, error: 'Invalid date or time selected.' };
  }

  if (combined.getTime() <= nowMs) {
    return { ok: false, error: 'Scheduled date and time must be in the future.' };
  }

  return {
    ok: true,
    iso: combined.toISOString(),
    date: combined,
  };
}
