const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { UnauthorizedError, ValidationError, NotFoundError, ConflictError } = require('../errors');

const SESSION_MS = 8 * 60 * 60 * 1000; // one working day
const HASH_ROUNDS = 10;
// Compared when the email is unknown, so that a wrong email takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('no-such-user', HASH_ROUNDS);

const SELECT_USER = `
  SELECT u.id, u.full_name, u.email, u.role, u.department_id, u.active, d.name AS department
  FROM users u JOIN departments d ON d.id = u.department_id`;

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function createUserService({ db }) {
  function get(id) {
    const user = db.prepare(`${SELECT_USER} WHERE u.id = ?`).get(id);
    if (!user) throw new NotFoundError('User not found.');
    return user;
  }

  function list({ search = '', role = null, limit, offset }) {
    const params = { search: search.toLowerCase(), role, limit, offset };
    const where = `WHERE (@role IS NULL OR u.role = @role)
      AND instr(lower(u.full_name || ' ' || u.email || ' ' || d.name), @search) > 0`;
    const total = db.prepare(
      `SELECT COUNT(*) AS n FROM users u JOIN departments d ON d.id = u.department_id ${where}`
    ).get(params).n;
    const items = db.prepare(`${SELECT_USER} ${where} ORDER BY u.full_name, u.id LIMIT @limit OFFSET @offset`).all(params);
    return { items, total };
  }

  function checkDepartment(id) {
    if (!db.prepare('SELECT 1 FROM departments WHERE id = ?').get(id)) {
      throw new ValidationError('Choose a department from the list.');
    }
  }

  function rethrowDuplicateEmail(error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') throw new ConflictError('That email already has an account.');
    throw error;
  }

  async function create({ fullName, email, password, role, departmentId }) {
    checkDepartment(departmentId);
    const hash = await bcrypt.hash(password, HASH_ROUNDS);
    try {
      const { lastInsertRowid } = db.prepare(`
        INSERT INTO users (full_name, email, password_hash, role, department_id) VALUES (?, ?, ?, ?, ?)
      `).run(fullName, email, hash, role, departmentId);
      return get(lastInsertRowid);
    } catch (error) {
      return rethrowDuplicateEmail(error);
    }
  }

  /** When a department loses its head, its waiting requests move on to HR instead of getting stuck. */
  function forwardRequestsWithoutHead() {
    db.prepare(`
      UPDATE leave_requests SET status = 'pending_hr'
      WHERE status = 'pending_head' AND NOT EXISTS (
        SELECT 1 FROM users filer JOIN users head ON head.department_id = filer.department_id
        WHERE filer.id = leave_requests.user_id AND head.id <> filer.id AND head.role = 'head' AND head.active = 1
      )
    `).run();
  }

  async function update(editor, id, { fullName, email, role, departmentId, active, password }) {
    get(id);
    checkDepartment(departmentId);
    if (editor.id === id && (role !== editor.role || !active)) {
      throw new ConflictError('You cannot change your own role or deactivate yourself.');
    }
    const hash = password ? await bcrypt.hash(password, HASH_ROUNDS) : null;
    try {
      db.transaction(() => {
        db.prepare(`
          UPDATE users SET full_name = ?, email = ?, role = ?, department_id = ?, active = ?,
                           password_hash = COALESCE(?, password_hash)
          WHERE id = ?
        `).run(fullName, email, role, departmentId, active ? 1 : 0, hash, id);
        if (!active || hash) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
        forwardRequestsWithoutHead();
      })();
    } catch (error) {
      rethrowDuplicateEmail(error);
    }
    return get(id);
  }

  function remove(editor, id) {
    get(id);
    if (editor.id === id) throw new ConflictError('You cannot delete your own account.');
    const hasRecords = db.prepare(`
      SELECT 1 FROM leave_requests WHERE user_id = @id UNION SELECT 1 FROM approvals WHERE approver_id = @id
    `).get({ id });
    if (hasRecords) throw new ConflictError('This person has leave records. Deactivate the account instead.');
    db.transaction(() => {
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      forwardRequestsWithoutHead();
    })();
  }

  async function login(email, password) {
    const row = db.prepare('SELECT id, password_hash, active FROM users WHERE email = ?').get(email);
    const matches = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !matches) throw new UnauthorizedError('Wrong email or password.');
    if (!row.active) throw new UnauthorizedError('This account is deactivated. Please contact HR.');
    return startSession(row.id);
  }

  function startSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(hashToken(token), userId, Date.now() + SESSION_MS);
    return { token, user: get(userId) };
  }

  function findBySession(token) {
    return db.prepare(`${SELECT_USER} JOIN sessions s ON s.user_id = u.id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`).get(hashToken(token), Date.now());
  }

  function endSession(token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  return { get, list, create, update, remove, login, startSession, findBySession, endSession, SESSION_MS };
}

module.exports = { createUserService };
