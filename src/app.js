const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const { todayInManila } = require('./lib/dates');
const { createHolidayService } = require('./services/holidays');
const { createBalanceService } = require('./services/balances');
const { createLeaveService } = require('./services/leaves');
const { createUserService } = require('./services/users');
const { createReportService } = require('./services/reports');
const { loadUser } = require('./middleware/auth');
const { apiNotFound, errorHandler } = require('./middleware/errors');
const authRoutes = require('./routes/auth');
const leaveRoutes = require('./routes/leaves');
const userRoutes = require('./routes/users');
const recordRoutes = require('./routes/records');

const ROOT = path.join(__dirname, '..');

/** Tests pass their own database, date and fetch; server.js uses the real ones. */
function createApp({ db, today = todayInManila, fetchImpl, holidayUrl, loginLimit }) {
  const holidays = createHolidayService({ db, fetchImpl, baseUrl: holidayUrl });
  const balances = createBalanceService({ db });
  const leaves = createLeaveService({ db, holidays, balances, today });
  const users = createUserService({ db });
  const reports = createReportService({ db, balances });
  const services = { db, today, holidays, balances, leaves, users, reports, loginLimit };

  const app = express();
  app.set('trust proxy', 1); // Render puts one proxy in front of the app
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        // Off on localhost, where there is no HTTPS to upgrade to.
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
  }));

  app.use('/api', express.json({ limit: '20kb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store'); // leave records must not stay in a shared browser
    req.body ??= {};
    next();
  });
  app.use('/api', loadUser(users));
  app.use('/api/auth', authRoutes(services));
  app.use('/api/leaves', leaveRoutes(services));
  app.use('/api/users', userRoutes(services));
  app.use('/api', recordRoutes(services));
  app.use('/api', apiNotFound);

  app.get('/architecture', (req, res) => res.sendFile(path.join(ROOT, 'docs', 'architecture.html')));
  app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
  app.use((req, res) => res.status(404).sendFile(path.join(ROOT, 'public', '404.html')));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
