# Liban: Employee Leave Request and Approval Workflow

Liban is an online leave form that counts working days, checks the leave balance, and sends each request to the department head and then to HR.

**Live URL:** https://liban-leave-workflow.onrender.com (free plan: the first visit after a quiet spell can take about a minute to wake up)

## 1. Problem, objectives and users

**Problem.** Offices process leave forms on paper, so approvals are slow and leave balances are often computed wrongly.

**Objectives**

- File a leave with a type and dates in one form.
- Compute working days and balances on the server, never by hand.
- Send every request through the same chain: department head, then HR.
- Show approved leaves on a calendar that works like Google Calendar and can be added to it, and balances and usage in a report.
- Tell the employee by Gmail as soon as HR accepts the leave.

**Users:** employees, department heads, HR staff.

## 2. Features

| Feature | Who |
|---|---|
| Register, log in, file, edit, delete and cancel leave | Everyone |
| See the days to be charged before filing (weekends and holidays are free) | Everyone |
| Balance per leave type and year: credits, used, waiting, available | Everyone |
| Approve or reject with remarks, in order: head, then HR | Heads, HR |
| Calendar of approved leaves and Philippine holidays, with Google Calendar features (below) | Everyone (own office), HR (all) |
| Gmail notice to the employee when HR accepts the leave, with an "Add to Google Calendar" button | Employee gets it; HR sees if it was sent |
| Balance and usage report with CSV download | Heads (own office), HR (all) |
| Add, edit, deactivate and delete people; set leave credits | HR |

| | |
|---|---|
| ![My leave](docs/screenshots/my-leave.png) | ![Approvals](docs/screenshots/approvals.png) |
| ![Calendar](docs/screenshots/calendar.png) | ![Reports](docs/screenshots/reports.png) |

**Google Calendar features (revision)**

| Feature | Where |
|---|---|
| Month, Week and Schedule views; Today, previous and next buttons | Calendar page |
| Google Calendar keyboard shortcuts: `T` today, `J`/`N` next, `K`/`P` previous, `M` month, `W` week, `A` schedule | Calendar page |
| Click a leave or holiday to see its details | Calendar page |
| **Add to Google Calendar** for one leave or holiday (opens Google Calendar with the event filled in) | Calendar page, approved leaves on My Leave, the Gmail notice |
| **Subscribe in Google Calendar**: a private feed (`.ics`) of approved leaves and holidays that Google refreshes by itself, also on the phone | Calendar page, "Add to Google Calendar" and "Copy calendar link" |

Colleagues see "On leave" in the feed, as on the calendar page; only the owner, heads and HR see the leave type.

**Gmail notice (revision).** When HR gives the final approval, the employee gets an email from the office Gmail account with the leave type, the dates, the days charged, HR's remarks and an **Add to Google Calendar** button. The head's approval and rejections send nothing. Every notice is saved in the `notifications` table, and the result shows on the request ("Gmail notice sent to ..."). If Gmail fails, the approval still stands and the failure is shown. Sample accounts (`@liban.example`) cannot receive mail, so they are skipped; register with a real Gmail address to try it. Setup: section 10.

**Leave rules**

| Type | Days a year | When to file |
|---|---|---|
| Vacation | 15 | At least 5 days before |
| Sick | 15 | Up to 30 days after it starts |
| Special privilege | 3 | At least 1 day before |
| Emergency | 5 | Up to 7 days after it starts |
| Solo parent | 0; HR gives credits to those who qualify | At least 5 days before |

These numbers are sample office rules. They are in `src/db.js`.

## 3. Tech stack

| Part | Used |
|---|---|
| Language and runtime | JavaScript, Node.js 22 |
| Framework | Express 5 |
| Database | SQLite (`better-sqlite3`) |
| Frontend | HTML, browser JavaScript modules, Tailwind CSS 4, Public Sans font |
| Tests | Jest and Supertest |
| Hosting | Render (free plan) |

**Installed modules** (check with `npm ls --depth=0`; exact versions are in `package-lock.json`)

| Module | Why |
|---|---|
| express | Web server and routes |
| better-sqlite3 | SQLite database |
| bcryptjs | Hashes passwords |
| helmet | Security headers |
| express-rate-limit | Blocks repeated failed logins |
| jest, supertest (dev) | Tests |
| tailwindcss, @tailwindcss/cli (dev) | Builds the CSS |
| @fontsource-variable/public-sans (dev) | Source of the font file in `public/fonts` |

## 4. System architecture

Full page: [docs/architecture.html](docs/architecture.html), or `/architecture` in the running system.

```mermaid
flowchart TD
  U[Employee, Department head, HR] -->|HTTPS| P[Pages in public/]
  P -->|fetch, JSON, session cookie| M[Middleware: login, role, errors]
  M --> R[Routes: auth, leaves, users, records]
  R --> S[Services: leaves, balances, users, reports, holidays]
  S --> L[Rules: dates.js, leaveRules.js]
  S -->|SQL| D[(SQLite)]
  S -->|HTTPS, 5 s timeout| N[Nager.Date holiday API]
  S -->|HTTPS, 10 s timeout| G[Gmail through Google Apps Script]
  F[Google Calendar] -->|reads the .ics feed| R
```

```
server.js            starts the server
src/app.js           connects middleware, routes and services
src/routes/          reads and checks the input of each endpoint
src/services/        business logic and SQL
src/lib/             date computations, leave rules, validation
src/middleware/      login, roles, error handler
src/schema.sql       tables
scripts/seed.js      sample data
public/              pages, browser JavaScript, CSS
tests/               Jest tests
ai-slop/             the "before" version, never deployed
```

## 5. Workflow

The processing pipeline in the course guide is for ELEC4 only. This is the approval workflow of Liban.

```mermaid
flowchart LR
  A[File leave] --> B{Valid dates, notice, balance, no overlap?}
  B -->|no| X[Error message]
  B -->|yes| C{Is there a head to sign?}
  C -->|yes| D[pending_head]
  C -->|no, or the filer is a head| E[pending_hr]
  D -->|approve| E
  D -->|reject| R[rejected]
  E -->|approve| F[approved]
  E -->|reject| R
  D -->|cancel| K[cancelled]
  E -->|cancel| K
  F -->|cancel before it starts| K
```

## 6. Course topics map

| Topic | File and function |
|---|---|
| Date computations | `src/lib/dates.js`: `countWorkingDays`, `addDays`, `daysBetween`, `todayInManila` |
| Functions | `src/lib/leaveRules.js`: one function per rule |
| Conditionals | `src/lib/leaveRules.js`: `checkDates`, `stepFor`, `nextStatus` |
| Loops, arrays, objects, `Map`, `Set` | `src/lib/dates.js`: `countWorkingDays`; `src/services/reports.js`: `usage` |
| Async operations (`async`/`await`, `fetch`, promises) | `src/services/holidays.js`: `getHolidays`; `src/services/leaves.js`: `file`; `public/js/common.js`: `api` |
| REST API | `src/routes/` |
| Middleware for role checks | `src/middleware/auth.js`: `loadUser`, `requireLogin`, `requireRole` |
| Classes, inheritance, error handling | `src/errors.js`: `AppError` and its subclasses; `src/middleware/errors.js`: `errorHandler` |
| Modules | `require` on the server, `import` in the browser |
| Database | `src/schema.sql`, `src/services/` |
| DOM and events | `public/js/common.js`: `el`, `onSubmit`; `public/js/dashboard.js` |

## 7. RESTful API

All bodies are JSON. Every error looks like `{ "error": "Reason is required." }`. Status codes: 200, 201, 204, 400 (bad input), 401 (not logged in), 403 (wrong role), 404, 409 (conflict, such as not enough balance), 429 (too many failed logins), 500.

| Method | Path | Description | Body or query | Sample response | Role |
|---|---|---|---|---|---|
| GET | `/api/health` | Server check | | `{"status":"ok","today":"2026-12-08"}` | Public |
| GET | `/api/departments` | Department list | | `[{"id":1,"name":"Accounting"}]` | Public |
| POST | `/api/auth/register` | New employee account | `full_name, email, password, department_id` | 201 `{"id":81,"role":"employee",...}` | Public |
| POST | `/api/auth/login` | Log in | `email, password` | `{"id":1,"full_name":"...","role":"head",...}` | Public |
| POST | `/api/auth/logout` | Log out | | 204 | Any |
| GET | `/api/auth/me` | Who is logged in | | same as login | Any |
| GET | `/api/leave-types` | Types and their rules | | `[{"id":1,"code":"VL","default_days":15,...}]` | Any |
| GET | `/api/balances` | My balance | `?year=` | `[{"code":"VL","credits":15,"used":4,"pending":2,"available":9,...}]` | Any |
| GET | `/api/working-days` | Days that will be charged | `?start=&end=` | `{"days":5,"source":"cache","holidays":[...]}` | Any |
| GET | `/api/holidays` | Philippine holidays | `?year=` | `{"source":"cache","holidays":[{"date":"2026-12-25","name":"Christmas Day"}]}` | Any |
| GET | `/api/calendar` | Approved leaves and holidays, each with `google_calendar_url` | `?month=2026-12` | `{"month":"2026-12","holidays":[...],"leaves":[...]}` | Any |
| GET | `/api/calendar/subscription` | My private feed address for Google Calendar | | `{"feed_url":".../feed/1/ab12....ics","google_url":"https://calendar.google.com/calendar/render?cid=webcal..."}` | Any |
| GET | `/api/calendar/feed/:userId/:token.ics` | iCalendar feed that Google Calendar subscribes to | | `text/calendar` | Public; the token is the key |
| GET | `/api/leaves` | List requests | `?scope=mine\|to_decide\|all&status=&year=&page=&limit=` | `{"items":[...],"total":40}` | Any; `to_decide` and `all`: head, HR |
| GET | `/api/leaves/:id` | One request with its signatures | | `{"id":5,"status":"pending_hr","approvals":[...],...}` | Owner, their head, HR |
| POST | `/api/leaves` | File a leave | `leave_type_id, start_date, end_date, reason` | 201 `{"id":161,"working_days":3,"status":"pending_head",...}` | Any |
| PUT | `/api/leaves/:id` | Edit before anyone signs | same as POST | the request | Owner |
| DELETE | `/api/leaves/:id` | Delete before anyone signs | | 204 | Owner |
| POST | `/api/leaves/:id/cancel` | Cancel; the record stays | | the request | Owner |
| POST | `/api/leaves/:id/decisions` | Approve or reject; HR's approval sends the Gmail notice | `decision: approved\|rejected, remarks` | 201 the request, with `email_notice: {"to":"...","status":"sent"}` | Head, HR |
| GET | `/api/users` | List people | `?search=&role=&page=&limit=` | `{"items":[...],"total":80}` | HR |
| GET | `/api/users/:id` | One person | | `{"id":7,"full_name":"...",...}` | HR |
| POST | `/api/users` | Add a person | `full_name, email, password, role, department_id` | 201 the person | HR |
| PUT | `/api/users/:id` | Edit a person | same, plus `active`; blank password keeps the old one | the person | HR |
| DELETE | `/api/users/:id` | Delete a person without records | | 204 | HR |
| GET | `/api/users/:id/balances` | Balance of a person | `?year=` | same as `/api/balances` | HR |
| PUT | `/api/users/:id/credits` | Set credits | `leave_type_id, year, days` | one balance row | HR |
| GET | `/api/reports/usage` | Balance and usage report | `?year=&department_id=` | `{"by_type":[...],"by_month":[...],"people":[...]}` | Head (own office), HR |
| GET | `/api/reports/usage.csv` | The same as CSV | same | file | Head (own office), HR |

## 8. External API

| API | Purpose | Key |
|---|---|---|
| [Nager.Date](https://date.nager.at) v4, `GET /api/v4/Holidays/PH/{year}` | Philippine public holidays, which are not charged to the leave balance and are shown on the calendar | None |

Version 4 is used because version 3 ends on 31 January 2027. The answer is kept in the database for 30 days. The request stops after 5 seconds. If the API fails, the saved list is used; if there is none, a built-in list of fixed holidays is used and the page says so. Code: `src/services/holidays.js`.

| Google Calendar, `calendar.google.com/calendar/render` | "Add to Google Calendar" links (`action=TEMPLATE`) and feed subscription (`cid=webcal://...`) | None |
| Gmail, through a Google Apps Script web app ([docs/gmail-apps-script.gs](docs/gmail-apps-script.gs)) | Sends the "leave accepted" email | A shared secret, set in Render |

Gmail is reached through Apps Script over HTTPS because the free Render plan blocks the SMTP ports. Code: `src/services/notifications.js`, `src/lib/googleCalendar.js`.

**Payments:** none. The system does not collect money.

## 9. Installation and run

Needs Node.js 22 or newer.

```
git clone https://github.com/itshawnisla/liban-leave-workflow.git
cd liban-leave-workflow
npm install
npm ls --depth=0
npm test
npm start
```

Open http://localhost:3000. The sample data is added on the first start.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server and restarts it when a file changes |
| `npm run build` | Builds `public/css/app.css` again; needed after changing classes or styles |
| `npm run seed` | Erases the database and adds the sample data again |
| `npm run test:slop` | Runs the same tests on the AI slop and the engineered version |

## 10. Environment variables

Copy `.env.example` to `.env`. Every variable is optional on localhost.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port of the server |
| `NODE_ENV` | `development` | `production` sends the session cookie over HTTPS only |
| `DATABASE_PATH` | `data/liban.db` | SQLite file |
| `HOLIDAY_API_URL` | `https://date.nager.at/api/v4/Holidays` | Holiday API |
| `APP_URL` | Render sets `RENDER_EXTERNAL_URL` | Address used in the links of the email |
| `CALENDAR_FEED_SECRET` | random on each start; Render generates a fixed one | Keeps Google Calendar subscription links the same after a restart |
| `GMAIL_SCRIPT_URL` | empty: no email | Web app address of the Apps Script |
| `GMAIL_SCRIPT_SECRET` | empty | The `SECRET` written in the Apps Script |

**Gmail notices: setup (about 3 minutes)**

1. Sign in to the Gmail account that will send the notices and open https://script.google.com, then **New project**.
2. Paste [docs/gmail-apps-script.gs](docs/gmail-apps-script.gs) and save.
3. Choose **setup** in the function list and press **Run**. Allow the Gmail permission. The Execution log prints `GMAIL_SCRIPT_SECRET=...`: the script makes this secret itself.
4. **Deploy**, **New deployment**, type **Web app**. Execute as **Me**, who has access **Anyone**. **Deploy**, and copy the web app URL.
5. Put the URL in `GMAIL_SCRIPT_URL` and the printed secret in `GMAIL_SCRIPT_SECRET`: in `.env` on your computer, and under **Environment** in Render. Restart the app.
6. Register with a real Gmail address, file a leave, approve it as the head and then as HR. The email arrives within seconds.

## 11. Database and sample data

```mermaid
erDiagram
  departments ||--o{ users : has
  users ||--o{ sessions : opens
  users ||--o{ leave_credits : gets
  leave_types ||--o{ leave_credits : for
  users ||--o{ leave_requests : files
  leave_types ||--o{ leave_requests : "is of"
  leave_requests ||--o{ approvals : "is signed in"
  leave_requests ||--o{ notifications : "is announced in"
  users ||--o{ approvals : signs
```

`holidays` and `holiday_fetches` are the cache of the holiday API. The balance is not a column: it is computed from `leave_credits` and `leave_requests` every time, so it cannot go out of date. `notifications` keeps every Gmail notice and whether it was sent.

Seed command: `npm run seed`. All names are made up and all passwords are hashed.

| Users | Number | | Table | Records |
|---|---|---|---|---|
| Employee | 40 | | departments | 20 |
| Department head | 20 | | leave_requests | 160 |
| HR staff | 20 | | approvals | 190+ |
| | | | leave_credits | 400 |

The number of requests and approvals depends on the date of seeding, because the sample leaves are placed around today. `leave_types` is a short list of 5.

**Test accounts** (password for all sample users: `Liban2026!`)

| Role | Email |
|---|---|
| Employee, Accounting | `employee@liban.example` |
| Head of Accounting | `head@liban.example` |
| HR staff | `hr@liban.example` |

## 12. Testing

```
npm test
```

143 tests, all passing. The full output is in [docs/test-results.txt](docs/test-results.txt).

| File | Covers |
|---|---|
| `dates.test.js` | Real dates, leap years, weekends, holidays, Manila time |
| `leaveRules.test.js` | Notice, late filing, balance limits, approval chain |
| `holidays.test.js` | Holiday API with a fake `fetch`: cache, timeout, errors, fallback |
| `auth.test.js` | Register, login, logout, expired session, login limit |
| `leaves.test.js` | Filing, double clicks, approving, editing, deleting, cancelling, access |
| `users.test.js` | People and credits, HR only |
| `records.test.js` | Calendar privacy, report totals, CSV, sample data |
| `pages.test.js` | Every page opens; private files are not served |
| `validate.test.js` | Input checks: text, email, password limits, numbers, IDs, paging |
| `errors.test.js` | Custom error classes and the one error format of the error handler |
| `google.test.js` | Google Calendar links and feed (dates, escaping, privacy, tokens); Gmail notice only on HR approval, failures, skipped sample addresses |

![Test results](docs/screenshots/tests.png)

## 13. Deployment

1. Push the repository to GitHub.
2. In Render choose **New**, then **Blueprint**, and select the repository. `render.yaml` has the build command (`npm ci`), the start command (`npm start`) and the variables.
3. Open the live URL and log in with the test accounts.
4. Put the live URL at the top of this file, in the About box of the repository, and in the sign-up sheet.

**Free plan limits.** The service sleeps after 15 minutes without traffic and takes about a minute to wake. There is no permanent disk: when the service restarts, new records are lost and the sample data is loaded again.

## 14. AI slop and engineered comparison

Open `/compare` in the system. The slop version is in [ai-slop/](ai-slop/) and is never served.

| AI slop | Engineered |
|---|---|
| ![AI slop on a desktop](public/img/slop-desktop.png) | ![Engineered on a desktop](public/img/engineered-desktop.png) |
| ![AI slop on a phone](public/img/slop-phone.png) | ![Engineered on a phone](public/img/engineered-phone.png) |

| | AI slop | Engineered |
|---|---|---|
| Code structure | One file; the rules are inside the routes | Routes, services and rules are separate files |
| Readability | Comments repeat the code; unused secret key | Small named functions; comments explain why |
| Validation | None | Every POST and PUT is checked on the server |
| Error handling | An unknown ID gives a 500 | One error format with the right status |
| Security | No login; plain passwords sent to everyone | Hashed passwords, HttpOnly cookie, role checks, login limit |
| Accessibility | Pale text, no labels | Labels, visible focus, announced errors |
| Responsiveness | Fixed 1100 px width | Works from 375 px, light and dark |
| Performance | Returns every record at once | Pages of results, indexes, cached holidays |
| Tests | None | 143, plus 12 that run on both |
| Documentation | None | README, architecture page, API table |

Same 12 tests on both versions: AI slop passes 1, engineered passes 12. See [docs/slop-test-results.txt](docs/slop-test-results.txt).

## 15. AI usage disclosure

| Tool | Used for |
|---|---|
| Claude Code (Anthropic) | Wrote the first complete version of the code, tests, sample data, pages and documentation from the case study brief and the course guide. Also wrote the AI slop version. |

No other AI tool was used. Claude Code also drafted the two test files added by Jean Toney Cantor and Jericho Lao; each of them added the file from their own account, and they reviewed each other's pull request. Every member reviewed, ran and tested the system before the presentation.

## 16. Contributors

| Name | GitHub username | Role |
|---|---|---|
| Shawn Isla M. Dela Cruz | [itshawnisla](https://github.com/itshawnisla) | Backend, pages, database and sample data, deployment and documentation; reviewed and tested the AI-written code; merged the pull requests |
| Jericho Lao | [yura0143](https://github.com/yura0143) | Tests for the custom error classes and the error handler (`tests/errors.test.js`); reviewed the validation tests |
| Jean Toney Cantor | [cantorjeantoney-code](https://github.com/cantorjeantoney-code) | Tests for input validation (`tests/validate.test.js`); reviewed the error tests |
