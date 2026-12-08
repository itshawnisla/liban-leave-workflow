// Read-only endpoints: lists for the forms, balances, calendar and reports.
const { Router } = require('express');
const v = require('../lib/validate');
const { requireLogin, requireRole } = require('../middleware/auth');
const { ValidationError } = require('../errors');

function recordRoutes({ db, leaves, balances, reports, holidays, today }) {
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
