
// Shared by every page: API calls, safe HTML building, the header, and request cards.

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
    throw new ApiError(
      0,
      'Cannot reach the server. Check your connection and try again.'
    );
  }

  if (response.status === 204) return null;

  const data = await response.json().catch(() => ({
    error: 'The server sent an answer that could not be read.',
  }));

  if (!response.ok) {
    throw new ApiError(response.status, data.error);
  }

  return data;
}

export const $ = (selector, parent = document) =>
  parent.querySelector(selector);

/**
 * Creates an element safely.
 * Text is inserted as text, never interpreted as HTML.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') {
      node.className = value;
    } else if (key.startsWith('on')) {
      node.addEventListener(key.slice(2), value);
    } else if (key === 'style') {
      for (const [name, styleValue] of Object.entries(value)) {
        // CSS custom properties (--name) only work through setProperty.
        if (name.startsWith('--')) node.style.setProperty(name, styleValue);
        else node.style[name] = styleValue;
      }
    } else if (value === true) {
      node.setAttribute(key, '');
    } else if (value !== false && value != null) {
      node.setAttribute(key, value);
    }
  }

  node.append(
    ...children.flat().filter((child) => child != null && child !== false)
  );

  return node;
}

export function fillSelect(select, items, keepFirst = false) {
  if (!keepFirst) select.replaceChildren();

  for (const [value, label] of items) {
    select.append(el('option', { value }, label));
  }
}

// --------------------------------------------------
// DATE UTILITIES
// --------------------------------------------------

const asDate = (iso) => new Date(`${iso}T00:00:00Z`);

const format = (iso, options) =>
  asDate(iso).toLocaleDateString('en-PH', {
    timeZone: 'UTC',
    ...options,
  });

export const longDate = (iso) =>
  format(iso, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

export const weekdayDate = (iso) =>
  format(iso, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

export const monthName = (month) =>
  format(`${month}-01`, {
    month: 'long',
    year: 'numeric',
  });

export const dateRange = (start, end) =>
  start === end
    ? longDate(start)
    : `${format(start, {
        month: 'short',
        day: 'numeric',
      })} to ${longDate(end)}`;

export const dayCount = (n) =>
  `${n} ${n === 1 ? 'day' : 'days'}`;

// --------------------------------------------------
// NOTIFICATIONS AND MESSAGES
// --------------------------------------------------

export function notify(message, kind = 'good') {
  const box = $('#notice');

  if (!box) return;

  box.className = `notice notice-${kind} mb-4`;
  box.textContent = message;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}

export function emptyState(text) {
  return el('p', { class: 'sheet text-muted' }, text);
}

/**
 * Sends a form request.
 * Prevents double submissions and displays server errors.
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

/**
 * Runs an action from a button outside a form.
 */
export async function attempt(action) {
  try {
    await action();
  } catch (error) {
    notify(error.message, 'bad');
  }
}

export function openDialog(dialog) {
  $('[data-error]', dialog).hidden = true;

  $('[data-close]', dialog).onclick = () => {
    dialog.close();
  };

  dialog.showModal();
}

// --------------------------------------------------
// GLOBAL HEADER AND NAVIGATION
// --------------------------------------------------

export const ROLE_NAMES = {
  employee: 'Employee',
  head: 'Department Head',
  hr: 'HR Staff',
};

const LINKS = [
  ['/dashboard', 'My Leave', ['employee', 'head', 'hr']],
  ['/approvals', 'Approvals', ['head', 'hr']],
  ['/calendar', 'Calendar', ['employee', 'head', 'hr']],
  ['/reports', 'Reports', ['head', 'hr']],
  ['/users', 'People', ['hr']],
];

/**
 * Generates initials from a person's full name.
 */
function getInitials(name) {
  return String(name || 'User')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

/**
 * Creates the professional Liban Corporation header.
 *
 * The API still validates every protected action.
 * Hiding navigation links is only for convenience.
 */
export async function startPage(...roles) {
  let user;

  // Get currently logged-in user.
  try {
    user = await api('GET', '/auth/me');
  } catch (error) {
    if (error.status === 401) {
      location.replace('/');
    } else {
      notify(error.message, 'bad');
    }

    throw error;
  }

  // Check whether the current user can access this page.
  if (roles.length && !roles.includes(user.role)) {
    location.replace('/dashboard');
    throw new Error('This page is for another role.');
  }

  // Prevent duplicate headers if startPage is called again.
  $('.liban-global-header')?.remove();
  $('.liban-global-footer')?.remove();

  const currentPath = location.pathname.replace(/\.html$/, '');

  // ------------------------------------------------
  // BRAND
  // ------------------------------------------------

  const brand = el(
    'a',
    {
      href: '/dashboard',
      class: 'liban-brand',
      'aria-label': 'Liban Corporation home',
    },
    el('span', { class: 'liban-brand-mark' }, 'L'),
    el(
      'span',
      { class: 'liban-brand-copy' },
      el('strong', {}, 'LIBAN'),
      el('span', {}, 'CORPORATION')
    )
  );

  // ------------------------------------------------
  // NAVIGATION LINKS
  // ------------------------------------------------

  const links = LINKS
    .filter(([, , allowed]) => allowed.includes(user.role))
    .map(([href, label]) => {
      const isHere = currentPath === href;

      return el(
        'a',
        {
          href,
          class: `liban-nav-link${isHere ? ' is-active' : ''}`,
          'aria-current': isHere ? 'page' : null,
        },
        label
      );
    });

  const nav = el(
    'nav',
    {
      id: 'nav',
      class: 'liban-nav-links',
      'aria-label': 'Main navigation',
    },
    links
  );

  // ------------------------------------------------
  // MOBILE MENU BUTTON
  // ------------------------------------------------

  const menu = el(
    'button',
    {
      type: 'button',
      class: 'liban-menu-toggle',
      'aria-expanded': 'false',
      'aria-controls': 'nav',
      'aria-label': 'Toggle navigation menu',
      onclick: () => {
        const isOpen = menu.getAttribute('aria-expanded') === 'true';

        menu.setAttribute('aria-expanded', String(!isOpen));
        menu.classList.toggle('is-open', !isOpen);
        nav.classList.toggle('is-open', !isOpen);
      },
    },
    el('span', { class: 'menu-icon-line' }),
    el('span', { class: 'menu-icon-line' }),
    el('span', { class: 'menu-icon-line' })
  );

  // ------------------------------------------------
  // USER PROFILE
  // ------------------------------------------------

  const fullName = user.full_name || 'User';
  const initials = getInitials(fullName);
  const roleName = ROLE_NAMES[user.role] || 'User';
  const department = user.department || 'No department assigned';

  const avatar = el(
    'div',
    {
      class: 'liban-avatar',
      'aria-hidden': 'true',
    },
    initials
  );

  const profileDetails = el(
    'div',
    { class: 'liban-profile-details' },
    el('span', { class: 'liban-profile-name' }, fullName),
    el('span', { class: 'liban-profile-role' }, roleName),
    el('span', { class: 'liban-profile-department' }, department)
  );

  const profile = el(
    'div',
    { class: 'liban-profile' },
    avatar,
    profileDetails
  );

  // ------------------------------------------------
  // LOGOUT
  // ------------------------------------------------

  const logout = async () => {
    await api('POST', '/auth/logout');
    location.replace('/');
  };

  const logoutButton = el(
    'button',
    {
      type: 'button',
      class: 'liban-logout-button',
      onclick: () => attempt(logout),
      'aria-label': 'Log out of Liban',
    },
    el(
      'span',
      { class: 'liban-logout-icon', 'aria-hidden': 'true' },
      '↪'
    ),
    el('span', {}, 'Log out')
  );

  // ------------------------------------------------
  // HEADER
  // ------------------------------------------------

  const headerInner = el(
    'div',
    { class: 'liban-header-inner' },
    brand,
    menu,
    nav,
    profile,
    logoutButton
  );

  const header = el(
    'header',
    { class: 'liban-global-header' },
    headerInner
  );

  document.body.prepend(header);

  // ------------------------------------------------
  // FOOTER
  // ------------------------------------------------

  const footerLinks = el(
    'div',
    { class: 'liban-footer-links' },
    el('a', { href: '/architecture' }, 'System Architecture'),
    el('a', { href: '/compare' }, 'Before and After')
  );

  const footerInner = el(
    'div',
    { class: 'liban-footer-inner' },
    el(
      'div',
      { class: 'liban-footer-brand' },
      el('strong', {}, 'LIBAN CORPORATION'),
      el('span', {}, 'Better Workplaces, Smarter Leave Management.')
    ),
    footerLinks,
    el(
      'p',
      { class: 'liban-footer-copy' },
      `© ${new Date().getFullYear()} Liban Corporation. All rights reserved.`
    )
  );

  const footer = el(
    'footer',
    { class: 'liban-global-footer' },
    footerInner
  );

  document.body.append(footer);

  return user;
}

// --------------------------------------------------
// LEAVE REQUESTS
// --------------------------------------------------

export const STATUS_NAMES = {
  pending_head: 'Waiting for Head',
  pending_hr: 'Waiting for HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

/**
 * Displays the approval trail:
 * Employee -> Department Head -> HR.
 */
function trail(request) {
  const box = (state, name, role) =>
    el(
      'div',
      { class: `trail-${state}` },
      el('div', { class: 'trail-name' }, name),
      el('div', { class: 'trail-role' }, role)
    );

  function step(key, role) {
    const signed = request.approvals.find((a) => a.step === key);

    if (signed) {
      const verb =
        signed.decision === 'approved' ? 'Approved' : 'Rejected';

      return box(
        signed.decision,
        signed.approver,
        `${role}. ${verb} ${longDate(signed.decided_on)}`
      );
    }

    if (request.status === `pending_${key}`) {
      return box('now', 'Waiting', role);
    }

    const isSkipped =
      key === 'head' &&
      !['pending_head', 'cancelled'].includes(request.status);

    return box(
      'open',
      isSkipped ? 'Not needed' : 'Not signed',
      role
    );
  }

  return el(
    'div',
    { class: 'trail' },
    box(
      'approved',
      request.full_name,
      `Filed ${longDate(request.filed_on)}`
    ),
    step('head', 'Department Head'),
    step('hr', 'HR')
  );
}

/**
 * Builds a leave request card.
 */
export function requestCard(
  request,
  { showPerson = false, actions = [] } = {}
) {
  const remarks = request.approvals.filter((a) => a.remarks);

  const heading = showPerson
    ? request.full_name
    : request.leave_type;

  const detail = showPerson
    ? `${request.department}. ${request.leave_type}`
    : null;

  return el(
    'article',
    { class: 'sheet' },

    el(
      'div',
      { class: 'flex flex-wrap items-start justify-between gap-2' },

      el(
        'div',
        {},
        el('h3', { class: 'font-semibold' }, heading),
        detail &&
          el('p', { class: 'text-sm text-muted' }, detail)
      ),

      el(
        'span',
        { class: `status status-${request.status}` },
        STATUS_NAMES[request.status]
      )
    ),

    el(
      'p',
      { class: 'mt-2' },
      el(
        'strong',
        {},
        dateRange(request.start_date, request.end_date)
      ),
      ` (${request.working_days} working ${
        request.working_days === 1 ? 'day' : 'days'
      })`
    ),

    el(
      'p',
      { class: 'text-muted break-words' },
      request.reason
    ),

    trail(request),

    remarks.map((a) =>
      el(
        'p',
        { class: 'mt-3 text-sm break-words' },
        el('strong', {}, `${a.approver}: `),
        a.remarks
      )
    ),

    request.email_notice &&
      el('p', { class: 'gcal-card-note' }, emailNoticeText(request.email_notice)),

    actions.length > 0 &&
      el(
        'div',
        { class: 'flex flex-wrap gap-2 mt-4' },
        actions
      )
  );
}

/** One line about the Gmail notice sent when HR approved the leave. */
export function emailNoticeText(notice) {
  const text = {
    sent: `Gmail notice sent to ${notice.to}.`,
    failed: `Gmail notice to ${notice.to} could not be sent: ${notice.detail}`,
    skipped: `No Gmail notice: ${notice.to} is a sample address.`,
    not_configured: 'No Gmail notice: Gmail is not set up on this server yet.',
  };
  return text[notice.status] ?? '';
}

/** "Add to Google Calendar" button for an approved leave. */
export function googleCalendarButton(request) {
  return request.google_calendar_url
    ? el('a', {
      class: 'gcal-button', href: request.google_calendar_url, target: '_blank', rel: 'noopener',
    }, 'Add to Google Calendar')
    : null;
}

// --------------------------------------------------
// PAGINATION
// --------------------------------------------------

/**
 * Previous and Next buttons.
 * Draws nothing when all records fit on one page.
 */
export function drawPager(
  container,
  { total, page, limit, onPage }
) {
  const pages = Math.max(1, Math.ceil(total / limit));

  container.replaceChildren();

  if (pages === 1) return;

  container.append(
    el(
      'div',
      { class: 'flex items-center gap-3 mt-4' },

      el(
        'button',
        {
          class: 'btn',
          disabled: page <= 1,
          onclick: () => onPage(page - 1),
        },
        'Previous'
      ),

      el('span', {}, `Page ${page} of ${pages}`),

      el(
        'button',
        {
          class: 'btn',
          disabled: page >= pages,
          onclick: () => onPage(page + 1),
        },
        'Next'
      )
    )
  );
}
