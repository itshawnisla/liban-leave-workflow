function createReportService({ db, balances }) {
  /** Balance and usage of every active person, with totals per leave type and per month. */
  function usage({ year, departmentId = null }) {
    const people = new Map();
    const byType = new Map();

    for (const row of balances.list({ year, departmentId })) {
      const { user_id, full_name, department, code, leave_type, credits, used, pending, available } = row;
      if (!people.has(user_id)) people.set(user_id, { user_id, full_name, department, balances: {}, total_used: 0 });
      const person = people.get(user_id);
      person.balances[code] = { credits, used, pending, available };
      person.total_used += used;

      const total = byType.get(code) ?? { code, leave_type, credits: 0, used: 0, pending: 0 };
      total.credits += credits;
      total.used += used;
      total.pending += pending;
      byType.set(code, total);
    }

    const monthRows = db.prepare(`
      SELECT CAST(substr(r.start_date, 6, 2) AS INTEGER) AS month, SUM(r.working_days) AS days
      FROM leave_requests r JOIN users u ON u.id = r.user_id
      WHERE r.status = 'approved' AND u.active = 1 AND r.start_date LIKE @year
        AND (@departmentId IS NULL OR u.department_id = @departmentId)
      GROUP BY month
    `).all({ year: `${year}-%`, departmentId });
    const byMonth = Array(12).fill(0);
    for (const { month, days } of monthRows) byMonth[month - 1] = days;

    return { year, by_type: [...byType.values()], by_month: byMonth, people: [...people.values()] };
  }

  /** Quotes a cell. A leading = + - @ gets an apostrophe so Excel will not run it as a formula. */
  function csvCell(value) {
    const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
    return `"${text.replaceAll('"', '""')}"`;
  }

  function usageCsv(options) {
    const header = ['Employee', 'Department', 'Leave type', 'Credits', 'Used', 'Pending', 'Available'];
    const rows = balances.list(options).map((r) => [
      r.full_name, r.department, r.leave_type, r.credits, r.used, r.pending, r.available,
    ]);
    // The byte order mark makes Excel read names such as Niño correctly.
    return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }

  return { usage, usageCsv };
}

module.exports = { createReportService };
