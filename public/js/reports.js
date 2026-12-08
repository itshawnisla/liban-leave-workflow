import { $, api, attempt, dayCount, el, emptyState, fillSelect, startPage } from './common.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function drawTypes(types) {
  const max = Math.max(1, ...types.map((t) => t.used));
  $('#by-type').replaceChildren(...types.map((t) =>
    el('div', { class: 'mb-3', title: `${t.leave_type}: ${t.used} used of ${t.credits} credits, ${t.pending} waiting` },
      el('div', { class: 'flex justify-between gap-3 text-sm' },
        el('span', {}, t.leave_type), el('span', { class: 'tabular-nums' }, el('strong', {}, String(t.used)), ` of ${t.credits}`)),
      el('div', { class: 'h-3 mt-1 rounded-r bg-accent', style: { width: `${(t.used / max) * 100}%` } }))));
}

function drawMonths(days) {
  const max = Math.max(1, ...days);
  $('#by-month').replaceChildren(
    el('ol', { class: 'grid grid-cols-12 gap-1 items-end' }, days.map((n, i) =>
      el('li', { class: 'text-center text-xs min-w-0', title: `${MONTHS[i]}: ${dayCount(n)}` },
        el('span', { class: 'tabular-nums' }, String(n)),
        el('div', { class: 'mx-auto max-w-6 rounded-t bg-accent', style: { height: `${(n / max) * 9}rem` } }),
        el('span', { class: 'block border-t border-field pt-1 text-muted' }, MONTHS[i])))));
}

function drawPeople({ by_type: types, people }) {
  const table = $('#people');
  if (people.length === 0) {
    table.replaceChildren(el('tbody', {}, el('tr', {}, el('td', {}, 'Nobody is in this department yet.'))));
    return;
  }
  table.replaceChildren(
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Name'), el('th', { scope: 'col' }, 'Department'),
      types.map((t) => el('th', { scope: 'col', class: 'num' }, t.leave_type)), el('th', { scope: 'col', class: 'num' }, 'Total used'))),
    el('tbody', {}, people.map((p) => el('tr', {},
      el('td', { class: 'font-semibold whitespace-nowrap' }, p.full_name), el('td', {}, p.department),
      types.map((t) => {
        const { available, credits } = p.balances[t.code];
        return el('td', { class: 'num whitespace-nowrap' }, credits ? `${available} / ${credits}` : '0');
      }),
      el('td', { class: 'num' }, String(p.total_used))))));
}

async function load() {
  const query = new URLSearchParams({ year: $('#year').value, department_id: $('#department').value });
  $('#download').href = `/api/reports/usage.csv?${query}`;
  const report = await api('GET', `/reports/usage?${query}`);
  drawTypes(report.by_type);
  if (report.by_month.some((n) => n > 0)) drawMonths(report.by_month);
  else $('#by-month').replaceChildren(emptyState('No approved leaves in this year.'));
  drawPeople(report);
}

const user = await startPage('head', 'hr');
await attempt(async () => {
  const [{ today }, departments] = await Promise.all([api('GET', '/health'), api('GET', '/departments')]);
  const year = Number(today.slice(0, 4));
  fillSelect($('#year'), [year - 1, year, year + 1].map((y) => [y, String(y)]));
  $('#year').value = year;
  fillSelect($('#department'), departments.map((d) => [d.id, d.name]), true);
  $('#department-field').hidden = user.role !== 'hr';
  await load();
});
for (const filter of [$('#year'), $('#department')]) filter.addEventListener('change', () => attempt(load));
