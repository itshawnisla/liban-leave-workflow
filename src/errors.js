/** An error the user should see. `status` becomes the HTTP status code. */
class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
  }
}

class ValidationError extends AppError {
  constructor(message) { super(400, message); }
}
class UnauthorizedError extends AppError {
  constructor(message = 'Please log in first.') { super(401, message); }
}
class ForbiddenError extends AppError {
  constructor(message = 'Your role is not allowed to do this.') { super(403, message); }
}
class NotFoundError extends AppError {
  constructor(message = 'Not found.') { super(404, message); }
}
class ConflictError extends AppError {
  constructor(message) { super(409, message); }
}

module.exports = { AppError, ValidationError, UnauthorizedError, ForbiddenError, NotFoundError, ConflictError };
