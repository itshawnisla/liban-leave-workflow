// Every date in the system is a plain 'YYYY-MM-DD' string. The computations use
// UTC so the server's own time zone (UTC on Render) can never shift a date.

const DAY_MS = 24 * 60 * 60 * 1000;

function toMs(iso) {
  return Date.parse(`${iso}T00:00:00Z`);
}

function toIso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** True only for real calendar dates: '2026-02-30' is false. */
function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = toMs(value);
  return !Number.isNaN(ms) && toIso(ms) === value;
}

function addDays(iso, days) {
  return toIso(toMs(iso) + days * DAY_MS);
}

/** Days from `from` to `to`; negative when `to` is earlier. */
function daysBetween(from, to) {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

function isWeekend(iso) {
  const day = new Date(toMs(iso)).getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Counts the days that are charged to the leave balance: weekends and
 * holidays between the two dates (both included) are free.
 * @param {Set<string>} holidayDates
 */
function countWorkingDays(start, end, holidayDates = new Set()) {
  let count = 0;
  for (let date = start; date <= end; date = addDays(date, 1)) {
    if (isWeekend(date) || holidayDates.has(date)) continue;
    count += 1;
  }
  return count;
}

/** Today's date in the Philippines, whatever the server's time zone is. */
function todayInManila(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

module.exports = { isValidDate, addDays, daysBetween, isWeekend, countWorkingDays, todayInManila };
