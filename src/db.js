const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const LEAVE_TYPES = [
  // code, name, default_days, notice_days, backdate_days
  ['VL', 'Vacation leave', 15, 5, 0],
  ['SL', 'Sick leave', 15, 0, 30],
  ['SPL', 'Special privilege leave', 3, 1, 0],
  ['EL', 'Emergency leave', 5, 0, 7],
  ['SOLO', 'Solo parent leave', 0, 5, 0], // HR grants the credits to those who qualify
];

/** Opens the database, creates missing tables and fills the leave type list. */
function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

  const insert = db.prepare(
    `INSERT OR IGNORE INTO leave_types (code, name, default_days, notice_days, backdate_days)
     VALUES (?, ?, ?, ?, ?)`
  );
  for (const type of LEAVE_TYPES) insert.run(...type);
  return db;
}

module.exports = { openDatabase };
