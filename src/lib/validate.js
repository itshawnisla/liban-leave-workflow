const { ValidationError } = require('../errors');
const { isValidDate } = require('./dates');

/** Returns the trimmed text, or throws when it is missing or too long. */
function text(value, label, { min = 1, max = 200 } = {}) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (clean.length < min) {
    throw new ValidationError(min === 1 ? `${label} is required.` : `${label} must have at least ${min} characters.`);
  }
  if (clean.length > max) throw new ValidationError(`${label} must have at most ${max} characters.`);
  return clean;
}

function integer(value, label, { min, max }) {
  const isNumeric = typeof value === 'number' || (typeof value === 'string' && /^-?\d+$/.test(value.trim()));
  const number = isNumeric ? Number(value) : NaN;
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new ValidationError(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return number;
}

function id(value, label = 'ID') {
  const number = /^\d+$/.test(String(value ?? '')) ? Number(value) : 0;
  if (!Number.isSafeInteger(number) || number < 1) throw new ValidationError(`${label} is not valid.`);
  return number;
}

function email(value) {
  const clean = text(value, 'Email').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new ValidationError('Enter a valid email address.');
  return clean;
}

function password(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw new ValidationError('Password must have at least 8 characters.');
  }
  // bcrypt ignores everything after 72 bytes.
  if (Buffer.byteLength(value) > 72) throw new ValidationError('Password must have at most 72 characters.');
  return value;
}

function date(value, label) {
  if (!isValidDate(value)) throw new ValidationError(`${label} must be a real date (YYYY-MM-DD).`);
  return value;
}

function oneOf(value, options, label) {
  if (!options.includes(value)) throw new ValidationError(`${label} must be one of: ${options.join(', ')}.`);
  return value;
}

function year(value, fallback) {
  return value === undefined || value === '' ? fallback : integer(value, 'Year', { min: 2000, max: 2100 });
}

function paging(query) {
  const limit = query.limit === undefined ? 20 : integer(query.limit, 'Limit', { min: 1, max: 100 });
  const page = query.page === undefined ? 1 : integer(query.page, 'Page', { min: 1, max: 100000 });
  return { limit, offset: (page - 1) * limit };
}

module.exports = { text, integer, id, email, password, date, oneOf, year, paging };
