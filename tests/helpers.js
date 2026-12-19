const bcrypt = require('bcryptjs');
const request = require('supertest');
const { openDatabase } = require('../src/db');
const { createApp } = require('../src/app');

const TODAY = '2026-12-01'; // a Tuesday
const PASSWORD = 'secret-pass';
const HASH = bcrypt.hashSync(PASSWORD, 4);

/** Same shape as the real Nager.Date v4 answer. */
function fakeHolidayFetch() {
  return jest.fn(async (url) => {
    const year = url.slice(-4);
    const holiday = (day, name) => ({
      date: `${year}-${day}`, name, countryCode: 'PH', nationalHoliday: true, subdivisionCodes: null, holidayTypes: ['Public'],
    });
    return {
      ok: true,
      json: async () => [holiday('12-08', 'Immaculate Conception'), holiday('12-25', 'Christmas Day')],
    };
  });
}

/** A fresh in-memory system: two offices, each with a head; two HR staff. */
function setup(options = {}) {
  const db = openDatabase(':memory:');
  db.exec("INSERT INTO departments (id, name) VALUES (1, 'Accounting'), (2, 'Library'), (3, 'Human Resources')");
  const people = {
    ana: ['employee', 1], ben: ['employee', 1], lia: ['employee', 2],
    hana: ['head', 1], leo: ['head', 2], rosa: ['hr', 3], rico: ['hr', 3],
  };
  const ids = {};
  for (const [name, [role, department]] of Object.entries(people)) {
    ids[name] = Number(db.prepare(
      'INSERT INTO users (full_name, email, password_hash, role, department_id) VALUES (?, ?, ?, ?, ?)'
    ).run(name, `${name}@test.example`, HASH, role, department).lastInsertRowid);
  }
  const typeIds = Object.fromEntries(db.prepare('SELECT code, id FROM leave_types').all().map((t) => [t.code, t.id]));
  const fetchImpl = options.fetchImpl ?? fakeHolidayFetch();
  const sendMail = options.sendMail ?? null; // null: Gmail is not set up
  const app = createApp({
    db, today: () => TODAY, fetchImpl, loginLimit: options.loginLimit ?? 1000, sendMail, appUrl: 'https://liban.test', feedSecret: 'test-secret',
  });

  /** Returns a client that stays logged in as that person. */
  async function as(name) {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: `${name}@test.example`, password: PASSWORD }).expect(200);
    return agent;
  }

  function form(changes = {}) {
    return { leave_type_id: typeIds.VL, start_date: '2026-12-14', end_date: '2026-12-16', reason: 'Family trip', ...changes };
  }

  return { app, db, ids, typeIds, fetchImpl, as, form };
}

module.exports = { TODAY, PASSWORD, setup, fakeHolidayFetch };
