const request = require('supertest');
const { setup, PASSWORD } = require('./helpers');

const details = { full_name: 'Tess Cruz', email: 'tess@test.example', role: 'head', department_id: 2 };

test('only HR can open the user list', async () => {
  const { app, as } = setup();
  await request(app).get('/api/users').expect(401);
  await (await as('ana')).get('/api/users').expect(403);
  await (await as('hana')).get('/api/users').expect(403);
  const res = await (await as('rosa')).get('/api/users').expect(200);
  expect(res.body.total).toBe(7);
  expect(JSON.stringify(res.body)).not.toMatch(/password/);
});

test('HR creates, finds, edits and deletes a user', async () => {
  const { app, as } = setup();
  const rosa = await as('rosa');
  const { body: user } = await rosa.post('/api/users').send({ ...details, password: 'first-pass' }).expect(201);
  expect(user.role).toBe('head');
  expect((await rosa.get('/api/users?search=TESS&role=head')).body.items).toHaveLength(1);

  const url = `/api/users/${user.id}`;
  const edited = await rosa.put(url).send({ ...details, role: 'employee', active: true, password: '' }).expect(200);
  expect(edited.body.role).toBe('employee');
  // A blank password keeps the old one.
  await request(app).post('/api/auth/login').send({ email: user.email, password: 'first-pass' }).expect(200);

  await rosa.delete(url).expect(204);
  await rosa.get(url).expect(404);
});

test.each([
  ['an unknown role', { role: 'admin' }, 400],
  ['a used email', { email: 'ana@test.example' }, 409],
  ['a missing password', { password: undefined }, 400],
])('creating refuses %s', async (_, change, status) => {
  const rosa = await setup().as('rosa');
  await rosa.post('/api/users').send({ ...details, password: 'first-pass', ...change }).expect(status);
});

test('HR cannot lock themselves out', async () => {
  const { as, ids } = setup();
  const rosa = await as('rosa');
  const me = { full_name: 'rosa', email: 'rosa@test.example', role: 'hr', department_id: 3, active: true };
  await rosa.put(`/api/users/${ids.rosa}`).send({ ...me, role: 'employee' }).expect(409);
  await rosa.put(`/api/users/${ids.rosa}`).send({ ...me, active: false }).expect(409);
  await rosa.delete(`/api/users/${ids.rosa}`).expect(409);
});

test('a deactivated person is logged out and cannot log in', async () => {
  const { app, as, ids } = setup();
  const ana = await as('ana');
  await (await as('rosa')).put(`/api/users/${ids.ana}`)
    .send({ full_name: 'ana', email: 'ana@test.example', role: 'employee', department_id: 1, active: false }).expect(200);
  await ana.get('/api/auth/me').expect(401);
  await request(app).post('/api/auth/login').send({ email: 'ana@test.example', password: PASSWORD }).expect(401);
});

test('a person with leave records cannot be deleted', async () => {
  const { as, ids, form } = setup();
  await (await as('ana')).post('/api/leaves').send(form()).expect(201);
  const res = await (await as('rosa')).delete(`/api/users/${ids.ana}`).expect(409);
  expect(res.body.error).toMatch(/Deactivate/);
});

test('waiting requests move to HR when the department loses its head', async () => {
  const { as, ids, form } = setup();
  const { body: leave } = await (await as('ana')).post('/api/leaves').send(form()).expect(201);
  const { body: other } = await (await as('lia')).post('/api/leaves').send(form()).expect(201);
  const rosa = await as('rosa');
  await rosa.delete(`/api/users/${ids.hana}`).expect(204);
  expect((await rosa.get(`/api/leaves/${leave.id}`)).body.status).toBe('pending_hr');
  expect((await rosa.get(`/api/leaves/${other.id}`)).body.status).toBe('pending_head');
});

test('HR sets credits for one person and year', async () => {
  const { as, ids, typeIds } = setup();
  const rosa = await as('rosa');
  const url = `/api/users/${ids.ana}/credits`;
  const body = { leave_type_id: typeIds.SOLO, year: 2026, days: 7 };
  expect((await rosa.put(url).send(body).expect(200)).body.available).toBe(7);
  await rosa.put(url).send({ ...body, days: -1 }).expect(400);
  await rosa.put(url).send({ ...body, days: 2.5 }).expect(400);
  await rosa.put('/api/users/999/credits').send(body).expect(404);
  await (await as('ana')).put(url).send(body).expect(403);

  const solo = async (year) =>
    (await rosa.get(`/api/users/${ids.ana}/balances?year=${year}`)).body.find((b) => b.code === 'SOLO');
  expect((await solo(2026)).credits).toBe(7);
  expect((await solo(2027)).credits).toBe(0);
});
