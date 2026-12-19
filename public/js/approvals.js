import {
  $, api, attempt, dateRange, drawPager, el, emailNoticeText, emptyState, notify, onSubmit, openDialog, requestCard, startPage,
} from './common.js';

const PAGE_SIZE = 10;
const dialog = $('#decide');
let page = 1;
let current = null; // { request, decision }

function ask(request, decision) {
  current = { request, decision };
  const isApproval = decision === 'approved';
  $('#decide-title').textContent = isApproval ? 'Approve this leave?' : 'Reject this leave?';
  $('#decide-text').textContent = `${request.full_name}, ${request.leave_type}, ${dateRange(request.start_date, request.end_date)}`;
  $('#remarks-label').textContent = isApproval ? 'Remarks (optional)' : 'Reason for rejecting';
  $('#remarks').value = '';
  $('#decide-submit').textContent = isApproval ? 'Approve' : 'Reject';
  $('#decide-submit').className = `btn ${isApproval ? 'btn-main' : 'btn-bad'}`;
  openDialog(dialog);
}

async function load() {
  const scope = $('#scope').value;
  $('#status-field').hidden = scope !== 'all';
  const status = scope === 'all' ? $('#status').value : '';
  const { items, total } = await api('GET', `/leaves?scope=${scope}&status=${status}&limit=${PAGE_SIZE}&page=${page}`);
  if (items.length === 0 && page > 1) {
    page -= 1;
    await load();
    return;
  }
  const actions = (request) => (request.can_decide ? [
    el('button', { class: 'btn btn-main', onclick: () => ask(request, 'approved') }, 'Approve'),
    el('button', { class: 'btn btn-bad', onclick: () => ask(request, 'rejected') }, 'Reject'),
  ] : []);
  $('#requests').replaceChildren(...(items.length
    ? items.map((r) => requestCard(r, { showPerson: true, actions: actions(r) }))
    : [emptyState(scope === 'all' ? 'No requests match.' : 'Nothing is waiting for you.')]));
  drawPager($('#pager'), {
    total, page, limit: PAGE_SIZE,
    onPage: (next) => {
      page = next;
      attempt(load);
      scrollTo(0, 0);
    },
  });
}

onSubmit($('form', dialog), async ({ remarks }) => {
  const { request, decision } = current;
  const saved = await api('POST', `/leaves/${request.id}/decisions`, { decision, remarks });
  dialog.close();
  await load();
  const result = { pending_hr: 'approved and sent to HR', approved: 'approved', rejected: 'rejected' }[saved.status];
  const email = saved.email_notice ? ` ${emailNoticeText(saved.email_notice)}` : '';
  const kind = saved.email_notice?.status === 'failed' ? 'bad' : 'good';
  notify(`${request.full_name}'s leave was ${result}.${email}`, kind);
});

for (const filter of [$('#scope'), $('#status')]) {
  filter.addEventListener('change', () => {
    page = 1;
    attempt(load);
  });
}

await startPage('head', 'hr');
await attempt(load);
