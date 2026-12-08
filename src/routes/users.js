const { Router } = require('express');
const v = require('../lib/validate');
const { requireRole } = require('../middleware/auth');

const ROLES = ['employee', 'head', 'hr'];

function readUser(body) {
  return {
    fullName: v.text(body.full_name, 'Full name', { min: 2, max: 100 }),
    email: v.email(body.email),
    role: v.oneOf(body.role, ROLES, 'Role'),
    departmentId: v.id(body.department_id, 'Department'),
  };
}

function userRoutes({ users, balances, today }) {
  const router = Router();
  router.use(requireRole('hr'));

  router.get('/', (req, res) => {
    const { search, role } = req.query;
    res.json(users.list({
      search: typeof search === 'string' ? search.trim() : '',
      role: role ? v.oneOf(role, ROLES, 'Role') : null,
      ...v.paging(req.query),
    }));
  });

  router.post('/', async (req, res) => {
    const user = await users.create({ ...readUser(req.body), password: v.password(req.body.password) });
    res.status(201).location(`/api/users/${user.id}`).json(user);
  });

  router.get('/:id', (req, res) => res.json(users.get(v.id(req.params.id))));

  router.put('/:id', async (req, res) => {
    const input = readUser(req.body);
    input.active = v.oneOf(req.body.active, [true, false], 'Active');
    if (req.body.password) input.password = v.password(req.body.password); // blank = keep the old one
    res.json(await users.update(req.user, v.id(req.params.id), input));
  });

  router.delete('/:id', (req, res) => {
    users.remove(req.user, v.id(req.params.id));
    res.status(204).end();
  });

  router.get('/:id/balances', (req, res) => {
    const { id } = users.get(v.id(req.params.id));
    res.json(balances.list({ userId: id, year: v.year(req.query.year, Number(today().slice(0, 4))) }));
  });

  router.put('/:id/credits', (req, res) => {
    res.json(balances.setCredits({
      userId: v.id(req.params.id),
      leaveTypeId: v.id(req.body.leave_type_id, 'Leave type'),
      year: v.integer(req.body.year, 'Year', { min: 2000, max: 2100 }),
      days: v.integer(req.body.days, 'Days', { min: 0, max: 365 }),
    }));
  });

  return router;
}

module.exports = userRoutes;
