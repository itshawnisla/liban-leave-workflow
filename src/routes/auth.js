const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const v = require('../lib/validate');
const { COOKIE, requireLogin } = require('../middleware/auth');

function authRoutes({ users, loginLimit = 20 }) {
  const router = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: loginLimit,
    skipSuccessfulRequests: true, // a whole office may log in from one IP address
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many failed attempts. Please wait 15 minutes.' },
  });

  function cookieOptions() {
    return { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' };
  }

  function sendSession(res, status, { token, user }) {
    res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: users.SESSION_MS });
    res.status(status).json(user);
  }

  // Anyone can register, but only as an employee. HR gives the other roles.
  router.post('/register', limiter, async (req, res) => {
    const user = await users.create({
      fullName: v.text(req.body.full_name, 'Full name', { min: 2, max: 100 }),
      email: v.email(req.body.email),
      password: v.password(req.body.password),
      departmentId: v.id(req.body.department_id, 'Department'),
      role: 'employee',
    });
    sendSession(res, 201, users.startSession(user.id));
  });

  router.post('/login', limiter, async (req, res) => {
    const email = v.email(req.body.email);
    const password = v.text(req.body.password, 'Password') && req.body.password; // spaces are kept
    sendSession(res, 200, await users.login(email, password));
  });

  router.post('/logout', (req, res) => {
    if (req.token) users.endSession(req.token);
    res.clearCookie(COOKIE, cookieOptions()).status(204).end();
  });

  router.get('/me', requireLogin, (req, res) => res.json(req.user));

  return router;
}

module.exports = authRoutes;
