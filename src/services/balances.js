const { computeAvailable } = require('../lib/leaveRules');
const { NotFoundError } = require('../errors');

function createBalanceService({ db }) {
  /**
   * One row per person and leave type. Used and pending days are added up from
   * the requests every time, so a balance can never disagree with the records.
   */
  function list({ year, userId = null, departmentId = null }) {
    const rows = db.prepare(`
      SELECT u.id AS user_id, u.full_name, d.name AS department,
             t.id AS leave_type_id, t.code, t.name AS leave_type,
             COALESCE(c.days, t.default_days) AS credits,
             COALESCE(SUM(CASE WHEN r.status = 'approved' THEN r.working_days END), 0) AS used,
             COALESCE(SUM(CASE WHEN r.status IN ('pending_head', 'pending_hr') THEN r.working_days END), 0) AS pending
      FROM users u
      JOIN departments d ON d.id = u.department_id
      CROSS JOIN leave_types t
      LEFT JOIN leave_credits c ON c.user_id = u.id AND c.leave_type_id = t.id AND c.year = @year
      LEFT JOIN leave_requests r ON r.user_id = u.id AND r.leave_type_id = t.id
                                AND r.start_date BETWEEN @year || '-01-01' AND @year || '-12-31'
      WHERE (@userId IS NULL OR u.id = @userId)
        AND (@departmentId IS NULL OR u.department_id = @departmentId)
        AND (@userId IS NOT NULL OR u.active = 1)
      GROUP BY u.id, t.id
      ORDER BY d.name, u.full_name, u.id, t.id
    `).all({ year: String(year), userId, departmentId });
    return rows.map((row) => ({ ...row, available: computeAvailable(row) }));
  }

  function forType(userId, leaveTypeId, year) {
    return list({ year, userId }).find((row) => row.leave_type_id === leaveTypeId);
  }

  function setCredits({ userId, leaveTypeId, year, days }) {
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId)) throw new NotFoundError('User not found.');
    if (!db.prepare('SELECT 1 FROM leave_types WHERE id = ?').get(leaveTypeId)) {
      throw new NotFoundError('Leave type not found.');
    }
    db.prepare(`
      INSERT INTO leave_credits (user_id, leave_type_id, year, days) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, leave_type_id, year) DO UPDATE SET days = excluded.days
    `).run(userId, leaveTypeId, year, days);
    return forType(userId, leaveTypeId, year);
  }

  return { list, forType, setCredits };
}

module.exports = { createBalanceService };
