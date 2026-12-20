// Gmail notices. The mail leaves from the office Gmail account through a small Google Apps
// Script (see docs/gmail-apps-script.gs), called over HTTPS. Plain SMTP is not used because
// the free Render plan blocks the SMTP ports.
const { leaveEventUrl } = require('../lib/googleCalendar');

const TIMEOUT_MS = 10_000;

/** Addresses on reserved test domains cannot receive mail, so nothing is sent to them. */
const UNDELIVERABLE = /@([a-z0-9-]+\.)*(example|test|invalid|localhost)$/i;

/** Sends one message through the Apps Script web app. Returns null when Gmail is not set up. */
function createGmailSender({ url, secret, fetchImpl = fetch }) {
  if (!url) return null;
  return async function send({ to, subject, text, html }) {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // Apps Script reads the raw body
      body: JSON.stringify({ secret, to, subject, text, html }),
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = await response.json().catch(() => null);
    if (!response.ok || !answer?.ok) {
      throw new Error(answer?.error || `Gmail answered with status ${response.status}.`);
    }
  };
}

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function longDate(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', {
    timeZone: 'UTC', weekday: 'short', month: 'long', day: 'numeric', year: 'numeric',
  });
}

const STAGES = {
  head: {
    kind: 'head_approved',
    subject: 'Leave approved by your department head',
    heading: 'Your department head approved your leave request.',
    line: 'Your leave request has been approved by your department head. It now goes to HR for the final approval.',
    remarksLabel: 'Head remarks',
    color: '#1a73e8',
  },
  hr: {
    kind: 'leave_approved',
    subject: 'Leave approved',
    heading: 'Your leave request has been accepted.',
    line: 'Your leave request has been accepted by HR. It is now final and on the Liban calendar.',
    remarksLabel: 'HR remarks',
    color: '#137333',
  },
};

/** The message an employee gets when the head approves (step 1) or HR accepts (final). */
function approvedMessage(request, { appUrl, remarks, stage = 'hr', approver = '' }) {
  const words = STAGES[stage];
  const dates = request.start_date === request.end_date
    ? longDate(request.start_date)
    : `${longDate(request.start_date)} to ${longDate(request.end_date)}`;
  const calendarUrl = stage === 'hr' ? leaveEventUrl(request) : '';
  const portal = appUrl ? `${appUrl.replace(/\/$/, '')}/calendar` : '';
  const days = `${request.working_days} working ${request.working_days === 1 ? 'day' : 'days'}`;
  const approvedBy = stage === 'head' ? 'Department head' : 'HR';

  const text = [
    `Hello ${request.full_name},`,
    '',
    words.line,
    '',
    `Leave type: ${request.leave_type}`,
    `Dates: ${dates}`,
    `Charged: ${days}`,
    approver ? `${approvedBy}: ${approver}` : null,
    remarks ? `${words.remarksLabel}: ${remarks}` : null,
    '',
    calendarUrl ? `Add it to your Google Calendar: ${calendarUrl}` : null,
    portal ? `Open the Liban calendar: ${portal}` : null,
    '',
    'This is an automatic message from Liban. Please do not reply.',
  ].filter((line) => line !== null).join('\n');

  const row = (label, value) => `<tr><td style="padding:6px 12px 6px 0;color:#5b6472">${label}</td>`
    + `<td style="padding:6px 0;font-weight:600">${escapeHtml(value)}</td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f9;font-family:Arial,sans-serif;color:#14243b">
<div style="max-width:560px;margin:0 auto;padding:24px">
  <div style="background:#14243b;color:#fff;padding:18px 24px;border-radius:12px 12px 0 0">
    <strong style="letter-spacing:2px">LIBAN CORPORATION</strong>
  </div>
  <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;border:1px solid #dde3ea;border-top:0">
    <p style="margin:0 0 8px">Hello ${escapeHtml(request.full_name)},</p>
    <h1 style="font-size:20px;margin:0 0 8px;color:${words.color}">${words.heading}</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#3c4043">${escapeHtml(words.line)}</p>
    <table style="border-collapse:collapse;font-size:14px;margin-bottom:16px">
      ${row('Leave type', request.leave_type)}
      ${row('Dates', dates)}
      ${row('Charged', days)}
      ${approver ? row(approvedBy, approver) : ''}
      ${remarks ? row(words.remarksLabel, remarks) : ''}
    </table>
    ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" style="display:inline-block;background:#1a73e8;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600">Add to Google Calendar</a>` : ''}
    ${portal ? `<a href="${escapeHtml(portal)}" style="display:inline-block;margin-left:8px;color:#1a73e8;padding:10px 4px">Open Liban calendar</a>` : ''}
    <p style="font-size:12px;color:#5b6472;margin:24px 0 0">This is an automatic message from Liban. Please do not reply.</p>
  </div>
</div></body></html>`;

  return {
    to: request.email,
    subject: `${words.subject}: ${request.leave_type}, ${dates}`,
    text,
    html,
  };
}

/**
 * Keeps a record of every notice in the `notifications` table, so HR can see whether it went out.
 * A failed email never undoes an approval.
 */
function createNotificationService({ db, send, appUrl, now = () => new Date() }) {
  function record(requestId, kind, to, status, detail = '') {
    db.prepare(`
      INSERT INTO notifications (request_id, kind, recipient, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)
    `).run(requestId, kind, to, status, detail, now().toISOString());
    return { channel: 'gmail', kind, to, status, detail };
  }

  /** stage: 'head' when the department head approves, 'hr' when HR gives the final approval. */
  async function leaveApproved(request, { remarks = '', stage = 'hr', approver = '' } = {}) {
    const { kind } = STAGES[stage];
    const message = approvedMessage(request, { appUrl, remarks, stage, approver });
    if (!send) return record(request.id, kind, message.to, 'not_configured', 'Gmail is not set up on this server.');
    if (UNDELIVERABLE.test(message.to)) {
      return record(request.id, kind, message.to, 'skipped', 'This is a sample address that cannot receive mail.');
    }
    try {
      await send(message);
      return record(request.id, kind, message.to, 'sent');
    } catch (error) {
      console.warn(`Gmail notice for request ${request.id} failed: ${error.message}`);
      return record(request.id, kind, message.to, 'failed', error.message.slice(0, 300));
    }
  }

  function latestFor(requestId) {
    return db.prepare(`
      SELECT kind, recipient AS "to", status, detail, created_at FROM notifications WHERE request_id = ? ORDER BY id DESC LIMIT 1
    `).get(requestId) ?? null;
  }

  return { leaveApproved, latestFor };
}

module.exports = { createGmailSender, createNotificationService, approvedMessage, UNDELIVERABLE };
