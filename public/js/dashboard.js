import {
  $, api, attempt, dayCount, drawPager, el, emptyState, fillSelect, googleCalendarButton, longDate, notify, onSubmit,
  requestCard, startPage,
} from './common.js';

const PAGE_SIZE = 5;
const form = $('#leave-form');
const { leave_type_id: typeField, start_date: startField, end_date: endField, reason: reasonField } = form.elements;
let types = [];
let editing = null; // the request being edited, or null when filing a new one
let page = 1;
let previewNumber = 0;

const chosenType = () => types.find((t) => t.id === Number(typeField.value));

function showRule() {
  const { notice_days: notice, backdate_days: late } = chosenType();
  const rules = [];
  if (notice) rules.push(`File at least ${dayCount(notice)} ahead.`);
  if (late) rules.push(`Can be filed up to ${dayCount(late)} after it starts.`);
  $('#type-rule').textContent = rules.join(' ');
}

/** Shows what will be charged before the person files. */
async function showPreview() {
  const box = $('#preview');
  const [start, end] = [startField.value, endField.value];
  previewNumber += 1;
  const myNumber = previewNumber;
  if (!start || !end) {
    box.hidden = true;
    return;
  }
  try {
    const year = start.slice(0, 4);
    const [count, balances] = await Promise.all([
      api('GET', `/working-days?start=${start}&end=${end}`),
      api('GET', `/balances?year=${year}`),
    ]);
    if (myNumber !== previewNumber) return; // the dates changed while we waited

    const type = chosenType();
    let { available } = balances.find((b) => b.leave_type_id === type.id);
    if (editing?.leave_type_id === type.id && editing.start_date.startsWith(year)) available += editing.working_days;
    const left = available - count.days;
    const lines = [`${dayCount(count.days)} will be charged to ${type.name}.`];
    if (count.holidays.length) {
      lines.push(`Free: ${count.holidays.map((h) => `${h.name} (${longDate(h.date)})`).join(', ')}.`);
    }
    lines.push(left >= 0 ? `${dayCount(left)} left after this.` : `You only have ${dayCount(Math.max(available, 0))} available.`);
    if (count.source === 'fallback') {
      lines.push('The holiday service is not available, so movable holidays such as Holy Week may be missing.');
    }
    box.textContent = lines.join(' ');
    box.className = `notice mb-4 text-sm ${left < 0 ? 'notice-bad' : 'notice-good'}`;
  } catch (error) {
    if (myNumber !== previewNumber) return;
    box.textContent = error.message;
    box.className = 'notice notice-bad mb-4 text-sm';
  }
  box.hidden = false;
}

function setEditing(request) {
  editing = request;
  form.reset();
  $('[data-error]', form).hidden = true;
  $('#form-title').textContent = request ? 'Edit your request' : 'File a leave';
  $('#submit').textContent = request ? 'Save changes' : 'File leave';
  $('#stop-edit').hidden = !request;
  if (request) {
    typeField.value = request.leave_type_id;
    startField.value = request.start_date;
    endField.value = request.end_date;
    reasonField.value = request.reason;
    form.scrollIntoView({ block: 'start' });
    typeField.focus({ preventScroll: true });
  }
  showRule();
  showPreview();
}

function balanceRow({ leave_type: name, credits, used, pending, available }) {
  const part = (days, color) => el('div', { class: color, style: { width: `${credits ? Math.min(100, (days / credits) * 100) : 0}%` } });
  return el('div', { class: 'py-3 border-b border-line last:border-0' },
    el('div', { class: 'flex justify-between gap-3 items-baseline' },
      el('span', { class: 'font-semibold' }, name),
      el('span', { class: 'tabular-nums' }, el('strong', { class: 'text-xl' }, String(available)), ` of ${credits} left`)),
    el('div', { class: 'flex gap-0.5 h-2 mt-2 rounded-sm overflow-hidden bg-line', 'aria-hidden': 'true' },
      used > 0 && part(used, 'bg-accent'), pending > 0 && part(pending, 'bg-wait-fill')),
    el('p', { class: 'text-sm text-muted mt-1' }, `${used} used, ${pending} waiting for approval`));
}

async function loadBalances() {
  const balances = await api('GET', `/balances?year=${$('#year').value}`);
  const shown = balances.filter((b) => b.credits > 0 || b.used > 0 || b.pending > 0);
  $('#balances').replaceChildren(...shown.map(balanceRow));
}

function actionsFor(request) {
  const actions = [googleCalendarButton(request)].filter(Boolean);
  const run = (question, action, message) => () => {
    if (!confirm(question)) return;
    attempt(async () => {
      await action();
      if (editing?.id === request.id) setEditing(null);
      await refresh();
      notify(message);
    });
  };
  if (request.can_edit) {
    actions.push(
      el('button', { class: 'btn', onclick: () => setEditing(request) }, 'Edit'),
      el('button', {
        class: 'btn btn-bad',
        onclick: run('Delete this request? This cannot be undone.', () => api('DELETE', `/leaves/${request.id}`), 'Request deleted.'),
      }, 'Delete'));
  } else if (request.can_cancel) {
    actions.push(el('button', {
      class: 'btn btn-bad',
      onclick: run('Cancel this leave? The days go back to your balance.',
        () => api('POST', `/leaves/${request.id}/cancel`), 'Leave cancelled. The days are back in your balance.'),
    }, 'Cancel leave'));
  }
  return actions;
}

async function loadRequests() {
  const { items, total } = await api('GET', `/leaves?scope=mine&limit=${PAGE_SIZE}&page=${page}`);
  if (items.length === 0 && page > 1) { // the last item of the last page was deleted
    page -= 1;
    await loadRequests();
    return;
  }
  $('#requests').replaceChildren(...(items.length
    ? items.map((r) => requestCard(r, { actions: actionsFor(r) }))
    : [emptyState('You have no requests yet. Use the form to file your first leave.')]));
  drawPager($('#pager'), {
    total, page, limit: PAGE_SIZE,
    onPage: (next) => {
      page = next;
      attempt(loadRequests);
    },
  });
}

const refresh = () => Promise.all([loadBalances(), loadRequests()]);

onSubmit(form, async (fields) => {
  if (!fields.start_date || !fields.end_date) throw new Error('Choose the first and the last day.');
  const wasEditing = editing;
  const saved = wasEditing
    ? await api('PUT', `/leaves/${wasEditing.id}`, fields)
    : await api('POST', '/leaves', fields);
  setEditing(null);
  page = 1;
  $('#year').value = saved.start_date.slice(0, 4);
  await refresh();
  const next = saved.status === 'pending_head' ? 'your department head' : 'HR';
  notify(wasEditing ? 'Changes saved.' : `Leave filed. It is now waiting for ${next}.`);
});

typeField.addEventListener('change', () => {
  showRule();
  showPreview();
});
startField.addEventListener('change', () => {
  if (!endField.value || endField.value < startField.value) endField.value = startField.value;
  showPreview();
});
endField.addEventListener('change', showPreview);
$('#stop-edit').addEventListener('click', () => setEditing(null));
$('#year').addEventListener('change', () => attempt(loadBalances));

await startPage();
await attempt(async () => {
  const [{ today }, allTypes] = await Promise.all([api('GET', '/health'), api('GET', '/leave-types')]);
  types = allTypes;
  const year = Number(today.slice(0, 4));
  fillSelect(typeField, types.map((t) => [t.id, t.name]));
  fillSelect($('#year'), [year - 1, year, year + 1].map((y) => [y, String(y)]));
  $('#year').value = year;
  showRule();
  await refresh();
});
