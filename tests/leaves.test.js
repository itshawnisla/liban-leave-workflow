const request = require('supertest');
const { setup } = require('./helpers');

async function fileAs(system, name, changes) {
  const agent = await system.as(name);
  const res = await agent.post('/api/leaves').send(system.form(changes)).expect(201);
  return { agent, leave: res.body };
}

async function vacationBalance(agent) {
  const { body } = await agent.get('/api/balances?year=2026').expect(200);
  return body.find((b) => b.code === 'VL');
}

describe('filing', () => {
  test('a request starts at the department head and reserves the days', async () => {
    const system = setup();
    const { agent, leave } = await fileAs(system, 'ana');
    expect(leave).toMatchObject({ status: 'pending_head', working_days: 3, filed_on: '2026-12-01', can_edit: true });
    expect(await vacationBalance(agent)).toMatchObject({ credits: 15, used: 0, pending: 3, available: 12 });
  });

  test('weekends and the holiday from the API are not charged', async () => {
    const system = setup();
    // Dec 7 to 14: eight days, minus the holiday on the 8th and the weekend.
    const { leave } = await fileAs(system, 'ana', { start_date: '2026-12-07', end_date: '2026-12-14' });
    expect(leave.working_days).toBe(5);
    expect(system.fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('filing still works when the holiday API is down', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const system = setup({ fetchImpl: jest.fn().mockRejectedValue(new Error('offline')) });
    const { leave } = await fileAs(system, 'ana', { start_date: '2026-12-07', end_date: '2026-12-09' });
    expect(leave.working_days).toBe(2);
    jest.restoreAllMocks();
  });

  test("a head's own leave goes straight to HR, and so does one from an office without a head", async () => {
    const system = setup();
    expect((await fileAs(system, 'hana')).leave.status).toBe('pending_hr');
    expect((await fileAs(system, 'rosa')).leave.status).toBe('pending_hr');
  });

  test.each([
    ['an end before the start', { end_date: '2026-12-10' }, 400, /End date/],
    ['a date that does not exist', { start_date: '2026-02-30' }, 400, /real date/],
    ['an empty reason', { reason: '   ' }, 400, /Reason/],
    ['an unknown leave type', { leave_type_id: 99 }, 400, /leave type/],
    ['short notice', { start_date: '2026-12-03', end_date: '2026-12-03' }, 400, /5 day/],
    ['only a weekend', { start_date: '2026-12-12', end_date: '2026-12-13' }, 400, /no leave is needed/],
    ['more days than the balance', { start_date: '2027-01-04', end_date: '2027-01-29' }, 409, /Not enough balance/],
  ])('refuses %s', async (_, changes, status, message) => {
    const system = setup();
    const ana = await system.as('ana');
    const res = await ana.post('/api/leaves').send(system.form(changes)).expect(status);
    expect(res.body.error).toMatch(message);
  });

  test('refuses dates that overlap, but only for the same person', async () => {
    const system = setup();
    const { agent } = await fileAs(system, 'ana');
    const file = (start_date, end_date) => agent.post('/api/leaves').send(system.form({ start_date, end_date }));
    expect((await file('2026-12-16', '2026-12-18').expect(409)).body.error).toMatch(/already have/);
    await file('2026-12-17', '2026-12-18').expect(201);
    await fileAs(system, 'ben');
  });

  test('two clicks at the same time save only one request', async () => {
    const system = setup();
    const ana = await system.as('ana');
    const results = await Promise.all([1, 2].map(() => ana.post('/api/leaves').send(system.form())));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  test('needs a login', async () => {
    const { app, form } = setup();
    await request(app).post('/api/leaves').send(form()).expect(401);
  });
});

describe('approval chain', () => {
  test('head then HR: the days become used', async () => {
    const system = setup();
    const { agent: ana, leave } = await fileAs(system, 'ana');
    const [hana, rosa] = [await system.as('hana'), await system.as('rosa')];
    const url = `/api/leaves/${leave.id}/decisions`;

    await rosa.post(url).send({ decision: 'approved' }).expect(403); // HR cannot go first
    const first = await hana.post(url).send({ decision: 'approved', remarks: 'Enjoy' }).expect(201);
    expect(first.body.status).toBe('pending_hr');
    await hana.post(url).send({ decision: 'approved' }).expect(403); // cannot sign twice
    const second = await rosa.post(url).send({ decision: 'approved' }).expect(201);
    expect(second.body.status).toBe('approved');
    expect(second.body.approvals.map((a) => [a.step, a.approver])).toEqual([['head', 'hana'], ['hr', 'rosa']]);
    await rosa.post(url).send({ decision: 'rejected', remarks: 'late' }).expect(409);
    expect(await vacationBalance(ana)).toMatchObject({ used: 3, pending: 0, available: 12 });
  });

  test('a rejection needs a reason and gives the days back', async () => {
    const system = setup();
    const { agent: ana, leave } = await fileAs(system, 'ana');
    const hana = await system.as('hana');
    const url = `/api/leaves/${leave.id}/decisions`;
    await hana.post(url).send({ decision: 'rejected' }).expect(400);
    const res = await hana.post(url).send({ decision: 'rejected', remarks: 'Audit week' }).expect(201);
    expect(res.body.status).toBe('rejected');
    expect(await vacationBalance(ana)).toMatchObject({ used: 0, pending: 0, available: 15 });
  });

  test('other departments, employees and the owner cannot decide', async () => {
    const system = setup();
    const { agent: ana, leave } = await fileAs(system, 'ana');
    const url = `/api/leaves/${leave.id}/decisions`;
    await (await system.as('leo')).post(url).send({ decision: 'approved' }).expect(403);
    await ana.post(url).send({ decision: 'approved' }).expect(403);

    const own = await fileAs(system, 'rosa');
    const ownUrl = `/api/leaves/${own.leave.id}/decisions`;
    await own.agent.post(ownUrl).send({ decision: 'approved' }).expect(403);
    await (await system.as('rico')).post(ownUrl).send({ decision: 'approved' }).expect(201);
  });

  test('cannot approve when HR lowered the credits after filing', async () => {
    const system = setup();
    const { leave } = await fileAs(system, 'ana');
    const [hana, rosa] = [await system.as('hana'), await system.as('rosa')];
    const setCredits = (days) => rosa.put(`/api/users/${system.ids.ana}/credits`)
      .send({ leave_type_id: system.typeIds.VL, year: 2026, days }).expect(200);
    const approve = () => hana.post(`/api/leaves/${leave.id}/decisions`).send({ decision: 'approved' });
    await setCredits(2);
    await approve().expect(409);
    await setCredits(3); // exactly enough
    await approve().expect(201);
  });

  test('each approver sees only their own queue', async () => {
    const system = setup();
    await fileAs(system, 'ana');
    await fileAs(system, 'lia');
    const queue = async (name) => {
      const res = await (await system.as(name)).get('/api/leaves?scope=to_decide').expect(200);
      return res.body.items.map((r) => r.full_name);
    };
    expect(await queue('hana')).toEqual(['ana']);
    expect(await queue('leo')).toEqual(['lia']);
    expect(await queue('rosa')).toEqual([]);
    await (await system.as('ana')).get('/api/leaves?scope=to_decide').expect(403);
  });
});

describe('editing, deleting and cancelling', () => {
  test('editing does not count the old days against the balance', async () => {
    const system = setup();
    const { agent, leave } = await fileAs(system, 'ana', { start_date: '2027-01-04', end_date: '2027-01-19' });
    expect(leave.working_days).toBe(12);
    const moveEnd = (end_date) => agent.put(`/api/leaves/${leave.id}`).send(system.form({ start_date: '2027-01-04', end_date }));
    expect((await moveEnd('2027-01-22').expect(200)).body.working_days).toBe(15); // all 15 credits
    await moveEnd('2027-01-25').expect(409);
  });

  test('the owner can delete before anyone signs, not after', async () => {
    const system = setup();
    const { agent, leave } = await fileAs(system, 'ana');
    await (await system.as('ben')).delete(`/api/leaves/${leave.id}`).expect(403);
    await agent.delete(`/api/leaves/${leave.id}`).expect(204);
    await agent.get(`/api/leaves/${leave.id}`).expect(404);

    const { leave: signed } = await fileAs(system, 'ana');
    await (await system.as('hana')).post(`/api/leaves/${signed.id}/decisions`).send({ decision: 'approved' }).expect(201);
    await agent.delete(`/api/leaves/${signed.id}`).expect(409);
    await agent.put(`/api/leaves/${signed.id}`).send(system.form()).expect(409);
  });

  test('an approved leave can be cancelled before it starts, not once it started', async () => {
    const system = setup();
    const { agent, leave } = await fileAs(system, 'ana');
    const approveFrom = (start) =>
      system.db.prepare("UPDATE leave_requests SET status = 'approved', start_date = ? WHERE id = ?").run(start, leave.id);
    approveFrom('2026-12-01'); // today
    await agent.post(`/api/leaves/${leave.id}/cancel`).expect(409);
    approveFrom('2026-12-02');
    expect((await agent.post(`/api/leaves/${leave.id}/cancel`).expect(200)).body.status).toBe('cancelled');
    expect((await vacationBalance(agent)).available).toBe(15);
  });

  test('only the owner, their head and HR can open a request', async () => {
    const system = setup();
    const { leave } = await fileAs(system, 'ana');
    const open = async (name) => (await (await system.as(name)).get(`/api/leaves/${leave.id}`)).status;
    expect(await open('ben')).toBe(403);
    expect(await open('leo')).toBe(403);
    expect(await open('hana')).toBe(200);
    expect(await open('rosa')).toBe(200);
    await (await system.as('rosa')).get('/api/leaves/abc').expect(400);
  });
});
