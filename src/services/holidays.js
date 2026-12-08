// External API: Nager.Date (https://date.nager.at), free and without a key.
// Version 4 is used because version 3 ends on 31 January 2027.
const DEFAULT_URL = 'https://date.nager.at/api/v4/Holidays';
const TIMEOUT_MS = 5000;
const CACHE_MS = 30 * 24 * 60 * 60 * 1000; // ask the API again after 30 days
const RETRY_MS = 60 * 1000; // after a failure, wait a minute before trying again

// Used only when the API is down and the year was never cached.
// Movable holidays (Holy Week, Eid) are not in this list.
const FIXED_HOLIDAYS = [
  ['01-01', "New Year's Day"], ['04-09', 'Day of Valor'], ['05-01', 'Labour Day'],
  ['06-12', 'Independence Day'], ['08-21', 'Ninoy Aquino Day'], ['11-01', "All Saints' Day"],
  ['11-30', 'Bonifacio Day'], ['12-08', 'Immaculate Conception'], ['12-25', 'Christmas Day'],
  ['12-30', 'Rizal Day'], ['12-31', "New Year's Eve"],
];

function createHolidayService({ db, fetchImpl = fetch, baseUrl = DEFAULT_URL, now = Date.now }) {
  const failedAt = new Map(); // year -> time of the last failure

  function readCache(year) {
    return db.prepare('SELECT date, name FROM holidays WHERE date LIKE ? ORDER BY date').all(`${year}-%`);
  }

  const saveCache = db.transaction((year, holidays) => {
    db.prepare('DELETE FROM holidays WHERE date LIKE ?').run(`${year}-%`);
    const insert = db.prepare('INSERT OR IGNORE INTO holidays (date, name) VALUES (?, ?)');
    for (const holiday of holidays) insert.run(holiday.date, holiday.name);
    db.prepare('INSERT OR REPLACE INTO holiday_fetches (year, fetched_at) VALUES (?, ?)').run(year, now());
  });

  async function fetchFromApi(year) {
    const response = await fetchImpl(`${baseUrl}/PH/${year}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Holiday API answered ${response.status}`);
    const body = await response.json();
    if (!Array.isArray(body) || body.length === 0) throw new Error('Holiday API sent no holidays');
    return body
      .filter((h) => h.nationalHoliday && h.holidayTypes.includes('Public') && h.date.startsWith(`${year}-`))
      .map((h) => ({ date: h.date, name: h.name }));
  }

  /**
   * Never throws: a dead API must not stop anyone from filing leave.
   * source: 'api' | 'cache' | 'fallback'
   */
  async function getHolidays(year) {
    const fetched = db.prepare('SELECT fetched_at FROM holiday_fetches WHERE year = ?').get(year);
    if (fetched && now() - fetched.fetched_at < CACHE_MS) {
      return { source: 'cache', holidays: readCache(year) };
    }

    const recentlyFailed = failedAt.has(year) && now() - failedAt.get(year) < RETRY_MS;
    if (!recentlyFailed) {
      try {
        saveCache(year, await fetchFromApi(year));
        failedAt.delete(year);
        return { source: 'api', holidays: readCache(year) };
      } catch (error) {
        failedAt.set(year, now());
        console.warn(`Holiday API failed for ${year}: ${error.message}`);
      }
    }

    if (fetched) return { source: 'cache', holidays: readCache(year) }; // old, but complete
    return {
      source: 'fallback',
      holidays: FIXED_HOLIDAYS.map(([day, name]) => ({ date: `${year}-${day}`, name })),
    };
  }

  return { getHolidays };
}

module.exports = { createHolidayService };
