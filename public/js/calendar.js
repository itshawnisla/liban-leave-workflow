// The leave calendar, laid out and used like Google Calendar: Day, Week, Month and Schedule
// views with an hour grid, a side panel with Create, a mini calendar and the calendar list,
// a quick "Add title" card to file a leave by clicking a day, and event cards where the
// department head and HR approve or reject. Each approval sends the employee a Gmail notice.
import {
  $, ApiError, STATUS_NAMES, api, attempt, el, emailNoticeText, emptyState, fillSelect, monthName, notify, startPage,
} from './common.js';

const grid = $('#grid');
const title = $('#month-title');
const viewTitle = $('#view-title');
const notice = $('#notice');
const mini = $('#mini');
const quick = $('#quick');
const details = $('#details');

const VIEWS = { day: 'Day', week: 'Week', month: 'Month', schedule: 'Schedule' };
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const HOUR = 48; // pixels per hour in the Day and Week views, as in Google Calendar
const STORAGE = { view: 'liban.calendar.view2', layers: 'liban.calendar.layers' };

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
const daysFrom = (a, b) => Math.round((b - a) / 86_400_000);
const todayUtc = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
};

const storedView = localStorage.getItem(STORAGE.view);
let view = VIEWS[storedView] ? storedView : 'week';
let focus = todayUtc(); // a day inside the period on screen
let miniMonth = firstOfMonth(focus);
let query = '';
let user = null;
let scrolledOnce = false;
const layers = { mine: true, waiting: true, others: true, holiday: true, ...JSON.parse(localStorage.getItem(STORAGE.layers) || '{}') };
const months = new Map(); // 'YYYY-MM' -> answer of /api/calendar, so moving back is instant
const hiddenPeople = new Set(); // user ids unticked in the "People" list

// Every person keeps the same colour on every page and every visit, so a leave can be
// told apart at a glance. Google Calendar's event colours, without the holiday green.
const PERSON_COLORS = [
  '#039be5', '#d50000', '#8e24aa', '#f4511e', '#3f51b5', '#e67c73', '#009688', '#ad1457',
  '#7986cb', '#ef6c00', '#616161', '#0097a7', '#5e35b1', '#c2185b', '#795548', '#1e88e5',
];
const personColor = (userId) => PERSON_COLORS[(Number(userId) * 7) % PERSON_COLORS.length];

function dateLabel(value, options = { month: 'short', day: 'numeric' }) {
  return parseISO(value).toLocaleDateString('en-PH', { timeZone: 'UTC', ...options });
}

function whenLabel(start, end) {
  const long = { weekday: 'long', day: 'numeric', month: 'long' };
  return start === end
    ? dateLabel(start, long)
    : `${dateLabel(start, { day: 'numeric', month: 'long' })} – ${dateLabel(end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0].toUpperCase()).join('');
}

// --------------------------------------------------
// DATA
// --------------------------------------------------

async function loadMonths(keys) {
  await Promise.all(keys.filter((key) => !months.has(key)).map(async (key) => {
    months.set(key, await api('GET', `/calendar?month=${encodeURIComponent(key)}`));
  }));
  const byId = new Map();
  const holidays = new Map();
  for (const key of keys) {
    const data = months.get(key);
    data.leaves.forEach((leave) => byId.set(`leave-${leave.id}`, leave));
    data.pending.forEach((request) => byId.set(`leave-${request.id}`, request));
    data.holidays.forEach((holiday) => holidays.set(holiday.date, holiday));
  }
  return [...[...holidays.values()].map(holidayEvent), ...[...byId.values()].map(leaveEvent)];
}

function monthsBetween(start, end) {
  const keys = [];
  for (let d = firstOfMonth(start); d <= end; d = firstOfMonth(d, 1)) keys.push(monthOf(d));
  return keys;
}

const holidayEvent = (holiday) => ({
  key: `holiday-${holiday.date}`,
  layer: 'holiday',
  title: holiday.name,
  start: holiday.date,
  end: holiday.date,
  holiday,
});

function leaveEvent(leave) {
  const pending = leave.status !== 'approved';
  const layer = leave.mine ? 'mine' : leave.can_decide ? 'waiting' : 'others';
  const type = leave.leave_type || 'On leave';
  let text = leave.mine ? type : `${leave.full_name} · ${type}`;
  if (pending) text += leave.can_decide ? ' (needs your approval)' : ` (${STATUS_NAMES[leave.status]})`;
  return {
    key: `leave-${leave.id}`, layer, pending, title: text, start: leave.start_date, end: leave.end_date, leave,
    color: personColor(leave.user_id),
  };
}

/** The colour of an event, as a style for its bar or swatch. Holidays keep their green. */
const tone = (event) => (event.color ? { '--tone': event.color } : {});

function visible(events) {
  const needle = query.trim().toLowerCase();
  return events.filter((event) => layers[event.layer]
    && !(event.leave && hiddenPeople.has(event.leave.user_id))
    && (!needle || event.title.toLowerCase().includes(needle) || (event.leave?.department ?? '').toLowerCase().includes(needle)));
}

// --------------------------------------------------
// PERIOD AND TITLE
// --------------------------------------------------

function period() {
  if (view === 'day') return { start: focus, end: focus, label: dateLabel(iso(focus), { day: 'numeric', month: 'long', year: 'numeric' }) };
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

// --------------------------------------------------
// EVENT BARS (all-day row of Day/Week, and Month rows)
// --------------------------------------------------

function bar(event, { from, to, rangeStart }) {
  const start = parseISO(event.start) < from ? from : parseISO(event.start);
  const end = parseISO(event.end) > to ? to : parseISO(event.end);
  const column = daysFrom(rangeStart, start) + 1;
  const span = daysFrom(start, end) + 1;
  return el('button', {
    type: 'button',
    class: ['gc-bar', `is-${event.layer}`, event.pending ? 'is-pending' : '',
      parseISO(event.start) < from ? 'cut-left' : '', parseISO(event.end) > to ? 'cut-right' : ''].filter(Boolean).join(' '),
    style: { gridColumn: `${column} / span ${span}`, ...tone(event) },
    title: `${event.title}, ${whenLabel(event.start, event.end)}`,
    onclick: (click) => {
      click.stopPropagation();
      showDetails(event, click.currentTarget);
    },
  }, event.title);
}

function barsFor(events, from, to, rangeStart = from) {
  const inRange = events
    .filter((event) => event.start <= iso(to) && event.end >= iso(from))
    // Longer events first, as Google does, so short ones fill the gaps.
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : daysFrom(parseISO(b.start), parseISO(b.end)) - daysFrom(parseISO(a.start), parseISO(a.end))));
  return inRange.map((event) => bar(event, { from, to, rangeStart }));
}

// --------------------------------------------------
// DAY AND WEEK VIEWS: header, all-day row and a 24-hour grid
// --------------------------------------------------

function hourLabel(hour) {
  if (hour === 0) return '';
  const shown = hour > 12 ? hour - 12 : hour;
  return `${shown} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function renderTimeGrid(events, { start, end }) {
  const today = iso(todayUtc());
  const days = daysFrom(start, end) + 1;
  const dates = Array.from({ length: days }, (_, i) => addDays(start, i));

  const head = el('div', { class: 'gc-tg-head' },
    el('div', { class: 'gc-tg-gutter gc-tg-zone' }, 'GMT+08'),
    el('div', { class: 'gc-tg-days' }, dates.map((date) => {
      const key = iso(date);
      return el('div', { class: `gc-tg-day${key === today ? ' is-today' : ''}` },
        el('span', {}, WEEKDAYS[date.getUTCDay()]),
        el('button', {
          type: 'button', class: 'gc-tg-date', onclick: () => openDay(date),
          'aria-label': dateLabel(key, { weekday: 'long', month: 'long', day: 'numeric' }),
        }, String(date.getUTCDate())));
    })));

  const alldayBack = el('div', { class: 'gc-tg-allday-back' }, dates.map((date) => el('button', {
    type: 'button', class: 'gc-slot', tabindex: '-1', 'aria-label': `New leave request on ${dateLabel(iso(date), { month: 'long', day: 'numeric' })}`,
    onclick: (click) => openQuick(iso(date), click.currentTarget),
  })));
  const allday = el('div', { class: 'gc-tg-allday' },
    el('div', { class: 'gc-tg-gutter' }),
    el('div', { class: 'gc-tg-allday-cols' }, alldayBack, el('div', { class: 'gc-tg-bars' }, barsFor(events, start, end))));

  const hours = el('div', { class: 'gc-tg-gutter gc-tg-hours', 'aria-hidden': 'true' },
    Array.from({ length: 24 }, (_, hour) => el('div', { class: 'gc-tg-hour' }, el('span', {}, hourLabel(hour)))));
  const columns = el('div', { class: 'gc-tg-cols' }, dates.map((date) => {
    const key = iso(date);
    const column = el('div', { class: `gc-tg-col${key === today ? ' is-today' : ''}` },
      Array.from({ length: 24 }, (_, hour) => el('button', {
        type: 'button', class: 'gc-slot gc-tg-slot', tabindex: '-1',
        'aria-label': `New leave request on ${dateLabel(key, { month: 'long', day: 'numeric' })}`,
        onclick: (click) => {
          const block = el('div', { class: 'gc-draft', style: { top: `${hour * HOUR}px` } },
            el('strong', {}, '(No title)'), el('span', {}, 'All day leave'));
          column.append(block);
          openQuick(key, block);
          click.stopPropagation();
        },
      })));
    if (key === today) {
      const now = new Date();
      column.append(el('div', { class: 'gc-now', style: { top: `${(now.getHours() * 60 + now.getMinutes()) * (HOUR / 60)}px` } }));
    }
    return column;
  }));
  const scroller = el('div', { class: 'gc-tg-scroll' }, el('div', { class: 'gc-tg-body' }, hours, columns));

  grid.className = `gc-view gc-tg${days === 1 ? ' is-day' : ''}`;
  grid.style.setProperty('--days', days);
  grid.replaceChildren(head, allday, scroller);
  // Start the day at 7 AM, as Google Calendar does, and keep the place after that.
  scroller.scrollTop = scrolledOnce ? Number(grid.dataset.scroll || 7 * HOUR) : 7 * HOUR;
  scrolledOnce = true;
  scroller.addEventListener('scroll', () => { grid.dataset.scroll = scroller.scrollTop; });
}

// --------------------------------------------------
// MONTH VIEW
// --------------------------------------------------

function renderMonth(events, { start, end }) {
  const today = iso(todayUtc());
  const month = monthOf(focus);
  const header = el('div', { class: 'gc-m-head' }, WEEKDAYS.map((name) => el('div', { role: 'columnheader' }, name)));
  const rows = [];
  for (let weekStart = start; weekStart <= end; weekStart = addDays(weekStart, 7)) {
    const weekEnd = addDays(weekStart, 6);
    const back = el('div', { class: 'gc-m-back' }, Array.from({ length: 7 }, (_, i) => {
      const date = addDays(weekStart, i);
      const key = iso(date);
      const label = date.getUTCDate() === 1 ? dateLabel(key, { month: 'short', day: 'numeric' }) : String(date.getUTCDate());
      return el('div', {
        class: ['gc-m-cell', monthOf(date) === month ? '' : 'is-outside', key === today ? 'is-today' : ''].filter(Boolean).join(' '),
        onclick: (click) => openQuick(key, click.currentTarget),
      }, el('button', {
        type: 'button', class: 'gc-m-date',
        onclick: (click) => {
          click.stopPropagation();
          openDay(date);
        },
        'aria-label': `Open ${dateLabel(key, { weekday: 'long', month: 'long', day: 'numeric' })}`,
      }, label));
    }));
    rows.push(el('div', { class: 'gc-m-row', role: 'row' }, back, el('div', { class: 'gc-m-bars' }, barsFor(events, weekStart, weekEnd))));
  }
  grid.className = 'gc-view gc-m';
  grid.replaceChildren(header, el('div', { class: 'gc-m-rows' }, rows));
}

// --------------------------------------------------
// SCHEDULE VIEW
// --------------------------------------------------

function renderSchedule(events, { start, end }) {
  const rows = [];
  const today = iso(todayUtc());
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const key = iso(date);
    const onDay = events.filter((event) => event.start <= key && event.end >= key);
    if (!onDay.length) continue;
    rows.push(el('div', { class: `gc-agenda-row${key === today ? ' is-today' : ''}` },
      el('button', { type: 'button', class: 'gc-agenda-date', onclick: () => openDay(date) },
        el('strong', {}, String(date.getUTCDate())),
        el('span', {}, dateLabel(key, { month: 'short', weekday: 'short' }).toUpperCase())),
      el('div', { class: 'gc-agenda-events' }, onDay.map((event) => el('button', {
        type: 'button', class: 'gc-agenda-event', onclick: (click) => showDetails(event, click.currentTarget),
      },
      el('i', { class: `gc-swatch is-${event.layer}${event.pending ? ' is-pending' : ''}`, style: tone(event), 'aria-hidden': 'true' }),
      el('span', { class: 'gc-agenda-time' }, 'All day'),
      el('span', { class: 'gc-agenda-title' }, event.title))))));
  }
  grid.className = 'gc-view gc-agenda';
  grid.replaceChildren(...(rows.length ? rows : [emptyState('Nothing planned for this month.')]));
}

// --------------------------------------------------
// MINI CALENDAR
// --------------------------------------------------

function renderMini() {
  const today = iso(todayUtc());
  const range = period();
  $('#mini-title').textContent = monthName(monthOf(miniMonth));
  const start = sundayOf(miniMonth);
  const cells = WEEKDAYS.map((name) => el('span', { class: 'gc-mini-day', 'aria-hidden': 'true' }, name[0]));
  for (let i = 0; i < 42; i += 1) {
    const date = addDays(start, i);
    const key = iso(date);
    const selected = (view === 'week' || view === 'day') && date >= range.start && date <= range.end;
    cells.push(el('button', {
      type: 'button',
      class: ['gc-mini-date', monthOf(date) === monthOf(miniMonth) ? '' : 'is-outside', key === today ? 'is-today' : '',
        selected ? 'is-selected' : ''].filter(Boolean).join(' '),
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

// --------------------------------------------------
// RENDER
// --------------------------------------------------

/** The "People" list: everyone with a leave in the period on screen, in their colour. */
function renderPeople(events, { start, end }) {
  const from = iso(start);
  const to = iso(end);
  const people = new Map();
  for (const event of events) {
    if (!event.leave || event.end < from || event.start > to) continue;
    people.set(event.leave.user_id, { name: event.leave.mine ? `${event.leave.full_name} (you)` : event.leave.full_name, color: event.color });
  }
  const list = $('#people-list');
  const rows = [...people.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, person]) => {
    const box = el('input', { type: 'checkbox', checked: !hiddenPeople.has(id), style: { accentColor: person.color } });
    box.addEventListener('change', () => {
      if (box.checked) hiddenPeople.delete(id);
      else hiddenPeople.add(id);
      attempt(render);
    });
    return el('label', { class: 'gc-check gc-person' }, box,
      el('i', { class: 'gc-person-dot', style: { background: person.color }, 'aria-hidden': 'true' }),
      el('span', {}, person.name));
  });
  list.replaceChildren(...(rows.length ? rows : [el('p', { class: 'gc-people-empty' }, 'No one is on leave in this period.')]));
}

async function render() {
  closeCards();
  const range = period();
  title.textContent = range.label;
  viewTitle.textContent = VIEWS[view];
  $('#view-name').textContent = VIEWS[view];
  document.querySelectorAll('[data-view]').forEach((button) => {
    button.setAttribute('aria-checked', String(button.dataset.view === view));
  });
  renderMini();
  grid.setAttribute('aria-busy', 'true');
  try {
    const all = await loadMonths(monthsBetween(range.start, range.end));
    renderPeople(all, range);
    const events = visible(all);
    if (view === 'month') renderMonth(events, range);
    else if (view === 'schedule') renderSchedule(events, range);
    else renderTimeGrid(events, range);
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

function openDay(date) {
  focus = date;
  miniMonth = firstOfMonth(date);
  setView('day');
}

function move(step) {
  if (view === 'day') focus = addDays(focus, step);
  else if (view === 'week') focus = addDays(focus, 7 * step);
  else focus = firstOfMonth(focus, step);
  miniMonth = firstOfMonth(focus);
  attempt(render);
}

function goToday() {
  focus = todayUtc();
  miniMonth = firstOfMonth(focus);
  attempt(render);
}

async function refresh() {
  months.clear();
  await render();
}

// --------------------------------------------------
// FLOATING CARDS (quick create and event details)
// --------------------------------------------------

function place(card, anchor) {
  card.hidden = false;
  const box = anchor.getBoundingClientRect();
  const { width, height } = card.getBoundingClientRect();
  const gap = 8;
  let left = box.right + gap;
  if (left + width > innerWidth - gap) left = box.left - width - gap;
  if (left < gap) left = Math.max(gap, (innerWidth - width) / 2);
  const top = Math.min(Math.max(gap, box.top), innerHeight - height - gap);
  card.style.left = `${left}px`;
  card.style.top = `${Math.max(gap, top)}px`;
}

function closeCards() {
  quick.hidden = true;
  details.hidden = true;
  document.querySelectorAll('.gc-draft').forEach((draft) => draft.remove());
}

function showError(card, message) {
  const box = $('[data-error]', card);
  box.textContent = message;
  box.hidden = !message;
}

async function updateDays() {
  const start = quick.start_date.value;
  const end = quick.end_date.value;
  const line = $('#quick-days');
  if (!start || !end || end < start) {
    line.textContent = 'All day · Doesn\'t repeat';
    return;
  }
  try {
    const { days, holidays } = await api('GET', `/working-days?start=${start}&end=${end}`);
    const off = holidays.length ? ` · ${holidays.map((h) => h.name).join(', ')}` : '';
    line.textContent = `All day · ${days} working ${days === 1 ? 'day' : 'days'} charged${off}`;
  } catch (error) {
    line.textContent = error instanceof ApiError ? error.message : 'All day';
  }
}

function openQuick(dateKey, anchor) {
  details.hidden = true;
  document.querySelectorAll('.gc-draft').forEach((draft) => { if (draft !== anchor) draft.remove(); });
  quick.reset();
  showError(quick, '');
  quick.start_date.value = dateKey;
  quick.end_date.value = dateKey;
  place(quick, anchor);
  quick.reason.focus();
  attempt(updateDays);
}

quick.addEventListener('change', (event) => {
  if (event.target === quick.start_date && quick.end_date.value < quick.start_date.value) {
    quick.end_date.value = quick.start_date.value;
  }
  if (event.target.type === 'date') attempt(updateDays);
});

quick.addEventListener('submit', async (event) => {
  event.preventDefault();
  const reason = quick.reason.value.trim();
  if (reason.length < 5) {
    showError(quick, 'Add a title: write the reason for your leave (at least 5 characters).');
    quick.reason.focus();
    return;
  }
  const save = $('.gc-save', quick);
  save.disabled = true;
  try {
    const request = await api('POST', '/leaves', {
      leave_type_id: Number(quick.leave_type_id.value),
      start_date: quick.start_date.value,
      end_date: quick.end_date.value,
      reason,
    });
    closeCards();
    focus = parseISO(request.start_date);
    miniMonth = firstOfMonth(focus);
    await refresh();
    notify(`Leave request saved. ${STATUS_NAMES[request.status]}. You get a Gmail notice when it is approved.`);
  } catch (error) {
    showError(quick, error.message);
  } finally {
    save.disabled = false;
  }
});

function detailRow(icon, ...content) {
  return el('div', { class: 'gc-row' }, el('span', { class: 'gc-row-icon', 'aria-hidden': 'true' }, icon), el('div', { class: 'gc-row-main' }, ...content));
}

function showDetails(event, anchor) {
  quick.hidden = true;
  document.querySelectorAll('.gc-draft').forEach((draft) => draft.remove());
  showError(details, '');
  $('#details-color').className = `gc-swatch gc-swatch-big is-${event.layer}${event.pending ? ' is-pending' : ''}`;
  $('#details-color').style.setProperty('--tone', event.color || '');
  $('#details-title').textContent = event.title;
  $('#details-when').textContent = `${whenLabel(event.start, event.end)} · All day`;

  const rows = [];
  const foot = [];
  const leave = event.leave;
  if (event.holiday) {
    rows.push(detailRow('📅', el('span', {}, 'Holidays in the Philippines'), el('small', {}, 'Not charged to any leave balance')));
    foot.push(el('a', { class: 'gcal-button', href: event.holiday.google_calendar_url, target: '_blank', rel: 'noopener' }, 'Add to Google Calendar'));
  } else {
    rows.push(detailRow('👤', el('span', {}, leave.full_name), el('small', {}, leave.department || '')));
    rows.push(detailRow('✔', el('span', {}, STATUS_NAMES[leave.status]),
      leave.working_days ? el('small', {}, `${leave.working_days} working ${leave.working_days === 1 ? 'day' : 'days'}`) : null));
    if (leave.reason) rows.push(detailRow('≡', el('span', {}, leave.reason)));
    for (const step of leave.approvals ?? []) {
      rows.push(detailRow(step.decision === 'approved' ? '✓' : '✕',
        el('span', {}, `${step.step === 'head' ? 'Head' : 'HR'} ${step.decision}: ${step.approver}`),
        el('small', {}, [dateLabel(step.decided_on, { month: 'short', day: 'numeric', year: 'numeric' }), step.remarks].filter(Boolean).join(' · '))));
    }
    if (leave.google_calendar_url) {
      foot.push(el('a', { class: 'gcal-button', href: leave.google_calendar_url, target: '_blank', rel: 'noopener' }, 'Add to Google Calendar'));
    }
    if (leave.mine) foot.push(el('a', { class: 'gc-text-button', href: '/dashboard' }, 'Open in My Leave'));
  }
  $('#details-rows').replaceChildren(...rows);
  $('#details-foot').replaceChildren(...foot);
  $('#details-foot').hidden = !foot.length;

  const decide = $('#details-decide');
  decide.hidden = !leave?.can_decide;
  $('#details-remarks').value = '';
  details.dataset.id = leave?.id ?? '';
  place(details, anchor);
}

details.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-decision]');
  if (!button) return;
  const decision = button.dataset.decision;
  const remarks = $('#details-remarks').value.trim();
  if (decision === 'rejected' && !remarks) {
    showError(details, 'Give a reason in Remarks when you reject a request.');
    $('#details-remarks').focus();
    return;
  }
  details.querySelectorAll('[data-decision]').forEach((b) => { b.disabled = true; });
  try {
    const result = await api('POST', `/leaves/${details.dataset.id}/decisions`, { decision, remarks });
    closeCards();
    await refresh();
    let message = decision === 'rejected' ? 'Request rejected.' : result.status === 'approved'
      ? 'Leave approved. It is now final.'
      : 'Approved. It now goes to HR.';
    if (decision === 'approved') {
      message += result.email_notice ? ` ${emailNoticeText(result.email_notice)}` : ' The employee gets a Gmail notice.';
    }
    notify(message);
  } catch (error) {
    showError(details, error.message);
  } finally {
    details.querySelectorAll('[data-decision]').forEach((b) => { b.disabled = false; });
  }
});

document.querySelectorAll('.gc-card [data-close]').forEach((button) => button.addEventListener('click', closeCards));

// --------------------------------------------------
// MENUS, SIDE PANEL, SEARCH AND SHORTCUTS
// --------------------------------------------------

function menu(button, list) {
  const close = () => {
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = list.hidden;
    document.querySelectorAll('.gc-menu').forEach((other) => { other.hidden = true; });
    list.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  });
  list.addEventListener('click', close);
  return close;
}

const closeViewMenu = menu($('#view-button'), $('#view-list'));
const closeCreateMenu = menu($('#create'), $('#create-list'));

document.addEventListener('mousedown', (event) => {
  if (!event.target.closest('.gc-menu, #view-button, #create')) {
    closeViewMenu();
    closeCreateMenu();
  }
  if (!event.target.closest('.gc-card, .gc-slot, .gc-bar, .gc-m-cell, .gc-agenda-event, [data-create]')) closeCards();
});

document.querySelectorAll('[data-view]').forEach((button) => {
  button.addEventListener('click', () => setView(button.dataset.view));
});

function createFromMenu() {
  const date = iso(focus) < iso(todayUtc()) ? iso(todayUtc()) : iso(focus);
  openQuick(date, $('#create'));
}
$('[data-create="leave"]').addEventListener('click', (event) => {
  event.stopPropagation();
  createFromMenu();
});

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

document.querySelectorAll('[data-layer]').forEach((box) => {
  box.checked = layers[box.dataset.layer];
  box.addEventListener('change', () => {
    layers[box.dataset.layer] = box.checked;
    localStorage.setItem(STORAGE.layers, JSON.stringify(layers));
    attempt(render);
  });
});

$('#toggle-sidebar').addEventListener('click', (event) => {
  const hidden = $('.gc-app').classList.toggle('is-collapsed');
  event.currentTarget.setAttribute('aria-expanded', String(!hidden));
});

const search = $('#search');
$('#search-toggle').addEventListener('click', () => {
  search.hidden = !search.hidden;
  $('#search-box').classList.toggle('is-open', !search.hidden);
  if (!search.hidden) search.focus();
  else if (query) {
    query = '';
    search.value = '';
    attempt(render);
  }
});
search.addEventListener('input', () => {
  query = search.value;
  attempt(render);
});

// The same single-key shortcuts as Google Calendar.
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeCards();
    closeViewMenu();
    closeCreateMenu();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const actions = {
    t: goToday, j: () => move(1), n: () => move(1), k: () => move(-1), p: () => move(-1),
    d: () => setView('day'), w: () => setView('week'), m: () => setView('month'), a: () => setView('schedule'),
    c: createFromMenu, '/': () => $('#search-toggle').click(),
  };
  const action = actions[event.key.toLowerCase()];
  if (action) {
    event.preventDefault();
    action();
  }
});

// --------------------------------------------------
// START
// --------------------------------------------------

async function setUpGoogle() {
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

async function setUpForm() {
  const types = await api('GET', '/leave-types');
  fillSelect(quick.leave_type_id, types.map((type) => [type.id, type.name]));
}

function setUpPerson() {
  $('#gcal-logo-day').textContent = String(todayUtc().getUTCDate());
  const avatar = $('#avatar');
  avatar.textContent = initials(user.full_name);
  avatar.title = `Liban account\n${user.full_name}\n${user.email}`;
  $('#my-name').textContent = user.full_name;
  $('#quick-owner').textContent = user.full_name;
  $('#waiting-row').hidden = user.role === 'employee';
  $('#others-name').textContent = user.role === 'hr' ? 'Leaves of all employees' : 'Leaves in my department';
  $('#quick-route').textContent = user.role === 'head'
    ? 'Goes straight to HR for approval'
    : 'Goes to your department head, then HR';
}

user = await startPage();
setUpPerson();
await Promise.all([render(), attempt(setUpGoogle), attempt(setUpForm)]);
