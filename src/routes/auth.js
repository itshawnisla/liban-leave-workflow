
const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const v = require('../lib/validate');
const { COOKIE, requireLogin } = require('../middleware/auth');

function authRoutes({ users, loginLimit = 20 }) {
  const router = Router();

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: loginLimit,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many failed attempts. Please wait 15 minutes.',
    },
  });

  function cookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    };
  }

  function sendSession(res, status, session) {
    if (!session || !session.token || !session.user) {
      throw new Error('Invalid session response.');
    }

    res.cookie(COOKIE, session.token, {
      ...cookieOptions(),
      maxAge: users.SESSION_MS,
    });

    return res.status(status).json(session.user);
  }

  // Employee registration
  router.post('/register', limiter, async (req, res, next) => {
    try {
      const user = await users.create({
        fullName: v.text(req.body.full_name, 'Full name', {
          min: 2,
          max: 100,
        }),
        email: v.email(req.body.email),
        password: v.password(req.body.password),
        departmentId: v.id(req.body.department_id, 'Department'),
        role: 'employee',
      });

      return sendSession(res, 201, users.startSession(user.id));
    } catch (error) {
      next(error);
    }
  });

  // Login
  router.post('/login', limiter, async (req, res, next) => {
    try {
      const email = v.email(req.body.email);
      const password = v.text(req.body.password, 'Password');

      const session = await users.login(email, password);

      return sendSession(res, 200, session);
    } catch (error) {
      next(error);
    }
  });

  // Logout
  router.post('/logout', (req, res, next) => {
    try {
      if (req.token) {
        users.endSession(req.token);
      }

      return res.clearCookie(COOKIE, cookieOptions())
        .status(204)
        .end();
    } catch (error) {
      next(error);
    }
  });

  // Current logged-in user
  router.get('/me', requireLogin, (req, res) => {
    return res.json(req.user);
  });

  return router;
}

module.exports = authRoutes;
