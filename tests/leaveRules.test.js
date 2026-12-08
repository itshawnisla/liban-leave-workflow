const rules = require('../src/lib/leaveRules');
const { ValidationError, ConflictError, ForbiddenError } = require('../src/errors');

const today = '2026-12-01';
const VL = { name: 'Vacation leave', notice_days: 5, backdate_days: 0 };
const SL = { name: 'Sick leave', notice_days: 0, backdate_days: 30 };
const check = (type, start, end = start) => () => rules.checkDates({ type, start, end, today });

describe('checkDates', () => {
  test('vacation leave needs 5 days of notice', () => {
    expect(check(VL, '2026-12-06')).not.toThrow(); // exactly 5 days
    expect(check(VL, '2026-12-05')).toThrow(ValidationError); // 4 days
  });
  test('vacation leave cannot start in the past', () => {
    expect(check(VL, '2026-11-30')).toThrow('cannot start in the past');
  });
  test('sick leave can be filed up to 30 days late', () => {
    expect(check(SL, '2026-11-01')).not.toThrow(); // exactly 30 days
    expect(check(SL, '2026-10-31')).toThrow('within 30 days');
  });
  test('the end cannot be before the start', () => {
    expect(check(SL, '2026-12-10', '2026-12-09')).toThrow('End date');
  });
  test('a request cannot cross into another year or go beyond next year', () => {
    expect(check(VL, '2026-12-28', '2027-01-04')).toThrow('within one year');
    expect(check(VL, '2027-12-31')).not.toThrow();
    expect(check(VL, '2028-01-03')).toThrow('next year');
  });
});

describe('balance', () => {
  test('pending days are already reserved', () => {
    expect(rules.computeAvailable({ credits: 15, used: 4, pending: 3 })).toBe(8);
  });
  test('using exactly the last day is allowed, one more is not', () => {
    expect(() => rules.checkBalance(8, 8, 'Vacation leave')).not.toThrow();
    expect(() => rules.checkBalance(9, 8, 'Vacation leave')).toThrow(ConflictError);
  });
});

describe('approval chain', () => {
  const head = { id: 1, role: 'head', department_id: 10 };
  const otherHead = { id: 2, role: 'head', department_id: 20 };
  const hr = { id: 3, role: 'hr', department_id: 30 };
  const atHead = { user_id: 9, department_id: 10, status: 'pending_head' };
  const atHr = { ...atHead, status: 'pending_hr' };

  test('the department head signs first, then HR', () => {
    expect(rules.stepFor(head, atHead)).toBe('head');
    expect(rules.nextStatus('head', 'approved')).toBe('pending_hr');
    expect(rules.stepFor(hr, atHr)).toBe('hr');
    expect(rules.nextStatus('hr', 'approved')).toBe('approved');
  });
  test('a rejection at any step ends the request', () => {
    expect(rules.nextStatus('head', 'rejected')).toBe('rejected');
    expect(rules.nextStatus('hr', 'rejected')).toBe('rejected');
  });
  test('nobody can skip a step or sign for another department', () => {
    expect(() => rules.stepFor(hr, atHead)).toThrow(ForbiddenError);
    expect(() => rules.stepFor(otherHead, atHead)).toThrow(ForbiddenError);
    expect(() => rules.stepFor(head, atHr)).toThrow(ForbiddenError);
  });
  test('nobody signs their own request', () => {
    expect(() => rules.stepFor(hr, { ...atHr, user_id: hr.id })).toThrow('your own');
    expect(rules.canDecide(hr, { ...atHr, user_id: hr.id })).toBe(false);
  });
  test.each(['approved', 'rejected', 'cancelled'])('a request that is %s is closed', (status) => {
    expect(() => rules.stepFor(hr, { ...atHr, status })).toThrow(ConflictError);
  });
});
