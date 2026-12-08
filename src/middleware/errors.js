const { AppError, NotFoundError } = require('../errors');

function apiNotFound(req, res, next) {
  next(new NotFoundError('There is no such API endpoint.'));
}

/**
 * Every API error leaves the server in the same shape: { "error": "message" }.
 * Express recognizes an error handler by its four parameters, so `next` must stay.
 */
function errorHandler(error, req, res, next) {
  if (error instanceof AppError) return res.status(error.status).json({ error: error.message });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' });
  if (error instanceof URIError) return res.status(400).json({ error: 'The address is not valid.' });
  console.error(error);
  return res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}

module.exports = { apiNotFound, errorHandler };
