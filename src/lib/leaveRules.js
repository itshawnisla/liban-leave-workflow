// The rules of the leave form. These functions do not touch the database,
// so each rule can be tested on its own.
const { ValidationError, ConflictError, ForbiddenError } = require('../errors');
const { daysBetween } = require('./dates');

const plural = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

const PENDING = ['pending_head', 'pending_hr'];

/** Checks the dates against the rules of the leave type. */
function checkDates({ start, end, today, type }) {
  if (end < start) throw new ValidationError('End date must be on or after the start date.');
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    throw new ValidationError('A request must stay within one year. File a separate request for January.');
  }
  if (Number(start.slice(0, 4)) > Number(today.slice(0, 4)) + 1) {
    throw new ValidationError('You can file leave only up to the end of next year.');
  }

  const daysAhead = daysBetween(today, start);
  if (daysAhead < 0 && type.backdate_days === 0) {
    throw new ValidationError(`${type.name} cannot start in the past.`);
  }
  if (daysAhead < -type.backdate_days) {
    throw new ValidationError(`${type.name} must be filed within ${plural(type.backdate_days)} after it starts.`);
  }
  if (daysAhead >= 0 && daysAhead < type.notice_days) {
    throw new ValidationError(`${type.name} must be filed at least ${plural(type.notice_days)} before it starts.`);
  }
}

/** Available days = credits - approved days - days still waiting for approval. */
function computeAvailable({ credits, used, pending }) {
  return credits - used - pending;
}

function checkBalance(days, available, typeName) {
  if (days > available) {
    throw new ConflictError(
      `Not enough balance: this request needs ${plural(days)} of ${typeName}, but only ${Math.max(available, 0)} can be used.`
    );
  }
}

/**
 * The approval chain. Returns the step this approver signs, or throws.
 * Nobody signs their own request, whatever their role is.
 */
function stepFor(approver, request) {
  if (!PENDING.includes(request.status)) {
    throw new ConflictError(`This request is already ${request.status}.`);
  }
  if (approver.id === request.user_id) throw new ForbiddenError('You cannot decide on your own request.');

  if (request.status === 'pending_head') {
    if (approver.role === 'head' && approver.department_id === request.department_id) return 'head';
    throw new ForbiddenError('This request is waiting for the department head.');
  }
  if (approver.role === 'hr') return 'hr';
  throw new ForbiddenError('This request is waiting for HR.');
}

function canDecide(approver, request) {
  try {
    stepFor(approver, request);
    return true;
  } catch {
    return false;
  }
}

function nextStatus(step, decision) {
  if (decision === 'rejected') return 'rejected';
  return step === 'head' ? 'pending_hr' : 'approved';
}

module.exports = { PENDING, checkDates, computeAvailable, checkBalance, stepFor, canDecide, nextStatus };
