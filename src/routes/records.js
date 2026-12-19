// Read-only endpoints: lists for the forms, balances, calendar and reports.
const { Router } = require('express');
const v = require('../lib/validate');
const { requireLogin, requireRole } = require('../middleware/auth');
const { ValidationError, NotFoundError } = require('../errors');
const gcal = require('../lib/googleCalendar');

function recordRoutes({ db, leaves, balances, reports, holidays, today, users, calendarSecret }) {
  const router = Router();
  const thisYear = () => Number(today().slice(0, 4));

  router.get('/health', (req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok', today: today() });
  });

  // Public, because the registration form needs it.
  router.get('/departments', (req, res) => {
    res.json(db.prepare('SELECT id, name FROM departments ORDER BY name').all());
  });

  router.get('/leave-types', requireLogin, (req, res) => {
    res.json(db.prepare('SELECT * FROM leave_types ORDER BY id').all());
  });

  router.get('/balances', requireLogin, (req, res) => {
    res.json(balances.list({ userId: req.user.id, year: v.year(req.query.year, thisYear()) }));
  });

  router.get('/holidays', requireLogin, async (req, res) => {
    res.json(await holidays.getHolidays(v.year(req.query.year, thisYear())));
  });

  router.get('/working-days', requireLogin, async (req, res) => {
    const start = v.date(req.query.start, 'Start date');
    const end = v.date(req.query.end, 'End date');
    if (end < start) throw new ValidationError('End date must be on or after the start date.');
    if (start.slice(0, 4) !== end.slice(0, 4)) {
      throw new ValidationError('A request must stay within one year. File a separate request for January.');
    }
    v.year(start.slice(0, 4));
    res.json(await leaves.workingDays(start, end));
  });

  router.get('/calendar', requireLogin, async (req, res) => {
    const month = req.query.month ?? today().slice(0, 7);
    v.date(`${month}-01`, 'Month');
    v.year(month.slice(0, 4));
    res.json(await leaves.calendar(req.user, month));
  });

  // The private address Google Calendar subscribes to. It works without the session cookie,
  // because Google's servers fetch it; the token in the address takes the place of the login.
  router.get('/calendar/subscription', requireLogin, (req, res) => {
    const token = gcal.feedToken(calendarSecret, req.user);
    const feedUrl = `${req.protocol}://${req.get('host')}/api/calendar/feed/${req.user.id}/${token}.ics`;
    res.json({ feed_url: feedUrl, google_url: gcal.subscribeUrl(feedUrl) });
  });

  router.get('/calendar/feed/:userId/:file', async (req, res) => {
    const match = /^([a-f0-9]{32})\.ics$/.exec(req.params.file);
    let viewer = null;
    try {
      viewer = users.get(v.id(req.params.userId));
    } catch {
      viewer = null;
    }
    if (!match || !viewer || !viewer.active || !gcal.sameToken(match[1], gcal.feedToken(calendarSecret, viewer))) {
      throw new NotFoundError('Calendar feed not found.');
    }
    // From three months back to a year ahead: enough for planning, small enough to load fast.
    const now = new Date(`${today()}T00:00:00Z`);
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1)).toISOString().slice(0, 10);
    const last = new Date(Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const events = await leaves.feedEvents(viewer, { first, last });
    const name = viewer.role === 'hr' ? 'Liban leaves (all offices)' : `Liban leaves (${viewer.department})`;
    res.type('text/calendar; charset=utf-8').set('Cache-Control', 'private, max-age=900').send(gcal.toIcs({ name, events }));
  });

  // A head always gets their own department, whatever the query says.
  function reportOptions(req) {
    const asked = req.query.department_id ? v.id(req.query.department_id, 'Department') : null;
    return {
      year: v.year(req.query.year, thisYear()),
      departmentId: req.user.role === 'head' ? req.user.department_id : asked,
    };
  }

  router.get('/reports/usage', requireRole('head', 'hr'), (req, res) => {
    res.json(reports.usage(reportOptions(req)));
  });

  router.get('/reports/usage.csv', requireRole('head', 'hr'), (req, res) => {
    const options = reportOptions(req);
    res.attachment(`leave-usage-${options.year}.csv`).type('text/csv').send(reports.usageCsv(options));
  });

  return router;
}

module.exports = recordRoutes;
