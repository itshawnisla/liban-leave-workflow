const { isValidDate, addDays, daysBetween, isWeekend, countWorkingDays, todayInManila } = require('../src/lib/dates');

describe('isValidDate', () => {
  test.each(['2026-12-08', '2028-02-29'])('accepts %s', (value) => expect(isValidDate(value)).toBe(true));
  test.each(['2026-02-30', '2027-02-29', '2026-13-01', '12/08/2026', '2026-1-5', '', null, undefined, 20261208])(
    'rejects %s', (value) => expect(isValidDate(value)).toBe(false));
});

describe('addDays and daysBetween', () => {
  test('cross the end of a month, a leap day and a year', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  test('count forward, backward and zero', () => {
    expect(daysBetween('2026-12-01', '2026-12-08')).toBe(7);
    expect(daysBetween('2026-12-08', '2026-12-01')).toBe(-7);
    expect(daysBetween('2026-12-08', '2026-12-08')).toBe(0);
  });
});

describe('countWorkingDays', () => {
  test('counts both the first and the last day', () => {
    expect(countWorkingDays('2026-12-14', '2026-12-16')).toBe(3);
    expect(countWorkingDays('2026-12-14', '2026-12-14')).toBe(1);
  });
  test('skips weekends', () => {
    expect(isWeekend('2026-12-12')).toBe(true);
    expect(isWeekend('2026-12-14')).toBe(false);
    expect(countWorkingDays('2026-12-11', '2026-12-14')).toBe(2);
  });
  test('skips holidays, and does not subtract a weekend holiday twice', () => {
    const holidays = new Set(['2026-12-08', '2026-12-12']);
    expect(countWorkingDays('2026-12-07', '2026-12-13', holidays)).toBe(4);
  });
  test('gives zero for a weekend', () => expect(countWorkingDays('2026-12-12', '2026-12-13')).toBe(0));
});

test('todayInManila is already the next day when it is 5 PM in UTC', () => {
  expect(todayInManila(new Date('2026-12-07T17:00:00Z'))).toBe('2026-12-08');
  expect(todayInManila(new Date('2026-12-07T15:59:59Z'))).toBe('2026-12-07');
});
