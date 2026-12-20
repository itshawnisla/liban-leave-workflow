const { countWorkingDays } = require('../lib/dates');
const rules = require('../lib/leaveRules');
const { ValidationError, ForbiddenError, NotFoundError, ConflictError } = require('../errors');
const gcal = require('../lib/googleCalendar');

const SELECT_REQUEST = `
  SELECT r.*, u.full_name, u.department_id, u.role AS filer_role, d.name AS department,
         t.code, t.name AS leave_type
  FROM leave_requests r
  JOIN users u ON u.id = r.user_id
  JOIN departments d ON d.id = u.department_id
  JOIN leave_types t ON t.id = r.leave_type_id`;

function createLeaveService({ db, holidays, balances, today, notifications }) {
  function find(id) {
    const request = db.prepare(`${SELECT_REQUEST} WHERE r.id = ?`).get(id);
    if (!request) throw new NotFoundError('Leave request not found.');
    return request;
  }

  function approvalsOf(requestId) {
    return db.prepare(`
      SELECT a.step, a.decision, a.remarks, a.decided_on, u.full_name AS approver
      FROM approvals a JOIN users u ON u.id = a.approver_id
      WHERE a.request_id = ? ORDER BY a.id
    `).all(requestId);
  }

  /** Adds the approval trail and what this viewer may do, so the page needs no rules of its own. */
  function present(request, viewer) {
    const approvals = approvalsOf(request.id);
    const isOwner = viewer.id === request.user_id;
    const isPending = rules.PENDING.includes(request.status);
    return {
      ...request,
      approvals,
      can_edit: isOwner && isPending && approvals.length === 0,
      can_cancel: isOwner && (isPending || (request.status === 'approved' && request.start_date > today())),
      can_decide: rules.canDecide(viewer, request),
      google_calendar_url: request.status === 'approved' ? gcal.leaveEventUrl(request) : null,
      // The owner and HR may see whether the Gmail notice went out.
      email_notice: ['pending_hr', 'approved'].includes(request.status) && notifications && (isOwner || viewer.role === 'hr')
        ? notifications.latestFor(request.id)
        : null,
    };
  }

  function checkCanView(viewer, request) {
    const allowed = viewer.role === 'hr'
      || viewer.id === request.user_id
      || (viewer.role === 'head' && viewer.department_id === request.department_id);
    if (!allowed) throw new ForbiddenError('You can only open your own requests.');
  }

  /** scope: mine | to_decide | all (all = own department for a head, everyone for HR) */
  function list(viewer, { scope, status, year, limit, offset }) {
    const where = [];
    const params = { viewerId: viewer.id, departmentId: viewer.department_id, status, year: `${year}-%`, limit, offset };

    if (scope === 'mine') {
      where.push('r.user_id = @viewerId');
    } else if (viewer.role === 'employee') {
      throw new ForbiddenError();
    } else if (scope === 'to_decide') {
      where.push('r.user_id <> @viewerId');
      where.push(viewer.role === 'hr'
        ? "r.status = 'pending_hr'"
        : "r.status = 'pending_head' AND u.department_id = @departmentId");
    } else if (viewer.role === 'head') {
      where.push('u.department_id = @departmentId');
    }
    if (status) where.push('r.status = @status');
    if (year) where.push('r.start_date LIKE @year');

    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`
      SELECT COUNT(*) AS n FROM leave_requests r JOIN users u ON u.id = r.user_id ${filter}
    `).get(params).n;
    // The approver sees the nearest leave first; other lists show the newest first.
    const order = scope === 'to_decide' ? 'r.start_date, r.id' : 'r.start_date DESC, r.id DESC';
    const items = db.prepare(`${SELECT_REQUEST} ${filter} ORDER BY ${order} LIMIT @limit OFFSET @offset`).all(params);
    return { items: items.map((request) => present(request, viewer)), total };
  }

  function get(viewer, id) {
    const request = find(id);
    checkCanView(viewer, request);
    return present(request, viewer);
  }

  async function workingDays(start, end) {
    const { source, holidays: found } = await holidays.getHolidays(Number(start.slice(0, 4)));
    const days = countWorkingDays(start, end, new Set(found.map((h) => h.date)));
    return { days, source, holidays: found.filter((h) => h.date >= start && h.date <= end) };
  }

  /** Checks everything that can be checked without the balance. */
  async function prepare({ leaveTypeId, start, end }) {
    const type = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(leaveTypeId);
    if (!type) throw new ValidationError('Choose a leave type from the list.');
    rules.checkDates({ start, end, today: today(), type });
    const { days } = await workingDays(start, end);
    if (days === 0) throw new ValidationError('These dates are all weekends or holidays, so no leave is needed.');
    return { type, days };
  }

  function checkOverlap(userId, { start, end }, ignoreId = 0) {
    const clash = db.prepare(`
      SELECT start_date, end_date FROM leave_requests
      WHERE user_id = ? AND id <> ? AND status IN ('pending_head', 'pending_hr', 'approved')
        AND start_date <= ? AND end_date >= ?
    `).get(userId, ignoreId, end, start);
    if (clash) {
      throw new ConflictError(`You already have a leave request from ${clash.start_date} to ${clash.end_date}.`);
    }
  }

  /** Heads, and people whose department has no other active head, go straight to HR. */
  function firstStatus(user) {
    if (user.role === 'head') return 'pending_hr';
    const head = db.prepare(`
      SELECT 1 FROM users WHERE role = 'head' AND active = 1 AND department_id = ? AND id <> ?
    `).get(user.department_id, user.id);
    return head ? 'pending_head' : 'pending_hr';
  }

  async function file(user, input) {
    const { type, days } = await prepare(input);
    // The transaction has no await inside, so two quick clicks cannot both pass the checks.
    const id = db.transaction(() => {
      checkOverlap(user.id, input);
      const balance = balances.forType(user.id, type.id, Number(input.start.slice(0, 4)));
      rules.checkBalance(days, balance.available, type.name);
      return db.prepare(`
        INSERT INTO leave_requests (user_id, leave_type_id, start_date, end_date, working_days, reason, status, filed_on)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(user.id, type.id, input.start, input.end, days, input.reason, firstStatus(user), today()).lastInsertRowid;
    })();
    return get(user, id);
  }

  function checkOwnerCanChange(user, id) {
    const request = find(id);
    if (request.user_id !== user.id) throw new ForbiddenError('You can only change your own requests.');
    if (!present(request, user).can_edit) {
      throw new ConflictError('This request was already acted on, so it can no longer be edited or deleted.');
    }
    return request;
  }

  async function update(user, id, input) {
    checkOwnerCanChange(user, id);
    const { type, days } = await prepare(input);
    db.transaction(() => {
      const old = checkOwnerCanChange(user, id); // again: an approver may have signed while we waited
      checkOverlap(user.id, input, id);
      const year = Number(input.start.slice(0, 4));
      let { available } = balances.forType(user.id, type.id, year);
      // The old version of this request is still counted as pending. Give those days back first.
      const sameBalance = old.leave_type_id === type.id && Number(old.start_date.slice(0, 4)) === year;
      if (sameBalance) available += old.working_days;
      rules.checkBalance(days, available, type.name);
      db.prepare(`
        UPDATE leave_requests SET leave_type_id = ?, start_date = ?, end_date = ?, working_days = ?, reason = ?
        WHERE id = ?
      `).run(type.id, input.start, input.end, days, input.reason, id);
    })();
    return get(user, id);
  }

  function remove(user, id) {
    checkOwnerCanChange(user, id);
    db.prepare('DELETE FROM leave_requests WHERE id = ?').run(id);
  }

  /** Cancelling keeps the record and its signatures; the days return to the balance. */
  function cancel(user, id) {
    const request = find(id);
    if (request.user_id !== user.id) throw new ForbiddenError('You can only cancel your own requests.');
    if (!present(request, user).can_cancel) {
      throw new ConflictError('Only pending requests and approved leaves that have not started can be cancelled.');
    }
    db.prepare("UPDATE leave_requests SET status = 'cancelled' WHERE id = ?").run(id);
    return get(user, id);
  }

  async function decide(approver, id, { decision, remarks }) {
    const status = db.transaction(() => {
      const request = find(id);
      const step = rules.stepFor(approver, request);
      if (decision === 'rejected' && !remarks) throw new ValidationError('Give a reason when you reject a request.');
      if (decision === 'approved') {
        // HR may have lowered the credits after filing. This request is inside
        // `pending`, so add it back before comparing.
        const year = Number(request.start_date.slice(0, 4));
        const { available } = balances.forType(request.user_id, request.leave_type_id, year);
        rules.checkBalance(request.working_days, available + request.working_days, request.leave_type);
      }
      db.prepare(`
        INSERT INTO approvals (request_id, step, approver_id, decision, remarks, decided_on) VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, step, approver.id, decision, remarks, today());
      const next = rules.nextStatus(step, decision);
      db.prepare('UPDATE leave_requests SET status = ? WHERE id = ?').run(next, id);
      return next;
    })();

    // The employee gets a Gmail notice at each approval: when the head approves (it moves on
    // to HR) and when HR accepts (final). The approval is already saved, so a Gmail problem
    // is reported but does not undo it.
    if (decision === 'approved' && notifications) {
      const request = find(id);
      const { email } = db.prepare('SELECT email FROM users WHERE id = ?').get(request.user_id);
      const stage = status === 'approved' ? 'hr' : 'head';
      await notifications.leaveApproved({ ...request, email }, { remarks, stage, approver: approver.full_name });
    }
    return get(approver, id);
  }

  /**
   * Everything the calendar page shows for a month (YYYY-MM): approved leaves, holidays,
   * the viewer's own requests that still wait for approval, and, for a head or HR, the
   * requests waiting for their decision, so they can approve them from the calendar.
   */
  async function calendar(viewer, month) {
    const seesAll = viewer.role === 'hr';
    const range = { first: `${month}-01`, last: `${month}-31` };
    const leaves = db.prepare(`${SELECT_REQUEST}
      WHERE r.status = 'approved' AND r.start_date <= @last AND r.end_date >= @first
        AND (@departmentId IS NULL OR u.department_id = @departmentId)
      ORDER BY r.start_date, u.full_name
    `).all({ ...range, departmentId: seesAll ? null : viewer.department_id });

    const waiting = viewer.role === 'hr'
      ? "r.status = 'pending_hr'"
      : viewer.role === 'head' ? "r.status = 'pending_head' AND u.department_id = @departmentId" : '0';
    const pending = db.prepare(`${SELECT_REQUEST}
      WHERE r.start_date <= @last AND r.end_date >= @first
        AND ((r.user_id = @viewerId AND r.status IN ('pending_head', 'pending_hr'))
          OR (r.user_id <> @viewerId AND ${waiting}))
      ORDER BY r.start_date, u.full_name
    `).all({ ...range, viewerId: viewer.id, departmentId: viewer.department_id });

    const shown = (r) => ({
      id: r.id,
      user_id: r.user_id, // the calendar gives each person their own colour
      full_name: r.full_name,
      department: r.department,
      start_date: r.start_date,
      end_date: r.end_date,
      working_days: r.working_days,
      status: r.status,
      mine: r.user_id === viewer.id,
      // Colleagues see that someone is away, not that the person is sick.
      leave_type: viewer.role !== 'employee' || r.user_id === viewer.id ? r.leave_type : 'On leave',
    });
    const { source, holidays: found } = await holidays.getHolidays(Number(month.slice(0, 4)));
    return {
      month,
      holiday_source: source,
      holidays: found.filter((h) => h.date.startsWith(month)).map((h) => ({ ...h, google_calendar_url: gcal.holidayEventUrl(h) })),
      leaves: leaves.map(shown).map((leave) => ({ ...leave, google_calendar_url: gcal.leaveEventUrl(leave) })),
      pending: pending.map((r) => ({
        ...shown(r),
        reason: r.user_id === viewer.id || viewer.role !== 'employee' ? r.reason : '',
        can_decide: rules.canDecide(viewer, r),
        approvals: approvalsOf(r.id),
      })),
    };
  }

  /** Approved leaves the viewer may see, from `first` to `last`, for the Google Calendar feed. */
  async function feedEvents(viewer, { first, last }) {
    const seesAll = viewer.role === 'hr';
    const rows = db.prepare(`${SELECT_REQUEST}
      WHERE r.status = 'approved' AND r.start_date <= @last AND r.end_date >= @first
        AND (@departmentId IS NULL OR u.department_id = @departmentId)
      ORDER BY r.start_date, u.full_name
    `).all({ first, last, departmentId: seesAll ? null : viewer.department_id });
    const leaves = rows.map((r) => {
      const leave = { ...r, leave_type: viewer.role !== 'employee' || r.user_id === viewer.id ? r.leave_type : 'On leave' };
      return {
        uid: `leave-${r.id}@liban`,
        title: gcal.leaveTitle(leave),
        start: r.start_date,
        end: r.end_date,
        description: gcal.leaveDetails(leave),
      };
    });
    const years = [...new Set([first.slice(0, 4), last.slice(0, 4)])].map(Number);
    const found = (await Promise.all(years.map((year) => holidays.getHolidays(year)))).flatMap((answer) => answer.holidays);
    const holidayEvents = found
      .filter((h) => h.date >= first && h.date <= last)
      .map((h) => ({ uid: `holiday-${h.date}@liban`, title: h.name, start: h.date, description: 'Philippine public holiday' }));
    return [...holidayEvents, ...leaves];
  }

  return { list, get, workingDays, file, update, remove, cancel, decide, calendar, feedEvents };
}

module.exports = { createLeaveService };
