// Leave calendar with the views and habits of Google Calendar: Month, Week and Schedule,
// Today and arrow buttons, the same keyboard shortcuts, event details with
// "Add to Google Calendar", and a feed that Google Calendar can subscribe to.
import {
  $, api, attempt, el, emptyState, monthName, notify, openDialog, startPage,
} from './common.js';

const grid = $('#grid');
const title = $('#month-title');
const viewTitle = $('#view-title');
const scopeNote = $('#scope-note');
const agenda = $('#agenda');
const notice = $('#notice');
const dialog = $('#event-dialog');

const VIEWS = { month: 'Monthly Schedule', week: 'Weekly Schedule', schedule: 'Schedule' };
const STORAGE_KEY = 'liban.calendar.view';

const pad = (value) => String(value).padStart(2, '0');
const iso = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const parseISO = (value) => new Date(`${value}T00:00:00Z`);
const addDays = (date, days) => {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
};
const monthOf = (date) => iso(date).slice(0, 7);
const mondayOf = (date) => addDays(date, -((date.getUTCDay() + 6) % 7));
const todayUtc = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
};

let view = ['month', 'week', 'schedule'].includes(localStorage.getItem(STORAGE_KEY))
  ? localStorage.getItem(STORAGE_KEY) : 'month';
let focus = todayUtc(); // any day inside the period on screen
const months = new Map(); // 'YYYY-MM' -> answer of /api/calendar, so moving back is instant

function dateLabel(value, options = { month: 'short', day: 'numeric' }) {
  return parseISO(value).toLocaleDateString('en-PH', { timeZone: 'UTC', ...options });
}

function whenLabel(start, end) {
  const long = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
  return start === end ? dateLabel(start, long) : `${dateLabel(start, long)} – ${dateLabel(end, long)}`;
}

async function loadMonths(keys) {
  await Promise.all(keys.filter((key) => !months.has(key)).map(async (key) => {
    months.set(key, await api('GET', `/calendar?month=${encodeURIComponent(key)}`));
  }));
  const leaves = new Map();
  const holidays = new Map();
  for (const key of keys) {
    const data = months.get(key);
    data.leaves.forEach((leave) => leaves.set(leave.id, leave));
    data.holidays.forEach((holiday) => holidays.set(holiday.date, holiday));
  }
  return { leaves: [...leaves.values()], holidays: [...holidays.values()] };
}

/** First and last day on screen, and the months to ask the server for. */
function period() {
  if (view === 'week') {
    const start = mondayOf(focus);
    const end = addDays(start, 6);
    return { start, end, label: weekLabel(start, end) };
  }
  const first = new Date(Date.UTC(focus.getUTCFullYear(), focus.getUTCMonth(), 1));
  const last = new Date(Date.UTC(focus.getUTCFullYear(), focus.getUTCMonth() + 1, 0));
  if (view === 'schedule') return { start: first, end: last, label: monthName(monthOf(first)) };
  const start = mondayOf(first);
  const end = addDays(mondayOf(last), 6);
  return { start, end, label: monthName(monthOf(first)) };
}

function weekLabel(start, end) {
  if (monthOf(start) === monthOf(end)) return monthName(monthOf(start));
  const short = (date) => date.toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', year: 'numeric' });
  return `${short(start).split(' ')[0]} – ${short(end)}`;
}

function monthsBetween(start, end) {
  const keys = [];
  for (let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)); d <= end;
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    keys.push(monthOf(d));
  }
  return keys;
}

function eventsOn(key, data) {
  return [
    ...data.holidays.filter((holiday) => holiday.date === key).map(holidayEvent),
    ...data.leaves.filter((leave) => leave.start_date <= key && leave.end_date >= key).map(leaveEvent),
  ];
}

const holidayEvent = (holiday) => ({
  kind: 'holiday', title: holiday.name, start: holiday.date, end: holiday.date,
  detail: 'Philippine public holiday. Not charged to any leave balance.', url: holiday.google_calendar_url,
});

const leaveEvent = (leave) => ({
  kind: 'leave',
  title: `${leave.full_name} · ${leave.leave_type || 'On leave'}`,
  start: leave.start_date,
  end: leave.end_date,
  detail: `${leave.leave_type || 'On leave'}${leave.department ? ` · ${leave.department}` : ''}. Approved by the department head and HR.`,
  url: leave.google_calendar_url,
});

function showEvent(event) {
  $('#event-title').textContent = event.title;
  $('#event-when').textContent = whenLabel(event.start, event.end);
  $('#event-detail').textContent = event.detail;
  $('#event-color').className = `gcal-dot is-${event.kind}`;
  $('#event-google').href = event.url;
  openDialog(dialog);
}

function chip(event) {
  return el('button', {
    type: 'button',
    class: `calendar-event calendar-event-${event.kind}`,
    title: event.title,
    onclick: () => showEvent(event),
  }, event.title);
}

function dayNumber(date) {
  return el('button', {
    type: 'button',
    class: 'calendar-day-number',
    'aria-label': `Open the week of ${dateLabel(iso(date), { month: 'long', day: 'numeric' })}`,
    onclick: () => {
      focus = date;
      setView('week');
    },
  }, String(date.getUTCDate()));
}

const MAX_CHIPS = 3;

function renderMonth(data, { start, end }) {
  const today = iso(todayUtc());
  const month = monthOf(focus);
  const fragment = document.createDocumentFragment();
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((name) => {
    fragment.append(el('div', { class: 'calendar-weekday', role: 'columnheader' }, name));
  });

  for (let date = start; date <= end; date = addDays(date, 1)) {
    const key = iso(date);
    const events = eventsOn(key, data);
    const cell = el('div', {
      class: ['calendar-day-cell', monthOf(date) === month ? '' : 'is-outside', key === today ? 'is-today' : '',
        events.some((e) => e.kind === 'leave') ? 'has-leave' : '', events.some((e) => e.kind === 'holiday') ? 'has-holiday' : '',
      ].filter(Boolean).join(' '),
      role: 'cell',
    }, dayNumber(date));
    events.slice(0, MAX_CHIPS).forEach((event) => cell.append(chip(event)));
    if (events.length > MAX_CHIPS) {
      cell.append(el('button', {
        type: 'button', class: 'calendar-more',
        onclick: () => {
          focus = date;
          setView('week');
        },
      }, `${events.length - MAX_CHIPS} more`));
    }
    fragment.append(cell);
  }
  grid.className = 'calendar-grid';
  grid.replaceChildren(fragment);
}

function renderWeek(data, { start }) {
  const today = iso(todayUtc());
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(start, i);
    const key = iso(date);
    const events = eventsOn(key, data);
    fragment.append(el('div', { class: `calendar-week-day${key === today ? ' is-today' : ''}`, role: 'cell' },
      el('div', { class: 'calendar-week-head' },
        el('span', {}, dateLabel(key, { weekday: 'short' }).toUpperCase()),
        el('strong', {}, String(date.getUTCDate()))),
      el('div', { class: 'calendar-week-events' },
        events.length ? events.map(chip) : el('span', { class: 'calendar-week-free' }, 'No leaves'))));
  }
  grid.className = 'calendar-grid calendar-week-grid';
  grid.replaceChildren(fragment);
}

function renderSchedule(data, { start, end }) {
  const rows = [];
  const today = iso(todayUtc());
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const key = iso(date);
    const events = eventsOn(key, data);
    if (!events.length) continue;
    rows.push(el('div', { class: `calendar-schedule-row${key === today ? ' is-today' : ''}` },
      el('div', { class: 'calendar-schedule-date' },
        el('strong', {}, String(date.getUTCDate())),
        el('span', {}, dateLabel(key, { month: 'short', weekday: 'short' }).toUpperCase())),
      el('div', { class: 'calendar-schedule-events' }, events.map(chip))));
  }
  grid.className = 'calendar-schedule';
  grid.replaceChildren(...(rows.length ? rows : [emptyState('Nothing scheduled this month.')]));
}

function renderAgenda(data) {
  const entries = [
    ...data.holidays.map(holidayEvent),
    ...data.leaves.map(leaveEvent),
  ].sort((a, b) => a.start.localeCompare(b.start));

  if (!entries.length) {
    agenda.replaceChildren(emptyState('No approved leaves or holidays in this period.'));
    return;
  }
  agenda.replaceChildren(el('div', { class: 'calendar-agenda-list' },
    entries.map((entry) => el('article', { class: `calendar-agenda-item is-${entry.kind}` },
      el('div', { class: 'calendar-agenda-date' },
        el('strong', {}, dateLabel(entry.start, { day: '2-digit' })),
        el('span', {}, dateLabel(entry.start, { month: 'short' }))),
      el('div', { class: 'calendar-agenda-details' },
        el('strong', {}, entry.title),
        el('span', {}, entry.start === entry.end ? dateLabel(entry.start) : `${dateLabel(entry.start)} – ${dateLabel(entry.end)}`)),
      el('a', {
        class: 'gcal-mini', href: entry.url, target: '_blank', rel: 'noopener',
        'aria-label': `Add ${entry.title} to Google Calendar`, title: 'Add to Google Calendar',
      }, '+ Google')))));
}

async function render() {
  const range = period();
  title.textContent = range.label;
  viewTitle.textContent = VIEWS[view];
  $('#agenda-title').textContent = view === 'week' ? 'Away This Week' : 'Away This Month';
  scopeNote.textContent = 'Approved employee leaves and official holidays';
  document.querySelectorAll('[data-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  });
  grid.setAttribute('aria-busy', 'true');
  try {
    const data = await loadMonths(monthsBetween(range.start, range.end));
    if (view === 'week') renderWeek(data, range);
    else if (view === 'schedule') renderSchedule(data, range);
    else renderMonth(data, range);
    const inRange = {
      holidays: data.holidays.filter((h) => h.date >= iso(range.start) && h.date <= iso(range.end)),
      leaves: data.leaves.filter((l) => l.start_date <= iso(range.end) && l.end_date >= iso(range.start)),
    };
    renderAgenda(view === 'month' ? { holidays: inRange.holidays.filter((h) => h.date.startsWith(monthOf(focus))), leaves: inRange.leaves } : inRange);
    notice.hidden = true;
  } catch (error) {
    notify(error.message, 'bad');
    grid.replaceChildren(emptyState('Calendar could not be loaded. Please refresh.'));
    agenda.replaceChildren();
  } finally {
    grid.removeAttribute('aria-busy');
  }
}

function setView(next) {
  view = next;
  localStorage.setItem(STORAGE_KEY, view);
  attempt(render);
}

function move(step) {
  focus = view === 'week'
    ? addDays(focus, 7 * step)
    : new Date(Date.UTC(focus.getUTCFullYear(), focus.getUTCMonth() + step, 1));
  attempt(render);
}

function goToday() {
  focus = todayUtc();
  attempt(render);
}

$('#previous').addEventListener('click', () => move(-1));
$('#next').addEventListener('click', () => move(1));
$('#today').addEventListener('click', goToday);
document.querySelectorAll('[data-view]').forEach((button) => {
  button.addEventListener('click', () => setView(button.dataset.view));
});

// The same single-key shortcuts as Google Calendar.
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || dialog.open) return;
  if (event.target.closest('input, textarea, select, [contenteditable]')) return;
  const actions = {
    t: goToday, j: () => move(1), n: () => move(1), k: () => move(-1), p: () => move(-1),
    m: () => setView('month'), w: () => setView('week'), a: () => setView('schedule'),
  };
  const action = actions[event.key.toLowerCase()];
  if (action) {
    event.preventDefault();
    action();
  }
});

async function setUpGoogle() {
  $('#gcal-logo-day').textContent = String(todayUtc().getUTCDate());
  const { feed_url: feedUrl, google_url: googleUrl } = await api('GET', '/calendar/subscription');
  $('#gcal-subscribe').href = googleUrl;
  $('#gcal-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(feedUrl);
      notify('Calendar link copied. In Google Calendar, open Other calendars, choose From URL and paste it.');
    } catch {
      prompt('Copy this link, then add it in Google Calendar under Other calendars, From URL:', feedUrl);
    }
  });
}

await startPage();
await Promise.all([render(), attempt(setUpGoogle)]);
