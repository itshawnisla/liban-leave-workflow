const { setup, fakeHolidayFetch, TODAY } = require('./helpers');
const { openDatabase } = require('../src/db');
const { seed, seedIfEmpty } = require('../scripts/seed');
const { createBalanceService } = require('../src/services/balances');

function addApproved(system, name, code, start, end, days) {
  system.db.prepare(`
    INSERT INTO leave_requests (user_id, leave_type_id, start_date, end_date, working_days, reason, status, filed_on)
    VALUES (?, ?, ?, ?, ?, 'private reason', 'approved', '2026-11-01')
  `).run(system.ids[name], system.typeIds[code], start, end, days);
}

describe('calendar', () => {
  test('shows approved leaves that touch the month, with holidays', async () => {
    const system = setup();
    addApproved(system, 'ana', 'SL', '2026-11-30', '2026-12-01', 2);
    addApproved(system, 'lia', 'VL', '2026-12-14', '2026-12-15', 2);
    const rosa = await system.as('rosa');
    const { body } = await rosa.get('/api/calendar?month=2026-12').expect(200);
    expect(body.leaves.map((l) => l.full_name)).toEqual(['ana', 'lia']);
    expect(body.holidays).toHaveLength(2);
    expect((await rosa.get('/api/calendar?month=2026-10')).body.leaves).toEqual([]);
    await rosa.get('/api/calendar?month=2026-13').expect(400);
  });

  test('employees see their own office only, without the type or the reason', async () => {
    const system = setup();
    addApproved(system, 'ana', 'SL', '2026-12-10', '2026-12-10', 1);
    addApproved(system, 'lia', 'VL', '2026-12-10', '2026-12-10', 1);
    const { body } = await (await system.as('ben')).get('/api/calendar?month=2026-12').expect(200);
    expect(body.leaves).toHaveLength(1);
    expect(body.leaves[0]).toMatchObject({ full_name: 'ana', leave_type: 'On leave' });
    expect(JSON.stringify(body)).not.toMatch(/private reason|Sick/);
    const own = await (await system.as('ana')).get('/api/calendar?month=2026-12');
    expect(own.body.leaves[0].leave_type).toBe('Sick leave');
  });

  test('shows my pending requests, and the ones waiting for the head or HR, who can decide from there', async () => {
    const system = setup();
    const ana = await system.as('ana');
    const { body: filed } = await ana.post('/api/leaves').send(system.form()).expect(201);
    const month = filed.start_date.slice(0, 7);

    const mine = (await ana.get(`/api/calendar?month=${month}`)).body.pending;
    expect(mine).toEqual([expect.objectContaining({ id: filed.id, mine: true, status: 'pending_head', can_decide: false })]);

    const hana = await system.as('hana'); // ana's head
    const forHead = (await hana.get(`/api/calendar?month=${month}`)).body.pending;
    expect(forHead).toEqual([expect.objectContaining({ id: filed.id, mine: false, can_decide: true })]);
    expect((await (await system.as('rosa')).get(`/api/calendar?month=${month}`)).body.pending).toEqual([]); // not HR's turn yet
    expect((await (await system.as('ben')).get(`/api/calendar?month=${month}`)).body.pending).toEqual([]); // a colleague

    await hana.post(`/api/leaves/${filed.id}/decisions`).send({ decision: 'approved' }).expect(201);
    const forHr = (await (await system.as('rosa')).get(`/api/calendar?month=${month}`)).body.pending;
    expect(forHr).toEqual([expect.objectContaining({ id: filed.id, status: 'pending_hr', can_decide: true })]);
    expect(forHr[0].approvals).toHaveLength(1);
  });
});

describe('report', () => {
  test('adds up usage by person, type and month', async () => {
    const system = setup();
    addApproved(system, 'ana', 'SL', '2026-03-02', '2026-03-03', 2);
    addApproved(system, 'lia', 'SL', '2026-12-10', '2026-12-10', 1);
    const { body } = await (await system.as('rosa')).get('/api/reports/usage?year=2026').expect(200);
    expect(body.by_type.find((t) => t.code === 'SL')).toMatchObject({ credits: 7 * 15, used: 3 });
    expect(body.by_month[2]).toBe(2);
    expect(body.by_month[11]).toBe(1);
    expect(body.people.find((p) => p.full_name === 'ana').balances.SL.available).toBe(13);
  });

  test('a head cannot ask for another department; employees get no report', async () => {
    const system = setup();
    const { body } = await (await system.as('hana')).get('/api/reports/usage?department_id=2').expect(200);
    expect(new Set(body.people.map((p) => p.department))).toEqual(new Set(['Accounting']));
    await (await system.as('ana')).get('/api/reports/usage').expect(403);
    await (await system.as('ana')).get('/api/reports/usage.csv').expect(403);
  });

  test('the CSV quotes names and disarms spreadsheet formulas', async () => {
    const system = setup();
    system.db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run('=HYPERLINK("x")', system.ids.ana);
    const res = await (await system.as('rosa')).get('/api/reports/usage.csv?year=2026').expect(200);
    expect(res.headers['content-disposition']).toContain('leave-usage-2026.csv');
    expect(res.text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(res.text.trim().split('\r\n')).toHaveLength(1 + 7 * 5);
  });
});

test('working-days previews the charge before filing', async () => {
  const ana = await setup().as('ana');
  const { body } = await ana.get('/api/working-days?start=2026-12-07&end=2026-12-09').expect(200);
  expect(body.days).toBe(2);
  expect(body.holidays).toEqual([{ date: '2026-12-08', name: 'Immaculate Conception' }]);
  await ana.get('/api/working-days?start=2026-12-09&end=2026-12-07').expect(400);
  await ana.get('/api/working-days?start=x&end=2026-12-07').expect(400);
});

test.each([TODAY, '2027-01-02', '2026-06-15'])('sample data made on %s has 20+ users per role and valid records', async (today) => {
  const db = openDatabase(':memory:');
  await seed(db, { today, fetchImpl: fakeHolidayFetch() });
  const roles = db.prepare('SELECT role, COUNT(*) AS n FROM users GROUP BY role').all();
  expect(roles).toHaveLength(3);
  for (const { n } of roles) expect(n).toBeGreaterThanOrEqual(20);
  for (const table of ['departments', 'leave_requests', 'approvals', 'leave_credits']) {
    expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n).toBeGreaterThanOrEqual(20);
  }
  const overlaps = db.prepare(`
    SELECT COUNT(*) AS n FROM leave_requests a JOIN leave_requests b
    ON a.user_id = b.user_id AND a.id < b.id AND a.start_date <= b.end_date AND b.start_date <= a.end_date`).get().n;
  expect(overlaps).toBe(0);
  const balances = createBalanceService({ db }).list({ year: Number(today.slice(0, 4)) });
  expect(balances.every((b) => b.available >= 0)).toBe(true);
  expect(await seedIfEmpty(db)).toBe(false);
});
