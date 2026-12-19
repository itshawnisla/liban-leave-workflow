// Leave calendar laid out and used like Google Calendar: top bar with Today and arrows,
// Month, Week and Schedule views, a side panel with Create, a mini calendar and the
// calendar list, the same keyboard shortcuts, event cards with "Add to Google Calendar",
// and a feed that Google Calendar can subscribe to.
import {
  $, api, attempt, el, emptyState, monthName, notify, openDialog, startPage,
} from './common.js';

const grid = $('#grid');
const title = $('#month-title');
const viewTitle = $('#view-title');
const notice = $('#notice');
const dialog = $('#event-dialog');
const mini = $('#mini');

const VIEWS = { month: 'Monthly Schedule', week: 'Weekly Schedule', schedule: 'Schedule' };
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']; // Google starts on Sunday here
const STORAGE = { view: 'liban.calendar.view', leaves: 'liban.calendar.leaves', holidays: 'liban.calendar.holidays' };

const pad = (value) => String(value).padStart(2, '0');
const iso = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const parseISO = (value) => new Date(`${value}T00:00:00Z`);
const addDays = (date, days) => {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
};
const monthOf = (date) => iso(date).slice(0, 7);
const firstOfMonth = (date, shift = 0) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + shift, 1));
const sundayOf = (date) => addDays(date, -date.getUTCDay());
const todayUtc = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
};

const stored = localStorage.getItem(STORAGE.view);
let view = ['month', 'week', 'schedule'].includes(stored) ? stored : 'month';
let focus = todayUtc(); // a day inside the period on screen
let miniMonth = firstOfMonth(focus);
const show = {
  leave: localStorage.getItem(STORAGE.leaves) !== 'off',
  holiday: localStorage.getItem(STORAGE.holidays) !== 'off',
};
const months = new Map(); // 'YYYY-MM' -> answer of /api/calendar, so moving back is instant

function dateLabel(value, options = { month: 'short', day: 'numeric' }) {
  return parseISO(value).toLocaleDateString('en-PH', { timeZone: 'UTC', ...options });
}

function whenLabel(start, end) {
  const long = { weekday: 'long', month: 'long', day: 'numeric' };
  return start === end
    ? `${dateLabel(start, long)} · All day`
    : `${dateLabel(start, long)} – ${dateLabel(end, { ...long, year: 'numeric' })}`;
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

function monthsBetween(start, end) {
  const keys = [];
  for (let d = firstOfMonth(start); d <= end; d = firstOfMonth(d, 1)) keys.push(monthOf(d));
  return keys;
}

/** First and last day on screen, and the title of the top bar. */
function period() {
  if (view === 'week') {
    const start = sundayOf(focus);
    const end = addDays(start, 6);
    return { start, end, label: weekLabel(start, end) };
  }
  const first = firstOfMonth(focus);
  const last = addDays(firstOfMonth(focus, 1), -1);
  if (view === 'schedule') return { start: first, end: last, label: monthName(monthOf(first)) };
  return { start: sundayOf(first), end: addDays(sundayOf(last), 6), label: monthName(monthOf(first)) };
}

function weekLabel(start, end) {
  if (monthOf(start) === monthOf(end)) return monthName(monthOf(start));
  const short = (date) => date.toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', year: 'numeric' });
  const [startMonth, startYear] = short(start).split(' ');
  const [endMonth, endYear] = short(end).split(' ');
  return startYear === endYear ? `${startMonth} – ${endMonth} ${endYear}` : `${short(start)} – ${short(end)}`;
}

const holidayEvent = (holiday) => ({
  kind: 'holiday', title: holiday.name, start: holiday.date, end: holiday.date,
  detail: 'Holidays in the Philippines. Not charged to any leave balance.', url: holiday.google_calendar_url,
});

const leaveEvent = (leave) => ({
  kind: 'leave',
  title: `${leave.full_name} · ${leave.leave_type || 'On leave'}`,
  start: leave.start_date,
  end: leave.end_date,
  detail: `${leave.leave_type || 'On leave'}${leave.department ? ` · ${leave.department}` : ''}. Approved by the department head and HR.`,
  url: leave.google_calendar_url,
});

function eventsOn(key, data) {
  return [
    ...(show.holiday ? data.holidays.filter((h) => h.date === key).map(holidayEvent) : []),
    ...(show.leave ? data.leaves.filter((l) => l.start_date <= key && l.end_date >= key).map(leaveEvent) : []),
  ];
}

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
    class: `gc-chip is-${event.kind}`,
    title: `${event.title} (${whenLabel(event.start, event.end)})`,
    onclick: () => showEvent(event),
  }, event.title);
}

function openDay(date) {
  focus = date;
  miniMonth = firstOfMonth(date);
  setView('week');
}

const MAX_CHIPS = 3;

function renderMonth(data, { start, end }) {
  const today = iso(todayUtc());
  const month = monthOf(focus);
  const weeks = Math.round((end - start) / 86_400_000 + 1) / 7;
  const fragment = document.createDocumentFragment();
  WEEKDAYS.forEach((name) => fragment.append(el('div', { class: 'gc-weekday', role: 'columnheader' }, name)));

  for (let date = start; date <= end; date = addDays(date, 1)) {
    const key = iso(date);
    const events = eventsOn(key, data);
    const label = date.getUTCDate() === 1 ? dateLabel(key, { month: 'short', day: 'numeric' }) : String(date.getUTCDate());
    const cell = el('div', {
      class: ['gc-cell', monthOf(date) === month ? '' : 'is-outside', key === today ? 'is-today' : ''].filter(Boolean).join(' '),
      role: 'gridcell',
    }, el('button', {
      type: 'button', class: 'gc-date', onclick: () => openDay(date),
      'aria-label': `Open the week of ${dateLabel(key, { month: 'long', day: 'numeric' })}`,
    }, label));
    events.slice(0, MAX_CHIPS).forEach((event) => cell.append(chip(event)));
    if (events.length > MAX_CHIPS) {
      cell.append(el('button', { type: 'button', class: 'gc-more', onclick: () => openDay(date) }, `${events.length - MAX_CHIPS} more`));
    }
    fragment.append(cell);
  }
  grid.className = 'gc-month';
  grid.style.setProperty('--weeks', weeks);
  grid.setAttribute('role', 'grid');
  grid.replaceChildren(fragment);
}

function hourLabel(hour) {
  const shown = hour > 12 ? hour - 12 : hour;
  return `${shown} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function renderWeek(data, { start }) {
  const today = iso(todayUtc());
  const columns = [];
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(start, i);
    const key = iso(date);
    columns.push(el('div', { class: `gc-week-col${key === today ? ' is-today' : ''}`, role: 'gridcell' },
      el('div', { class: 'gc-week-head' },
        el('span', {}, WEEKDAYS[date.getUTCDay()]),
        el('strong', {}, String(date.getUTCDate()))),
      el('div', { class: 'gc-week-allday' }, eventsOn(key, data).map(chip)),
      el('div', { class: 'gc-week-body', 'aria-hidden': 'true' })));
  }
  const gutter = el('div', { class: 'gc-week-gutter', 'aria-hidden': 'true' },
    el('div', { class: 'gc-week-zone' }, 'GMT+08'),
    el('div', { class: 'gc-week-allday-label' }, 'All day'),
    Array.from({ length: 10 }, (_, i) => el('div', { class: 'gc-hour' }, hourLabel(i + 8))));
  grid.className = 'gc-week';
  grid.removeAttribute('role');
  grid.replaceChildren(gutter, el('div', { class: 'gc-week-cols', role: 'grid' }, columns));
}

function renderSchedule(data, { start, end }) {
  const rows = [];
  const today = iso(todayUtc());
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const key = iso(date);
    const events = eventsOn(key, data);
    if (!events.length) continue;
    rows.push(el('div', { class: `gc-agenda-row${key === today ? ' is-today' : ''}` },
      el('button', { type: 'button', class: 'gc-agenda-date', onclick: () => openDay(date) },
        el('strong', {}, String(date.getUTCDate())),
        el('span', {}, dateLabel(key, { month: 'short', weekday: 'short' }).toUpperCase())),
      el('div', { class: 'gc-agenda-events' }, events.map((event) => el('button', {
        type: 'button', class: 'gc-agenda-event', onclick: () => showEvent(event),
      },
      el('i', { class: `gcal-dot is-${event.kind}`, 'aria-hidden': 'true' }),
      el('span', { class: 'gc-agenda-time' }, 'All day'),
      el('span', { class: 'gc-agenda-title' }, event.title))))));
  }
  grid.className = 'gc-agenda';
  grid.removeAttribute('role');
  grid.replaceChildren(...(rows.length ? rows : [emptyState('Nothing planned for this month.')]));
}

function renderMini() {
  const today = iso(todayUtc());
  const range = period();
  $('#mini-title').textContent = monthName(monthOf(miniMonth));
  const start = sundayOf(miniMonth);
  const cells = WEEKDAYS.map((name) => el('span', { class: 'gc-mini-day', 'aria-hidden': 'true' }, name[0]));
  for (let i = 0; i < 42; i += 1) {
    const date = addDays(start, i);
    const key = iso(date);
    const inWeek = view === 'week' && date >= range.start && date <= range.end;
    cells.push(el('button', {
      type: 'button',
      class: ['gc-mini-date', monthOf(date) === monthOf(miniMonth) ? '' : 'is-outside', key === today ? 'is-today' : '',
        inWeek || (view !== 'week' && key === iso(focus)) ? 'is-selected' : ''].filter(Boolean).join(' '),
      'aria-label': dateLabel(key, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
      onclick: () => {
        focus = date;
        miniMonth = firstOfMonth(date);
        attempt(render);
      },
    }, String(date.getUTCDate())));
  }
  mini.replaceChildren(...cells);
}

async function render() {
  const range = period();
  title.textContent = range.label;
  viewTitle.textContent = VIEWS[view];
  document.querySelectorAll('[data-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  });
  renderMini();
  grid.setAttribute('aria-busy', 'true');
  try {
    const data = await loadMonths(monthsBetween(range.start, range.end));
    if (view === 'week') renderWeek(data, range);
    else if (view === 'schedule') renderSchedule(data, range);
    else renderMonth(data, range);
    notice.hidden = true;
  } catch (error) {
    notify(error.message, 'bad');
    grid.replaceChildren(emptyState('Calendar could not be loaded. Please refresh.'));
  } finally {
    grid.removeAttribute('aria-busy');
  }
}

function setView(next) {
  view = next;
  localStorage.setItem(STORAGE.view, view);
  attempt(render);
}

function move(step) {
  focus = view === 'week' ? addDays(focus, 7 * step) : firstOfMonth(focus, step);
  miniMonth = firstOfMonth(focus);
  attempt(render);
}

function goToday() {
  focus = todayUtc();
  miniMonth = firstOfMonth(focus);
  attempt(render);
}

$('#previous').addEventListener('click', () => move(-1));
$('#next').addEventListener('click', () => move(1));
$('#today').addEventListener('click', goToday);
$('#mini-previous').addEventListener('click', () => {
  miniMonth = firstOfMonth(miniMonth, -1);
  renderMini();
});
$('#mini-next').addEventListener('click', () => {
  miniMonth = firstOfMonth(miniMonth, 1);
  renderMini();
});
document.querySelectorAll('[data-view]').forEach((button) => {
  button.addEventListener('click', () => setView(button.dataset.view));
});
for (const [id, kind, key] of [['#show-leaves', 'leave', STORAGE.leaves], ['#show-holidays', 'holiday', STORAGE.holidays]]) {
  const box = $(id);
  box.checked = show[kind];
  box.addEventListener('change', () => {
    show[kind] = box.checked;
    localStorage.setItem(key, box.checked ? 'on' : 'off');
    attempt(render);
  });
}
$('#toggle-sidebar').addEventListener('click', (event) => {
  const hidden = $('.gc-app').classList.toggle('is-collapsed');
  event.currentTarget.setAttribute('aria-expanded', String(!hidden));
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
