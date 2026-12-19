CREATE TABLE IF NOT EXISTS departments (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('employee', 'head', 'hr')),
  department_id INTEGER NOT NULL REFERENCES departments(id),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Only a hash of the session token is stored, so a leaked database
-- cannot be used to log in as somebody.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS leave_types (
  id             INTEGER PRIMARY KEY,
  code           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  default_days   INTEGER NOT NULL CHECK (default_days >= 0),
  notice_days    INTEGER NOT NULL DEFAULT 0, -- file at least this many days before the start
  backdate_days  INTEGER NOT NULL DEFAULT 0  -- may be filed up to this many days after the start
);

-- Credits granted per person, type and year. When there is no row, the
-- default_days of the leave type applies. The balance itself is never stored.
CREATE TABLE IF NOT EXISTS leave_credits (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  leave_type_id INTEGER NOT NULL REFERENCES leave_types(id),
  year          INTEGER NOT NULL,
  days          INTEGER NOT NULL CHECK (days >= 0),
  PRIMARY KEY (user_id, leave_type_id, year)
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id),
  leave_type_id INTEGER NOT NULL REFERENCES leave_types(id),
  start_date    TEXT NOT NULL,
  end_date      TEXT NOT NULL,
  working_days  INTEGER NOT NULL CHECK (working_days > 0),
  reason        TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('pending_head', 'pending_hr', 'approved', 'rejected', 'cancelled')),
  filed_on      TEXT NOT NULL,
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_requests_user ON leave_requests(user_id, start_date);
CREATE INDEX IF NOT EXISTS idx_requests_status ON leave_requests(status);

CREATE TABLE IF NOT EXISTS approvals (
  id          INTEGER PRIMARY KEY,
  request_id  INTEGER NOT NULL REFERENCES leave_requests(id) ON DELETE CASCADE,
  step        TEXT NOT NULL CHECK (step IN ('head', 'hr')),
  approver_id INTEGER NOT NULL REFERENCES users(id),
  decision    TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  remarks     TEXT NOT NULL DEFAULT '',
  decided_on  TEXT NOT NULL,
  UNIQUE (request_id, step)
);

-- Cache of the Nager.Date API.
CREATE TABLE IF NOT EXISTS holidays (
  date TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS holiday_fetches (
  year       INTEGER PRIMARY KEY,
  fetched_at INTEGER NOT NULL
);

-- Gmail notices sent to employees, so HR can see whether each one went out.
CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES leave_requests(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  recipient  TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped', 'not_configured')),
  detail     TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_request ON notifications(request_id);
