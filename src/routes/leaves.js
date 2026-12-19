const { Router } = require('express');
const v = require('../lib/validate');
const { requireLogin, requireRole } = require('../middleware/auth');

const STATUSES = ['pending_head', 'pending_hr', 'approved', 'rejected', 'cancelled'];

function readForm(body) {
  return {
    leaveTypeId: v.id(body.leave_type_id, 'Leave type'),
    start: v.date(body.start_date, 'Start date'),
    end: v.date(body.end_date, 'End date'),
    reason: v.text(body.reason, 'Reason', { min: 5, max: 500 }),
  };
}

function leaveRoutes({ leaves }) {
  const router = Router();
  router.use(requireLogin);

  router.get('/', (req, res) => {
    const { status, scope = 'mine' } = req.query;
    res.json(leaves.list(req.user, {
      scope: v.oneOf(scope, ['mine', 'to_decide', 'all'], 'Scope'),
      status: status ? v.oneOf(status, STATUSES, 'Status') : null,
      year: v.year(req.query.year, null),
      ...v.paging(req.query),
    }));
  });

  router.post('/', async (req, res) => {
    const request = await leaves.file(req.user, readForm(req.body));
    res.status(201).location(`/api/leaves/${request.id}`).json(request);
  });

  router.get('/:id', (req, res) => res.json(leaves.get(req.user, v.id(req.params.id))));

  router.put('/:id', async (req, res) => {
    res.json(await leaves.update(req.user, v.id(req.params.id), readForm(req.body)));
  });

  router.delete('/:id', (req, res) => {
    leaves.remove(req.user, v.id(req.params.id));
    res.status(204).end();
  });

  router.post('/:id/cancel', (req, res) => res.json(leaves.cancel(req.user, v.id(req.params.id))));

  router.post('/:id/decisions', requireRole('head', 'hr'), async (req, res) => {
    const decision = v.oneOf(req.body.decision, ['approved', 'rejected'], 'Decision');
    const remarks = v.text(req.body.remarks, 'Remarks', { min: 0, max: 300 });
    res.status(201).json(await leaves.decide(req.user, v.id(req.params.id), { decision, remarks }));
  });

  return router;
}

module.exports = leaveRoutes;
