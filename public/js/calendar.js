import {
  $, api, attempt, el, emptyState, monthName, notify, startPage,
} from './common.js';

const grid = $('#grid');
const title = $('#month-title');
const scopeNote = $('#scope-note');
const agenda = $('#agenda');
const notice = $('#notice');

let visibleMonth = new Date();
visibleMonth = new Date(Date.UTC(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1));

const pad = (value) => String(value).padStart(2, '0');
const iso = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const parseISO = (value) => new Date(`${value}T00:00:00Z`);
const addDays = (date, days) => {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
};
const sameMonth = (date, month) => iso(date).startsWith(month);
const monthKey = () => `${visibleMonth.getUTCFullYear()}-${pad(visibleMonth.getUTCMonth() + 1)}`;

function dateLabel(value, options = { month: 'short', day: 'numeric' }) {
  return parseISO(value).toLocaleDateString('en-PH', { timeZone: 'UTC', ...options });
}

function dayEvents(date, leaves, holidays) {
  const key = iso(date);
  const leaveEvents = leaves.filter((leave) => leave.start_date <= key && leave.end_date >= key);
  const holidayEvents = holidays.filter((holiday) => holiday.date === key);
  return { leaveEvents, holidayEvents };
}

function renderGrid(monthData) {
  const first = parseISO(`${monthKey()}-01`);
  const offset = (first.getUTCDay() + 6) % 7; // Monday-first calendar
  const start = addDays(first, -offset);
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
  const today = iso(new Date());
  const fragment = document.createDocumentFragment();

  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((name) => {
    fragment.append(el('div', { class: 'calendar-weekday', role: 'columnheader' }, name));
  });

  for (let i = 0; i < totalCells; i += 1) {
    const date = addDays(start, i);
    const key = iso(date);
    const { leaveEvents, holidayEvents } = dayEvents(date, monthData.leaves, monthData.holidays);
    const classes = [
      'calendar-day-cell',
      sameMonth(date, monthKey()) ? '' : 'is-outside',
      key === today ? 'is-today' : '',
      leaveEvents.length ? 'has-leave' : '',
      holidayEvents.length ? 'has-holiday' : '',
    ].filter(Boolean).join(' ');
    const cell = el('div', { class: classes, role: 'cell' },
      el('div', { class: 'calendar-day-number' }, String(date.getUTCDate()))
    );

    holidayEvents.forEach((holiday) => {
      cell.append(el('span', { class: 'calendar-event calendar-event-holiday', title: holiday.name }, holiday.name));
    });
    leaveEvents.forEach((leave) => {
      const label = leave.leave_type && leave.leave_type !== 'On leave'
        ? `${leave.full_name} · ${leave.leave_type}`
        : `${leave.full_name} · On leave`;
      cell.append(el('span', { class: 'calendar-event calendar-event-leave', title: label }, label));
    });
    fragment.append(cell);
  }

  grid.replaceChildren(fragment);
}

function renderAgenda(monthData) {
  const entries = [
    ...monthData.holidays.map((holiday) => ({
      date: holiday.date, type: 'holiday', title: holiday.name, detail: 'Official holiday',
    })),
    ...monthData.leaves.map((leave) => ({
      date: leave.start_date, type: 'leave', title: leave.full_name,
      detail: `${dateLabel(leave.start_date)} – ${dateLabel(leave.end_date)} · ${leave.leave_type || 'On leave'}`,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  if (!entries.length) {
    agenda.replaceChildren(emptyState('No approved leaves or holidays for this month.'));
    return;
  }

  agenda.replaceChildren(el('div', { class: 'calendar-agenda-list' },
    entries.map((entry) => el('article', { class: `calendar-agenda-item is-${entry.type}` },
      el('div', { class: 'calendar-agenda-date' },
        el('strong', {}, dateLabel(entry.date, { day: '2-digit' })),
        el('span', {}, dateLabel(entry.date, { month: 'short' }))
      ),
      el('div', { class: 'calendar-agenda-details' },
        el('strong', {}, entry.title),
        el('span', {}, entry.detail)
      )
    ))
  ));
}

async function loadMonth() {
  const month = monthKey();
  title.textContent = monthName(month);
  scopeNote.textContent = 'Approved employee leaves and official holidays';
  grid.setAttribute('aria-busy', 'true');
  try {
    const data = await api('GET', `/calendar?month=${encodeURIComponent(month)}`);
    renderGrid(data);
    renderAgenda(data);
    notice.hidden = true;
  } catch (error) {
    notify(error.message, 'bad');
    notice.textContent = error.message;
    notice.hidden = false;
    grid.replaceChildren(emptyState('Calendar could not be loaded. Please refresh.'));
    agenda.replaceChildren();
  } finally {
    grid.removeAttribute('aria-busy');
  }
}

$('#previous')?.addEventListener('click', () => {
  visibleMonth = new Date(Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() - 1, 1));
  attempt(loadMonth);
});
$('#next')?.addEventListener('click', () => {
  visibleMonth = new Date(Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + 1, 1));
  attempt(loadMonth);
});
$('#today')?.addEventListener('click', () => {
  const now = new Date();
  visibleMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
  attempt(loadMonth);
});

await startPage();
await loadMonth();
