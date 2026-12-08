const { UnauthorizedError, ForbiddenError } = require('../errors');

const COOKIE = 'liban_session';

function readToken(req) {
  const match = (req.headers.cookie ?? '').match(/(?:^|;\s*)liban_session=([a-f0-9]{64})(?:;|$)/);
  return match ? match[1] : null;
}

/** Puts the logged-in person in req.user, or leaves it undefined. */
function loadUser(users) {
  return (req, res, next) => {
    req.token = readToken(req);
    if (req.token) req.user = users.findBySession(req.token);
    next();
  };
}

function requireLogin(req, res, next) {
  next(req.user ? undefined : new UnauthorizedError());
}

/** requireRole('hr') or requireRole('head', 'hr') */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new UnauthorizedError());
    return next(roles.includes(req.user.role) ? undefined : new ForbiddenError());
  };
}

module.exports = { COOKIE, loadUser, requireLogin, requireRole };
