const DAY_MS = 86400000;

export function dateStringInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function dateTimeStringInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}`;
}

export function isDateString(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function addDays(dateStr, days) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function diffDays(fromDate, toDate) {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((to - from) / DAY_MS);
}

export function monthKeyOf(date, timeZone) {
  return dateStringInTimeZone(date, timeZone).slice(0, 7);
}

export function shiftMonthKey(key, delta) {
  const [year, month] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function recentMonthKeys(today, months) {
  const current = today.slice(0, 7);
  const keys = [];
  for (let i = months - 1; i >= 0; i -= 1) keys.push(shiftMonthKey(current, -i));
  return keys;
}

export function monthLabel(key) {
  const [, month] = key.split('-').map(Number);
  return `${month}月`;
}

export function makeClock(nowFn = () => new Date(), timeZone = 'Asia/Shanghai') {
  const now = () => {
    const value = nowFn();
    return value instanceof Date ? new Date(value.getTime()) : new Date(value);
  };
  return {
    timeZone,
    now,
    nowIso: () => now().toISOString(),
    today: () => dateStringInTimeZone(now(), timeZone),
    dateOf: (iso) => dateStringInTimeZone(new Date(iso), timeZone),
    addDays,
    diffDays,
  };
}

export function parseIsoOrNull(value) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export function daysBetweenInstants(fromIso, toIso) {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS);
}

export { DAY_MS };
