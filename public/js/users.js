import { $, ROLE_NAMES, api, attempt, drawPager, el, fillSelect, notify, onSubmit, openDialog, startPage } from './common.js';

const PAGE_SIZE = 20;
const userDialog = $('#user-dialog');
const userForm = $('form', userDialog);
const creditsDialog = $('#credits-dialog');
let page = 1;
let selected = null; // the person in the open dialog, or null when adding
let searchTimer;

function openUser(person) {
  selected = person;
  userForm.reset();
  const fields = userForm.elements;
  $('#user-title').textContent = person ? `Edit ${person.full_name}` : 'Add a person';
  $('#u-password-label').textContent = person ? 'New password (leave blank to keep the old one)' : 'Password (at least 8 characters)';
  $('#u-active-field').hidden = !person;
  if (person) {
    for (const name of ['full_name', 'email', 'role', 'department_id']) fields[name].value = person[name];
    fields.active.checked = Boolean(person.active);
  }
  openDialog(userDialog);
}

async function loadCredits() {
  const balances = await api('GET', `/users/${selected.id}/balances?year=${$('#c-year').value}`);
  $('#c-rows').replaceChildren(...balances.map((b) => el('label', { class: 'flex items-center justify-between gap-4' },
    el('span', {}, b.leave_type, el('span', { class: 'block text-sm text-muted' }, `${b.used} used, ${b.pending} waiting`)),
    el('input', {
      class: 'input w-24', type: 'number', min: 0, max: 365, value: b.credits,
      'data-type': b.leave_type_id, 'data-old': b.credits,
    }))));
}

function openCredits(person) {
  selected = person;
  $('#credits-title').textContent = `Leave credits of ${person.full_name}`;
  attempt(async () => {
    await loadCredits();
    openDialog(creditsDialog);
  });
}

function remove(person) {
  if (!confirm(`Delete the account of ${person.full_name}? This cannot be undone.`)) return;
  attempt(async () => {
    await api('DELETE', `/users/${person.id}`);
    await load();
    notify(`${person.full_name}'s account was deleted.`);
  });
}

async function load() {
  const query = new URLSearchParams({ search: $('#search').value, role: $('#role-filter').value, page, limit: PAGE_SIZE });
  const { items, total } = await api('GET', `/users?${query}`);
  if (items.length === 0 && page > 1) {
    page -= 1;
    await load();
    return;
  }
  const button = (label, person, action) =>
    el('button', { class: 'btn-text mr-3', 'aria-label': `${label} ${person.full_name}`, onclick: () => action(person) }, label);
  const rows = items.map((p) => el('tr', {},
    el('td', {}, el('span', { class: 'font-semibold' }, p.full_name), !p.active && el('span', { class: 'status status-cancelled ml-2' }, 'Deactivated'),
      el('span', { class: 'block text-muted break-all' }, p.email),
      el('span', { class: 'block sm:hidden' }, `${ROLE_NAMES[p.role]}, ${p.department}`)),
    el('td', { class: 'max-sm:hidden' }, ROLE_NAMES[p.role]), el('td', { class: 'max-sm:hidden' }, p.department),
    el('td', { class: 'sm:whitespace-nowrap max-sm:w-20' }, button('Edit', p, openUser), button('Credits', p, openCredits), button('Delete', p, remove))));
  $('#users').replaceChildren(
    el('thead', {}, el('tr', {}, ['Name', 'Role', 'Department', 'Actions'].map((h) =>
      el('th', { scope: 'col', class: ['Role', 'Department'].includes(h) ? 'max-sm:hidden' : '' }, h)))),
    el('tbody', {}, rows.length ? rows : el('tr', {}, el('td', { colspan: 4 }, 'Nobody matches this search.'))));
  drawPager($('#pager'), {
    total, page, limit: PAGE_SIZE,
    onPage: (next) => {
      page = next;
      attempt(load);
      scrollTo(0, 0);
    },
  });
}

function reload() {
  page = 1;
  attempt(load);
}

onSubmit(userForm, async (fields) => {
  const body = { ...fields, active: userForm.elements.active.checked };
  const saved = selected ? await api('PUT', `/users/${selected.id}`, body) : await api('POST', '/users', body);
  userDialog.close();
  await load();
  notify(selected ? `${saved.full_name}'s account was saved.` : `${saved.full_name} can now log in.`);
});

onSubmit($('form', creditsDialog), async () => {
  const changed = [...$('#c-rows').querySelectorAll('input')].filter((input) => input.value !== input.dataset.old);
  for (const input of changed) {
    await api('PUT', `/users/${selected.id}/credits`, {
      leave_type_id: input.dataset.type, year: $('#c-year').value, days: input.value,
    });
    input.dataset.old = input.value;
  }
  creditsDialog.close();
  notify(`${selected.full_name}'s credits were saved.`);
});

$('#add').addEventListener('click', () => openUser(null));
$('#c-year').addEventListener('change', () => attempt(loadCredits));
$('#role-filter').addEventListener('change', reload);
$('#search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(reload, 250); // wait until the person stops typing
});

await startPage('hr');
await attempt(async () => {
  const [{ today }, departments] = await Promise.all([api('GET', '/health'), api('GET', '/departments')]);
  const year = Number(today.slice(0, 4));
  fillSelect($('#c-year'), [year, year + 1].map((y) => [y, String(y)]));
  fillSelect($('#u-department'), departments.map((d) => [d.id, d.name]));
  await load();
});
