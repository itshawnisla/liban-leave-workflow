const { AppError, ValidationError, UnauthorizedError, ForbiddenError, NotFoundError, ConflictError } = require('../src/errors');
const { errorHandler } = require('../src/middleware/errors');

/** A fake Express response that remembers the status and the JSON body. */
function fakeResponse() {
  return {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

describe('custom error classes', () => {
  test.each([
    [ValidationError, 400],
    [UnauthorizedError, 401],
    [ForbiddenError, 403],
    [NotFoundError, 404],
    [ConflictError, 409],
  ])('%p has status %i and is an AppError', (ErrorClass, status) => {
    const error = new ErrorClass('test');
    expect(error).toBeInstanceOf(AppError);
    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(status);
    expect(error.name).toBe(ErrorClass.name);
  });

  test('UnauthorizedError has a default message', () => {
    expect(new UnauthorizedError().message).toBe('Please log in first.');
  });
});

describe('errorHandler', () => {
  test('turns an AppError into its status and { error }', () => {
    const res = fakeResponse();
    errorHandler(new ConflictError('Not enough balance.'), {}, res, () => {});
    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: 'Not enough balance.' });
  });

  test('hides the details of an unexpected error behind a 500', () => {
    const res = fakeResponse();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    errorHandler(new Error('database password is abc'), {}, res, () => {});
    expect(res.statusCode).toBe(500);
    expect(res.body.error).not.toContain('password');
    console.error.mockRestore();
  });
});
