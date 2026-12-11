const v = require('../src/lib/validate');
const { ValidationError } = require('../src/errors');

describe('text', () => {
  test('trims spaces', () => expect(v.text('  Ana  ', 'Name')).toBe('Ana'));
  test('refuses an empty value', () => expect(() => v.text('   ', 'Name')).toThrow('Name is required.'));
  test('refuses a value that is too long', () => {
    expect(() => v.text('a'.repeat(201), 'Name')).toThrow(ValidationError);
  });
});

describe('email', () => {
  test('makes it lowercase', () => expect(v.email('Ana@Liban.Example')).toBe('ana@liban.example'));
  test('refuses an address without @', () => expect(() => v.email('ana.liban')).toThrow('Enter a valid email address.'));
});

describe('password', () => {
  test('accepts exactly 8 characters', () => expect(v.password('12345678')).toBe('12345678'));
  test('refuses 7 characters', () => expect(() => v.password('1234567')).toThrow(ValidationError));
  test('refuses more than 72 bytes', () => expect(() => v.password('a'.repeat(73))).toThrow(ValidationError));
});

describe('integer and id', () => {
  test('accepts a number written as text', () => expect(v.integer('5', 'Days', { min: 0, max: 30 })).toBe(5));
  test('refuses a decimal', () => expect(() => v.integer('2.5', 'Days', { min: 0, max: 30 })).toThrow(ValidationError));
  test('refuses an id of zero', () => expect(() => v.id('0')).toThrow('ID is not valid.'));
});

describe('paging', () => {
  test('uses page 1 and 20 items when nothing is given', () => expect(v.paging({})).toEqual({ limit: 20, offset: 0 }));
  test('page 3 with 10 items skips 20', () => expect(v.paging({ page: '3', limit: '10' })).toEqual({ limit: 10, offset: 20 }));
});
