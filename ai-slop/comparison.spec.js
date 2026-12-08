// The same expectations for both versions. Each adapter only translates the
// field names, so a failure comes from the version itself.
const request = require('supertest');
const { setup } = require('../tests/helpers');

function engineered() {
  const system = setup();
  return {
    async file({ start = '2026-12-14', end = '2026-12-16', reason = 'Family trip' } = {}) {
      const res = await (await system.as('ana')).post('/api/leaves')
        .send(system.form({ start_date: start, end_date: end, reason }));
      return { status: res.status, id: res.body.id, days: res.body.working_days };
    },
    fileWithoutLogin: async () => (await request(system.app).post('/api/leaves').send(system.form())).status,
    async approve(id, role) {
      const agent = await system.as({ employee: 'ana', head: 'hana', hr: 'rosa' }[role]);
      const res = await agent.post(`/api/leaves/${id}/decisions`).send({ decision: 'approved' });
      return { status: res.status, leaveStatus: res.body.status };
    },
    usersWithoutLogin: async () => JSON.stringify((await request(system.app).get('/api/users')).body),
  };
}

function slop() {
  jest.resetModules(); // it keeps its data in global variables
  const app = require('./server');
  const send = (start, end, reason) =>
    request(app).post('/api/leaves').send({ userId: 1, startDate: start, endDate: end, type: 'vacation', reason });
  return {
    async file({ start = '2026-12-14', end = '2026-12-16', reason = 'Family trip' } = {}) {
      const res = await send(start, end, reason);
      return { status: res.status, id: res.body.leave?.id, days: res.body.leave?.days };
    },
    fileWithoutLogin: async () => (await send('2026-12-14', '2026-12-16', 'Family trip')).status,
    async approve(id) { // it has no idea of who is approving
      const res = await request(app).post(`/api/leaves/${id}/approve`);
      return { status: res.status, leaveStatus: res.body.leave?.status };
    },
    usersWithoutLogin: async () => JSON.stringify((await request(app).get('/api/users')).body),
  };
}

describe.each([['slop', slop], ['engineered', engineered]])('%s', (_, create) => {
  let system;
  beforeEach(() => {
    system = create();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('accepts a normal request', async () => {
    expect((await system.file()).status).toBeLessThan(300);
  });
  test('counts both the first and the last day', async () => {
    expect((await system.file()).days).toBe(3);
  });
  test('does not charge weekends and holidays', async () => {
    expect((await system.file({ start: '2026-12-07', end: '2026-12-14' })).days).toBe(5);
  });
  test('refuses an end date before the start date', async () => {
    expect((await system.file({ end: '2026-12-10' })).status).toBe(400);
  });
  test('refuses an empty reason', async () => {
    expect((await system.file({ reason: '' })).status).toBe(400);
  });
  test('refuses more days than the balance', async () => {
    expect((await system.file({ start: '2027-01-04', end: '2027-02-26' })).status).toBe(409);
  });
  test('refuses two requests for the same dates', async () => {
    await system.file();
    expect((await system.file()).status).toBe(409);
  });
  test('refuses a request without a login', async () => {
    expect(await system.fileWithoutLogin()).toBe(401);
  });
  test('an employee cannot approve their own request', async () => {
    const { id } = await system.file();
    expect((await system.approve(id, 'employee')).status).toBe(403);
  });
  test('needs the department head and then HR', async () => {
    const { id } = await system.file();
    expect((await system.approve(id, 'head')).leaveStatus).not.toBe('approved');
    expect((await system.approve(id, 'hr')).leaveStatus).toBe('approved');
  });
  test('answers 404 for a request that does not exist', async () => {
    expect((await system.approve(999, 'hr')).status).toBe(404);
  });
  test('does not show passwords', async () => {
    expect(await system.usersWithoutLogin()).not.toMatch(/password/);
  });
});
