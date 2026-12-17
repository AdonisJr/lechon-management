// The business runs on Manila time, whatever timezone the server or phone is in.
const timeZone = 'Asia/Manila';

/** Calendar day in Manila as YYYY-MM-DD. */
export const manilaDay = (at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);

/** "2026-12-20" -> "December 20, 2026". Calendar days have no timezone, so read them as UTC. */
export const formatDay = (day) =>
  new Intl.DateTimeFormat('en-PH', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

export const formatDateTime = (at) =>
  new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(at));

/** True only for real calendar days: rejects 2026-02-30. */
export function isDay(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text ?? '')) return false;
  const at = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text);
}

/** A Manila day and HH:MM as an exact moment. The Philippines has no daylight saving. */
export const manilaMoment = (day, hhmm) => new Date(`${day}T${hhmm}:00+08:00`);

/** HH:MM in Manila, for form fields. */
export const manilaTime = (at) =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(at));

export const formatTime = (at) =>
  new Intl.DateTimeFormat('en-PH', { timeStyle: 'short', timeZone }).format(new Date(at));

export const isTime = (text) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text ?? '');

/** The calendar day n days after (or before, if negative) a 'YYYY-MM-DD' day. */
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** "2 h 30 min" for a length of time in milliseconds. */
export function formatDuration(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}
