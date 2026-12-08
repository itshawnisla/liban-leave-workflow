// The real API is never called: every test gives the service a fake fetch.
const { openDatabase } = require('../src/db');
const { createHolidayService } = require('../src/services/holidays');
const { fakeHolidayFetch } = require('./helpers');

const DAY = 24 * 60 * 60 * 1000;
let db;
let time;
const make = (fetchImpl) => createHolidayService({ db, fetchImpl, now: () => time });

beforeEach(() => {
  db = openDatabase(':memory:');
  time = 1_000_000;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test('asks the API once, then reads the cache', async () => {
  const fetchImpl = fakeHolidayFetch();
  const service = make(fetchImpl);
  const first = await service.getHolidays(2026);
  const second = await service.getHolidays(2026);

  expect(first.source).toBe('api');
  expect(first.holidays).toContainEqual({ date: '2026-12-08', name: 'Immaculate Conception' });
  expect(second).toEqual({ source: 'cache', holidays: first.holidays });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(fetchImpl.mock.calls[0][0]).toMatch(/\/v4\/Holidays\/PH\/2026$/);
  expect(fetchImpl.mock.calls[0][1].signal).toBeDefined(); // has a timeout
});

test('asks again after 30 days, and keeps the old list when that fails', async () => {
  await make(fakeHolidayFetch()).getHolidays(2026);
  time += 31 * DAY;
  const broken = jest.fn().mockRejectedValue(new Error('offline'));
  const result = await make(broken).getHolidays(2026);
  expect(broken).toHaveBeenCalledTimes(1);
  expect(result.source).toBe('cache');
  expect(result.holidays).toHaveLength(2);
});

test.each([
  ['the network is down', () => Promise.reject(new TypeError('fetch failed'))],
  ['the request times out', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
  ['the API answers 500', async () => ({ ok: false, status: 500 })],
  ['the answer is not a list', async () => ({ ok: true, json: async () => ({ message: 'moved' }) })],
])('uses the built-in list when %s', async (_, answer) => {
  const result = await make(jest.fn(answer)).getHolidays(2026);
  expect(result.source).toBe('fallback');
  expect(result.holidays.map((h) => h.date)).toContain('2026-12-25');
});

test('waits one minute before it tries a failed API again', async () => {
  const fetchImpl = jest.fn().mockRejectedValue(new Error('offline'));
  const service = make(fetchImpl);
  await service.getHolidays(2026);
  await service.getHolidays(2026);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  time += 61_000;
  await service.getHolidays(2026);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

test('ignores days that are not national public holidays', async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => [
      { date: '2026-12-25', name: 'Christmas Day', nationalHoliday: true, holidayTypes: ['Public'] },
      { date: '2026-12-26', name: 'Local feast', nationalHoliday: false, holidayTypes: ['Public'] },
      { date: '2026-12-27', name: 'Observance', nationalHoliday: true, holidayTypes: ['Observance'] },
    ],
  });
  const { holidays } = await make(fetchImpl).getHolidays(2026);
  expect(holidays).toEqual([{ date: '2026-12-25', name: 'Christmas Day' }]);
});
