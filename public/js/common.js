// Shared by every page: API calls, safe HTML building, the header, and the request card.

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({ error: 'The server sent an answer that could not be read.' }));
  if (!response.ok) throw new ApiError(response.status, data.error);
  return data;
}

export const $ = (selector, parent = document) => parent.querySelector(selector);

/**
 * Creates an element. Text goes in as text, never as HTML, so a name or a
 * reason that contains a <script> tag is only displayed.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'style') Object.assign(node.style, value);
    else if (value === true) node.setAttribute(key, '');
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false));
  return node;
}

export function fillSelect(select, items, keepFirst = false) {
  if (!keepFirst) select.replaceChildren();
  for (const [value, label] of items) select.append(el('option', { value }, label));
}

// ---- dates ----

const asDate = (iso) => new Date(`${iso}T00:00:00Z`);
const format = (iso, options) => asDate(iso).toLocaleDateString('en-PH', { timeZone: 'UTC', ...options });
export const longDate = (iso) => format(iso, { month: 'short', day: 'numeric', year: 'numeric' });
export const weekdayDate = (iso) => format(iso, { weekday: 'short', month: 'short', day: 'numeric' });
export const monthName = (month) => format(`${month}-01`, { month: 'long', year: 'numeric' });
export const dateRange = (start, end) =>
  (start === end ? longDate(start) : `${format(start, { month: 'short', day: 'numeric' })} to ${longDate(end)}`);
export const dayCount = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

// ---- messages ----

export function notify(message, kind = 'good') {
  const box = $('#notice');
  box.className = `notice notice-${kind} mb-4`;
  box.textContent = message;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}

export function emptyState(text) {
  return el('p', { class: 'sheet text-muted' }, text);
}

/**
 * Sends a form: blocks double clicks, shows the server's message above the
 * fields, and turns the button back on.
 */
export function onSubmit(form, action) {
  const errorBox = $('[data-error]', form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('button:not([type=button])', form);
    errorBox.hidden = true;
    button.disabled = true;
    try {
      await action(Object.fromEntries(new FormData(form)));
    } catch (error) {
      errorBox.className = 'notice notice-bad mb-4';
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      errorBox.scrollIntoView({ block: 'nearest' });
    } finally {
      button.disabled = false;
    }
  });
}

/** Runs an action from a button outside a form and shows any error at the top. */
export async function attempt(action) {
  try {
    await action();
  } catch (error) {
    notify(error.message, 'bad');
  }
}

export function openDialog(dialog) {
  $('[data-error]', dialog).hidden = true;
  $('[data-close]', dialog).onclick = () => dialog.close();
  dialog.showModal();
}

// ---- header ----

export const ROLE_NAMES = { employee: 'Employee', head: 'Department head', hr: 'HR staff' };

const LINKS = [
  ['/dashboard', 'My leave', ['employee', 'head', 'hr']],
  ['/approvals', 'Approvals', ['head', 'hr']],
  ['/calendar', 'Calendar', ['employee', 'head', 'hr']],
  ['/reports', 'Reports', ['head', 'hr']],
  ['/users', 'People', ['hr']],
];

/**
 * Loads the logged-in person and draws the header. Hiding a link is only for
 * convenience: the API checks the role again on every request.
 */
export async function startPage(...roles) {
  let user;
  try {
    user = await api('GET', '/auth/me');
  } catch (error) {
    if (error.status === 401) location.replace('/');
    else notify(error.message, 'bad');
    throw error;
  }
  if (roles.length && !roles.includes(user.role)) {
    location.replace('/dashboard');
    throw new Error('This page is for another role.');
  }

  const links = LINKS.filter(([, , allowed]) => allowed.includes(user.role)).map(([href, label]) => {
    const isHere = location.pathname.replace(/\.html$/, '') === href;
    return el('a', {
      href,
      'aria-current': isHere ? 'page' : null,
      class: `flex items-center min-h-11 px-3 no-underline text-ink border-b-2 ${isHere ? 'border-accent font-semibold' : 'border-transparent hover:border-line'}`,
    }, label);
  });
  const nav = el('nav', { id: 'nav', 'aria-label': 'Main', class: 'max-md:hidden max-md:w-full md:flex flex-wrap' }, links);
  const menu = el('button', {
    class: 'btn md:hidden', 'aria-expanded': 'false', 'aria-controls': 'nav',
    onclick: () => {
      const isOpen = menu.getAttribute('aria-expanded') === 'true';
      menu.setAttribute('aria-expanded', String(!isOpen));
      nav.classList.toggle('max-md:hidden', isOpen);
    },
  }, 'Menu');
  const logout = async () => {
    await api('POST', '/auth/logout');
    location.replace('/');
  };

  document.body.prepend(el('header', { class: 'bg-sheet border-b border-line' },
    el('div', { class: 'mx-auto max-w-6xl px-4 py-2 flex flex-wrap items-center gap-x-6 gap-y-2' },
      el('a', { href: '/dashboard', class: 'font-bold text-xl no-underline mr-auto md:mr-0' }, 'Liban'),
      menu,
      nav,
      el('div', { class: 'flex items-center justify-between gap-4 max-md:w-full md:ml-auto text-sm' },
        el('span', {}, el('span', { class: 'font-semibold' }, user.full_name),
          el('span', { class: 'block text-muted' }, `${ROLE_NAMES[user.role]}, ${user.department}`)),
        el('button', { class: 'btn-text', onclick: () => attempt(logout) }, 'Log out')))));

  document.body.append(el('footer', { class: 'mx-auto max-w-6xl px-4 py-8 text-sm flex flex-wrap gap-x-5 gap-y-2' },
    el('a', { href: '/architecture' }, 'System architecture'), el('a', { href: '/compare' }, 'Before and after')));
  return user;
}

// ---- leave requests ----

export const STATUS_NAMES = {
  pending_head: 'Waiting for head',
  pending_hr: 'Waiting for HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

/** The three signature boxes of the form: who signed, who is next. */
function trail(request) {
  const box = (state, name, role) => el('div', { class: `trail-${state}` },
    el('div', { class: 'trail-name' }, name), el('div', { class: 'trail-role' }, role));

  function step(key, role) {
    const signed = request.approvals.find((a) => a.step === key);
    if (signed) {
      const verb = signed.decision === 'approved' ? 'Approved' : 'Rejected';
      return box(signed.decision, signed.approver, `${role}. ${verb} ${longDate(signed.decided_on)}`);
    }
    if (request.status === `pending_${key}`) return box('now', 'Waiting', role);
    const isSkipped = key === 'head' && !['pending_head', 'cancelled'].includes(request.status);
    return box('open', isSkipped ? 'Not needed' : 'Not signed', role);
  }
  return el('div', { class: 'trail' },
    box('approved', request.full_name, `Filed ${longDate(request.filed_on)}`),
    step('head', 'Department head'), step('hr', 'HR'));
}

export function requestCard(request, { showPerson = false, actions = [] } = {}) {
  const remarks = request.approvals.filter((a) => a.remarks);
  const heading = showPerson ? request.full_name : request.leave_type;
  const detail = showPerson ? `${request.department}. ${request.leave_type}` : null;
  return el('article', { class: 'sheet' },
    el('div', { class: 'flex flex-wrap items-start justify-between gap-2' },
      el('div', {}, el('h3', { class: 'font-semibold' }, heading), detail && el('p', { class: 'text-sm text-muted' }, detail)),
      el('span', { class: `status status-${request.status}` }, STATUS_NAMES[request.status])),
    el('p', { class: 'mt-2' }, el('strong', {}, dateRange(request.start_date, request.end_date)),
      ` (${request.working_days} working ${request.working_days === 1 ? 'day' : 'days'})`),
    el('p', { class: 'text-muted break-words' }, request.reason),
    trail(request),
    remarks.map((a) => el('p', { class: 'mt-3 text-sm break-words' }, el('strong', {}, `${a.approver}: `), a.remarks)),
    actions.length > 0 && el('div', { class: 'flex flex-wrap gap-2 mt-4' }, actions));
}

/** Previous and Next buttons; draws nothing when everything fits on one page. */
export function drawPager(container, { total, page, limit, onPage }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  container.replaceChildren();
  if (pages === 1) return;
  container.append(el('div', { class: 'flex items-center gap-3 mt-4' },
    el('button', { class: 'btn', disabled: page <= 1, onclick: () => onPage(page - 1) }, 'Previous'),
    el('span', {}, `Page ${page} of ${pages}`),
    el('button', { class: 'btn', disabled: page >= pages, onclick: () => onPage(page + 1) }, 'Next')));
}
