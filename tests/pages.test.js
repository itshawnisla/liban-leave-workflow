const request = require('supertest');
const { setup } = require('./helpers');

const { app } = setup();

test.each(['/', '/dashboard', '/approvals', '/calendar', '/reports', '/users', '/compare', '/architecture'])(
  'the page %s opens', async (path) => {
    const res = await request(app).get(path).expect(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.headers['content-security-policy']).toMatch(/script-src 'self'/);
  });

test('an unknown page gets the 404 page', async () => {
  const res = await request(app).get('/nothing-here').expect(404);
  expect(res.text).toMatch(/does not exist/);
});

test.each(['/server.js', '/data/liban.db', '/ai-slop/dashboard.html', '/.env'])('%s is not served', async (path) => {
  await request(app).get(path).expect(404);
});
