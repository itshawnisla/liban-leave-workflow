const request = require('supertest');
const { setup, PASSWORD } = require('./helpers');

const newUser = { full_name: 'Niño Reyes', email: 'Nino@Test.example', password: 'long-enough', department_id: 1 };

test('a new person registers, is logged in, and can log in again', async () => {
  const { app, db } = setup();
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send(newUser).expect(201);
  expect(res.body).toMatchObject({ full_name: 'Niño Reyes', email: 'nino@test.example', role: 'employee' });
  expect(res.body.password_hash).toBeUndefined();
  await agent.get('/api/auth/me').expect(200);

  const row = db.prepare('SELECT password_hash FROM users WHERE email = ?').get('nino@test.example');
  expect(row.password_hash).toMatch(/^\$2[aby]\$/);
  await request(app).post('/api/auth/login').send({ email: 'nino@test.example', password: 'long-enough' }).expect(200);
});

test('nobody can register as HR', async () => {
  const { app } = setup();
  const res = await request(app).post('/api/auth/register').send({ ...newUser, role: 'hr' }).expect(201);
  expect(res.body.role).toBe('employee');
});

test.each([
  ['a short password', { password: '1234567' }, 400],
  ['a bad email', { email: 'nino' }, 400],
  ['no name', { full_name: '  ' }, 400],
  ['an unknown department', { department_id: 99 }, 400],
  ['a used email in capital letters', { email: 'ANA@test.example' }, 409],
])('registration refuses %s', async (_, change, status) => {
  const { app } = setup();
  const res = await request(app).post('/api/auth/register').send({ ...newUser, ...change }).expect(status);
  expect(res.body).toEqual({ error: expect.any(String) });
});

test('a wrong password and an unknown email get the same answer', async () => {
  const { app } = setup();
  const login = (email) => request(app).post('/api/auth/login').send({ email, password: 'nope-nope' }).expect(401);
  const wrong = await login('ana@test.example');
  const unknown = await login('x@test.example');
  expect(wrong.body).toEqual(unknown.body);
});

test('the session cookie is hidden from scripts and stops working after logout', async () => {
  const { app } = setup();
  const res = await request(app).post('/api/auth/login').send({ email: 'ana@test.example', password: PASSWORD });
  const [cookie] = res.headers['set-cookie'];
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/SameSite=Lax/);
  await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200);
  await request(app).post('/api/auth/logout').set('Cookie', cookie).expect(204);
  await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
});

test('an expired session is refused', async () => {
  const { as, db } = setup();
  const ana = await as('ana');
  db.prepare('UPDATE sessions SET expires_at = 1').run();
  await ana.get('/api/auth/me').expect(401);
});

test('too many failed logins are blocked', async () => {
  const { app } = setup({ loginLimit: 2 });
  const attempt = () => request(app).post('/api/auth/login').send({ email: 'ana@test.example', password: 'wrong-one' });
  await attempt().expect(401);
  await attempt().expect(401);
  const res = await attempt().expect(429);
  expect(res.body.error).toMatch(/Too many/);
});

test('bad JSON and unknown endpoints get a JSON error', async () => {
  const { app } = setup();
  const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{oops').expect(400);
  expect(bad.body.error).toMatch(/JSON/);
  const missing = await request(app).get('/api/nothing').expect(404);
  expect(missing.body.error).toBeDefined();
  await request(app).get('/api/health').expect(200);
});
