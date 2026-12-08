// Sample data. Run `npm run seed` to erase the database and fill it again.
// All names are made up.
const fs = require('node:fs');
const bcrypt = require('bcryptjs');
const { openDatabase } = require('../src/db');
const { addDays, countWorkingDays, isWeekend, todayInManila } = require('../src/lib/dates');
const { createHolidayService } = require('../src/services/holidays');

const SAMPLE_PASSWORD = 'Liban2026!'; // test accounts only

const DEPARTMENTS = [
  'Accounting', 'Admissions', 'Budget', 'Cashier', 'Clinic', 'Communications', 'Engineering', 'Extension Services',
  'Facilities', 'General Services', 'Guidance', 'Human Resources', 'Information Technology', 'Legal', 'Library',
  'Planning', 'Procurement', 'Records', 'Research', 'Security',
];
const FIRST_NAMES = [
  'Alma', 'Benjie', 'Carmela', 'Dindo', 'Estrella', 'Fidel', 'Grace', 'Hector', 'Imelda', 'Jomar',
  'Katrina', 'Lando', 'Marites', 'Nestor', 'Ofelia', 'Paulo', 'Rowena', 'Samuel', 'Teresita', 'Ulysses',
];
const LAST_NAMES = [
  'Abrenica', 'Balingit', 'Cabrera', 'Dimaano', 'Escaño', 'Fabella', 'Galvez', 'Hilario', 'Ilagan', 'Jacinto',
  'Katigbak', 'Lumibao', 'Macaraeg', 'Natividad', 'Ocampo', 'Pangilinan', 'Quiambao', 'Resurreccion', 'Sarmiento', 'Tolentino',
];
const REASONS = {
  VL: ['Family trip to Baguio', 'Attending a wedding in Iloilo', 'Rest after the audit season', 'Visiting relatives in Dagupan'],
  SL: ['Fever and flu', 'Dental surgery', 'Medical check-up', 'Recovering from a sprained ankle'],
  SPL: ["Child's recognition day", 'Wedding anniversary', 'Birthday'],
  EL: ['Roof repair after the storm', 'Flooded house', 'Family emergency'],
};

const plain = (name) => name.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();

async function seed(db, { today = todayInManila(), fetchImpl } = {}) {
  const year = Number(today.slice(0, 4));
  const service = createHolidayService({ db, fetchImpl });
  const years = await Promise.all([year, year + 1].map((y) => service.getHolidays(y)));
  const holidayDates = new Set(years.flatMap((y) => y.holidays.map((h) => h.date)));
  const hash = await bcrypt.hash(SAMPLE_PASSWORD, 10);

  db.transaction(() => {
    const addDepartment = db.prepare('INSERT INTO departments (name) VALUES (?)');
    const departmentIds = DEPARTMENTS.map((name) => addDepartment.run(name).lastInsertRowid);
    const hrDepartment = departmentIds[DEPARTMENTS.indexOf('Human Resources')];

    const addUser = db.prepare(
      'INSERT INTO users (full_name, email, password_hash, role, department_id) VALUES (?, ?, ?, ?, ?)'
    );
    let person = 0;
    function makeUser(role, departmentId, email) {
      // The shifts give every group of 20 people different first and last name pairs.
      const group = Math.floor(person / 20);
      const first = FIRST_NAMES[(person + group * 3) % 20];
      const last = LAST_NAMES[(person + group * 7) % 20];
      person += 1;
      const address = email ?? `${plain(first)}.${plain(last)}@liban.example`;
      const id = addUser.run(`${first} ${last}`, address, hash, role, departmentId).lastInsertRowid;
      return { id, role, departmentId };
    }

    // The first account of each role has an easy email for the demo.
    // head@ is the head of employee@'s department, so the chain can be shown end to end.
    const heads = departmentIds.map((id, i) => makeUser('head', id, i === 0 ? 'head@liban.example' : undefined));
    const hrStaff = Array.from({ length: 20 }, (_, i) =>
      makeUser('hr', hrDepartment, i === 0 ? 'hr@liban.example' : undefined));
    const employees = Array.from({ length: 40 }, (_, i) =>
      makeUser('employee', departmentIds[i % 20], i === 0 ? 'employee@liban.example' : undefined));
    const everyone = [...employees, ...heads, ...hrStaff];

    const types = Object.fromEntries(db.prepare('SELECT * FROM leave_types').all().map((t) => [t.code, t]));
    const addCredits = db.prepare('INSERT INTO leave_credits (user_id, leave_type_id, year, days) VALUES (?, ?, ?, ?)');
    everyone.forEach((user, i) => {
      for (const type of Object.values(types)) {
        const days = type.code === 'SOLO' && i % 9 === 0 ? 7 : type.default_days;
        addCredits.run(user.id, type.id, year, days);
      }
    });

    const addRequest = db.prepare(`
      INSERT INTO leave_requests (user_id, leave_type_id, start_date, end_date, working_days, reason, status, filed_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const addApproval = db.prepare(`
      INSERT INTO approvals (request_id, step, approver_id, decision, remarks, decided_on) VALUES (?, ?, ?, ?, ?, ?)`);

    function makeRequest(user, { code, from, length, status, filedOn, index }) {
      const isFree = (date) => isWeekend(date) || holidayDates.has(date);
      let start = from;
      while (isFree(start)) start = addDays(start, 1);
      let end = addDays(start, length - 1);
      if (end.slice(0, 4) !== start.slice(0, 4)) end = `${start.slice(0, 4)}-12-31`;
      while (isFree(end)) end = addDays(end, -1); // stops at the start at the latest
      const reason = REASONS[code][index % REASONS[code].length];
      const needsHead = user.role !== 'head';
      const realStatus = status === 'pending_head' && !needsHead ? 'pending_hr' : status;
      const { lastInsertRowid: id } = addRequest.run(user.id, types[code].id, start, end,
        countWorkingDays(start, end, holidayDates), reason, realStatus, filedOn);

      if (realStatus === 'pending_head' || realStatus === 'cancelled') return;
      if (needsHead) {
        const head = heads.find((h) => h.departmentId === user.departmentId);
        addApproval.run(id, 'head', head.id, 'approved', '', filedOn);
      }
      const hr = hrStaff.find((h, i) => i >= index % 19 && h.id !== user.id);
      if (realStatus === 'approved') addApproval.run(id, 'hr', hr.id, 'approved', '', filedOn);
      if (realStatus === 'rejected') {
        addApproval.run(id, 'hr', hr.id, 'rejected', 'Two others from the same office are away on these dates.', filedOn);
      }
    }

    everyone.forEach((user, index) => {
      // One finished leave earlier this year, if the year is old enough.
      const past = addDays(`${year}-01-05`, (index * 37) % 300);
      if (addDays(past, 20) < today) {
        makeRequest(user, {
          code: ['SL', 'VL', 'EL', 'SPL'][index % 4],
          from: past,
          length: 1 + (index % 3),
          status: index % 11 === 10 ? 'rejected' : 'approved',
          filedOn: addDays(past, -6),
          index,
        });
      }
      // One coming up: some are approved, the rest fill the approval queues.
      makeRequest(user, {
        code: 'VL',
        from: addDays(today, 1 + ((index * 7) % 47)),
        length: 2 + (index % 4),
        status: ['pending_head', 'approved', 'pending_hr', 'approved', 'pending_head', 'cancelled'][index % 6],
        filedOn: addDays(today, -7 - (index % 3)),
        index,
      });
    });
  })();
}

async function seedIfEmpty(db, options) {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return false;
  await seed(db, options);
  return true;
}

async function main() {
  if (fs.existsSync('.env')) process.loadEnvFile('.env');
  const db = openDatabase(process.env.DATABASE_PATH || 'data/liban.db');
  db.transaction(() => {
    for (const table of ['approvals', 'leave_requests', 'leave_credits', 'sessions', 'users', 'departments']) {
      db.prepare(`DELETE FROM ${table}`).run();
    }
  })();
  await seed(db);

  const counts = {};
  for (const { role, n } of db.prepare('SELECT role, COUNT(*) AS n FROM users GROUP BY role').all()) {
    counts[`users (${role})`] = n;
  }
  for (const table of ['departments', 'leave_types', 'leave_credits', 'leave_requests', 'approvals', 'holidays']) {
    counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  }
  console.table(counts);
  db.close();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { seed, seedIfEmpty, SAMPLE_PASSWORD };
