// Google Calendar links and the iCalendar (.ics) feed that Google Calendar can subscribe to.
// Neither needs a Google API key: Google reads the link or the feed itself.
const crypto = require('node:crypto');

const GOOGLE_RENDER = 'https://calendar.google.com/calendar/render';

const compact = (iso) => iso.replaceAll('-', '');

/** The day after an ISO date. All-day events in Google and iCalendar end on the next day. */
function nextDay(iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** "Add to Google Calendar" link for an all-day event from start to end (both included). */
function addEventUrl({ title, start, end = start, details = '', location = '' }) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${compact(start)}/${compact(nextDay(end))}`,
    details,
    ctz: 'Asia/Manila',
  });
  if (location) params.set('location', location);
  return `${GOOGLE_RENDER}?${params}`;
}

/** Link that opens Google Calendar and asks to subscribe to a feed (Other calendars, From URL). */
function subscribeUrl(feedUrl) {
  return `${GOOGLE_RENDER}?cid=${encodeURIComponent(feedUrl.replace(/^https?:/, 'webcal:'))}`;
}

function leaveTitle(leave) {
  return `${leave.full_name}: ${leave.leave_type}`;
}

function leaveDetails(leave) {
  const lines = [`${leave.leave_type} of ${leave.full_name}`];
  if (leave.department) lines.push(`Department: ${leave.department}`);
  if (leave.working_days) lines.push(`Working days charged: ${leave.working_days}`);
  lines.push('Approved in Liban, the leave request and approval system.');
  return lines.join('\n');
}

function leaveEventUrl(leave) {
  return addEventUrl({
    title: leaveTitle(leave), start: leave.start_date, end: leave.end_date, details: leaveDetails(leave),
  });
}

function holidayEventUrl(holiday) {
  return addEventUrl({ title: holiday.name, start: holiday.date, details: 'Philippine public holiday' });
}

// ---- iCalendar (RFC 5545) ----

const escapeText = (value) => String(value)
  .replaceAll('\\', '\\\\').replaceAll(';', '\\;').replaceAll(',', '\\,').replace(/\r?\n/g, '\\n');

/** Lines longer than 75 octets are folded: the rest goes on the next line after one space. */
function fold(line) {
  const parts = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut)) > 75) cut -= 1;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  parts.push(rest);
  return parts.join('\r\n ');
}

function stamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
}

/**
 * events: [{ uid, title, start, end, description }]; start and end are ISO dates, end included.
 */
function toIcs({ name, events, now = new Date() }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Liban//Leave Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    'X-WR-TIMEZONE:Asia/Manila',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
  ];
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${compact(event.start)}`,
      `DTEND;VALUE=DATE:${compact(nextDay(event.end ?? event.start))}`,
      `SUMMARY:${escapeText(event.title)}`,
      `DESCRIPTION:${escapeText(event.description ?? '')}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

// ---- Private feed address ----

/** A secret that is the same after every restart, so a subscribed feed keeps working. */
function feedToken(secret, user) {
  return crypto.createHmac('sha256', secret).update(`feed:${user.id}:${user.email}`).digest('hex').slice(0, 32);
}

function sameToken(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

module.exports = {
  nextDay, addEventUrl, subscribeUrl, leaveEventUrl, holidayEventUrl, leaveTitle, leaveDetails,
  toIcs, feedToken, sameToken,
};
