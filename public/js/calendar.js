import { $, api, attempt, dateRange, el, emptyState, monthName, notify, startPage, weekdayDate } from './common.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_NAMES = 3;
let month; // 'YYYY-MM'
let today;

function moveMonth(by) {
  const [year, number] = month.split('-').map(Number);
  month = new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}

function dayCell(date, { leaves, holidays }) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const isWeekend = weekday === 0 || weekday === 6;
  const holiday = holidays.find((h) => h.date === date);
  // Nobody is "on leave" on a day that is free anyway.
  const away = isWeekend || holiday ? [] : leaves.filter((l) => l.start_date <= date && l.end_date >= date);
  const isToday = date === today;

  return el('div', {
    class: `min-h-16 sm:min-h-28 p-1 sm:p-2 border-r border-b border-line min-w-0 text-sm ${isWeekend || holiday ? 'bg-desk' : ''}`,
  },
    el('span', {
      class: `inline-grid place-items-center size-7 rounded-full tabular-nums ${isToday ? 'bg-accent text-on-accent font-bold' : ''}`,
      'aria-current': isToday ? 'date' : null,
    }, String(Number(date.slice(8)))),
    holiday && el('p', { class: 'text-xs text-bad font-semibold max-sm:hidden' }, holiday.name),
    holiday && el('p', { class: 'text-xs text-bad font-semibold sm:hidden', 'aria-label': holiday.name }, 'Hol.'),
    away.length > 0 && el('p', { class: 'sm:hidden text-xs font-semibold text-accent' }, `${away.length} off`),
    el('ul', { class: 'max-sm:hidden grid gap-0.5 mt-1' },
      away.slice(0, MAX_NAMES).map((l) => el('li', { class: 'truncate rounded-sm bg-accent-soft px-1 text-xs', title: `${l.full_name}, ${l.department}` }, l.full_name)),
      away.length > MAX_NAMES && el('li', { class: 'text-xs text-muted px-1' }, `and ${away.length - MAX_NAMES} more`)));
}

function drawGrid(data) {
  const [year, number] = month.split('-').map(Number);
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const blanks = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7; // weeks start on Monday
  const blank = () => el('div', { class: 'border-r border-b border-line bg-desk' });
  const cells = DAYS.map((d) => el('div', { class: 'p-1 sm:p-2 text-xs sm:text-sm font-semibold text-muted border-r border-b border-line' }, d));
  for (let i = 0; i < blanks; i += 1) cells.push(blank());
  for (let day = 1; day <= length; day += 1) cells.push(dayCell(`${month}-${String(day).padStart(2, '0')}`, data));
  while (cells.length % 7 !== 0) cells.push(blank());
  $('#grid').replaceChildren(...cells);
}

function drawAgenda({ leaves, holidays }) {
  const rows = [
    ...holidays.map((h) => ({ date: h.date, when: weekdayDate(h.date), who: h.name, what: 'Holiday' })),
    ...leaves.map((l) => ({ date: l.start_date, when: dateRange(l.start_date, l.end_date), who: l.full_name, what: `${l.leave_type}. ${l.department}` })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  $('#agenda').replaceChildren(rows.length
    ? el('ul', { class: 'sheet grid gap-0 py-1 sm:py-2' }, rows.map((r) =>
      el('li', { class: 'grid sm:grid-cols-[14rem_1fr_1fr] gap-x-4 py-2 border-b border-line last:border-0' },
        el('span', { class: 'text-muted tabular-nums' }, r.when), el('strong', {}, r.who), el('span', {}, r.what))))
    : emptyState('No holidays and no approved leaves this month.'));
}

async function load() {
  const data = await api('GET', `/calendar?month=${month}`);
  if (data.month !== month) return; // the person already moved to another month
  $('#month-title').textContent = monthName(month);
  drawGrid(data);
  drawAgenda(data);
  if (data.holiday_source === 'fallback') {
    notify('The holiday service is not available right now. Movable holidays such as Holy Week may be missing.', 'wait');
  } else {
    $('#notice').hidden = true;
  }
}

$('#previous').addEventListener('click', () => { moveMonth(-1); attempt(load); });
$('#next').addEventListener('click', () => { moveMonth(1); attempt(load); });
$('#today').addEventListener('click', () => { month = today.slice(0, 7); attempt(load); });

const user = await startPage();
$('#scope-note').textContent = user.role === 'hr' ? 'Approved leaves in all departments.' : `Approved leaves in ${user.department}.`;
await attempt(async () => {
  ({ today } = await api('GET', '/health'));
  month = today.slice(0, 7);
  await load();
});
