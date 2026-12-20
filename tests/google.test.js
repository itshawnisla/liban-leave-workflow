const gcal = require('../src/lib/googleCalendar');
const { createGmailSender } = require('../src/services/notifications');
const { setup } = require('./helpers');

async function approvedByHeadOnly(system, changes) {
  const ana = await system.as('ana');
  const { body: leave } = await ana.post('/api/leaves').send(system.form(changes)).expect(201);
  const hana = await system.as('hana');
  await hana.post(`/api/leaves/${leave.id}/decisions`).send({ decision: 'approved' }).expect(201);
  return { ana, leave, url: `/api/leaves/${leave.id}/decisions` };
}

describe('Google Calendar links', () => {
  test('an all-day event ends on the day after the last day, as Google expects', () => {
    const url = new URL(gcal.addEventUrl({ title: 'Ana: Vacation leave', start: '2026-12-30', end: '2026-12-31' }));
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(url.searchParams.get('action')).toBe('TEMPLATE');
    expect(url.searchParams.get('dates')).toBe('20261230/20270101');
    expect(url.searchParams.get('text')).toBe('Ana: Vacation leave');
  });

  test('the subscribe link hands Google a webcal address', () => {
    const url = new URL(gcal.subscribeUrl('https://liban.test/api/calendar/feed/1/abc.ics'));
    expect(url.searchParams.get('cid')).toBe('webcal://liban.test/api/calendar/feed/1/abc.ics');
  });

  test('the .ics feed escapes text and folds long lines', () => {
    const ics = gcal.toIcs({
      name: 'Liban', now: new Date('2026-12-01T00:00:00Z'),
      events: [{ uid: 'x@liban', title: 'Rest; day, ok', start: '2026-12-08', description: 'a'.repeat(120) }],
    });
    expect(ics).toContain('SUMMARY:Rest\\; day\\, ok');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261208');
    expect(ics).toContain('DTEND;VALUE=DATE:20261209');
    expect(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
  });

  test('approved leaves and holidays on the calendar carry an "Add to Google Calendar" link', async () => {
    const system = setup();
    const { url, ana } = await approvedByHeadOnly(system);
    await (await system.as('rosa')).post(url).send({ decision: 'approved' }).expect(201);
    const { body } = await ana.get('/api/calendar?month=2026-12').expect(200);
    expect(body.leaves[0].google_calendar_url).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
    expect(body.holidays[0].google_calendar_url).toContain('dates=20261208%2F20261209');
  });

  test('a pending request has no calendar link yet', async () => {
    const system = setup();
    const { leave } = await approvedByHeadOnly(system);
    expect(leave.google_calendar_url).toBeNull();
  });
});

describe('Google Calendar subscription feed', () => {
  test('a logged-in person gets a private feed that Google can read without the cookie', async () => {
    const system = setup();
    const { url } = await approvedByHeadOnly(system);
    await (await system.as('rosa')).post(url).send({ decision: 'approved' }).expect(201);

    const ben = await system.as('ben'); // a colleague in the same office
    const { body } = await ben.get('/api/calendar/subscription').expect(200);
    expect(body.google_url).toContain('cid=webcal');
    const feedPath = new URL(body.feed_url).pathname;

    const res = await require('supertest')(system.app).get(feedPath).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/calendar/);
    expect(res.text).toContain('BEGIN:VCALENDAR');
    expect(res.text).toContain('SUMMARY:ana: On leave'); // colleagues do not see the leave type
    expect(res.text).toContain('SUMMARY:Christmas Day');
  });

  test('a wrong token or another person\'s token is refused', async () => {
    const system = setup();
    const agent = require('supertest')(system.app);
    await agent.get(`/api/calendar/feed/${system.ids.ana}/${'0'.repeat(32)}.ics`).expect(404);
    const token = gcal.feedToken('test-secret', { id: system.ids.ana, email: 'ana@test.example' });
    await agent.get(`/api/calendar/feed/${system.ids.ana}/${token}.ics`).expect(200);
    await agent.get(`/api/calendar/feed/${system.ids.ben}/${token}.ics`).expect(404);
  });

  test('the feed stops working when the person is deactivated', async () => {
    const system = setup();
    const token = gcal.feedToken('test-secret', { id: system.ids.ana, email: 'ana@test.example' });
    system.db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(system.ids.ana);
    await require('supertest')(system.app).get(`/api/calendar/feed/${system.ids.ana}/${token}.ics`).expect(404);
  });

  test('the feed needs no login, but the subscription address does', async () => {
    const system = setup();
    await require('supertest')(system.app).get('/api/calendar/subscription').expect(401);
  });
});

describe('Gmail notices when the head and HR approve a leave', () => {
  function withGmail(sendMail) {
    const system = setup({ sendMail });
    system.db.prepare('UPDATE users SET email = ? WHERE id = ?').run('ana.liban@gmail.com', system.ids.ana);
    // Log-in uses the email, so keep the helper working for Ana.
    const as = system.as;
    system.as = (name) => (name === 'ana' ? loginAs(system, 'ana.liban@gmail.com') : as(name));
    return system;
  }

  async function loginAs(system, email) {
    const agent = require('supertest').agent(system.app);
    await agent.post('/api/auth/login').send({ email, password: require('./helpers').PASSWORD }).expect(200);
    return agent;
  }

  test('the head\'s approval emails the employee that it now goes to HR', async () => {
    const sendMail = jest.fn().mockResolvedValue();
    const system = withGmail(sendMail);
    const { ana, leave } = await approvedByHeadOnly(system);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const message = sendMail.mock.calls[0][0];
    expect(message.to).toBe('ana.liban@gmail.com');
    expect(message.subject).toMatch(/^Leave approved by your department head: Vacation leave/);
    expect(message.text).toContain('approved by your department head');
    expect(message.text).toContain('goes to HR');
    expect(message.html).not.toContain('Add to Google Calendar'); // not final yet
    const mine = await ana.get(`/api/leaves/${leave.id}`).expect(200);
    expect(mine.body.email_notice).toMatchObject({ kind: 'head_approved', status: 'sent' });
  });

  test('HR approval sends the final email to the employee with the dates and a Google Calendar button', async () => {
    const sendMail = jest.fn().mockResolvedValue();
    const system = withGmail(sendMail);
    const { url } = await approvedByHeadOnly(system);
    sendMail.mockClear(); // the head's notice

    const { body } = await (await system.as('rosa')).post(url).send({ decision: 'approved', remarks: 'Rest well' }).expect(201);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const message = sendMail.mock.calls[0][0];
    expect(message.to).toBe('ana.liban@gmail.com');
    expect(message.subject).toMatch(/^Leave approved: Vacation leave/);
    expect(message.text).toContain('accepted by HR');
    expect(message.text).toContain('HR remarks: Rest well');
    expect(message.html).toContain('Add to Google Calendar');
    expect(message.html).toContain('https://liban.test/calendar');
    expect(body.email_notice).toMatchObject({ to: 'ana.liban@gmail.com', status: 'sent' });
  });

  test('a rejection sends no approval email', async () => {
    const sendMail = jest.fn().mockResolvedValue();
    const system = withGmail(sendMail);
    const { url } = await approvedByHeadOnly(system);
    sendMail.mockClear(); // the head's notice
    await (await system.as('rosa')).post(url).send({ decision: 'rejected', remarks: 'Busy month' }).expect(201);
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('a Gmail failure is recorded but the approval stays', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const system = withGmail(jest.fn().mockRejectedValue(new Error('quota reached')));
    const { url, ana, leave } = await approvedByHeadOnly(system);
    const { body } = await (await system.as('rosa')).post(url).send({ decision: 'approved' }).expect(201);
    expect(body.status).toBe('approved');
    expect(body.email_notice).toMatchObject({ status: 'failed', detail: 'quota reached' });
    const mine = await ana.get(`/api/leaves/${leave.id}`).expect(200);
    expect(mine.body.email_notice.status).toBe('failed');
    jest.restoreAllMocks();
  });

  test('sample addresses on reserved domains are skipped, and an unset Gmail says so', async () => {
    const sendMail = jest.fn();
    const system = setup({ sendMail });
    const { url } = await approvedByHeadOnly(system);
    const { body } = await (await system.as('rosa')).post(url).send({ decision: 'approved' }).expect(201);
    expect(sendMail).not.toHaveBeenCalled();
    expect(body.email_notice.status).toBe('skipped');

    const plain = setup(); // no Gmail
    const second = await approvedByHeadOnly(plain);
    const res = await (await plain.as('rosa')).post(second.url).send({ decision: 'approved' }).expect(201);
    expect(res.body.email_notice.status).toBe('not_configured');
  });

  test('the head does not see the email status of a colleague\'s leave', async () => {
    const system = withGmail(jest.fn().mockResolvedValue());
    const { url, leave } = await approvedByHeadOnly(system);
    await (await system.as('rosa')).post(url).send({ decision: 'approved' }).expect(201);
    const { body } = await (await system.as('hana')).get(`/api/leaves/${leave.id}`).expect(200);
    expect(body.email_notice).toBeNull();
  });

  test('the Apps Script sender posts the message with the secret and reads the answer', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
    const send = createGmailSender({ url: 'https://script.google.com/macros/s/x/exec', secret: 's3', fetchImpl });
    await send({ to: 'a@gmail.com', subject: 'Hi', text: 't', html: 'h' });
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://script.google.com/macros/s/x/exec');
    expect(JSON.parse(options.body)).toEqual({ secret: 's3', to: 'a@gmail.com', subject: 'Hi', text: 't', html: 'h' });

    const refusing = createGmailSender({
      url: 'https://x', secret: 'bad', fetchImpl: jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: false, error: 'Wrong secret.' }) }),
    });
    await expect(refusing({ to: 'a@gmail.com', subject: 'Hi' })).rejects.toThrow('Wrong secret.');
    expect(createGmailSender({ url: '' })).toBeNull();
  });
});
