const fs = require('node:fs');

if (fs.existsSync('.env')) process.loadEnvFile('.env');

const { openDatabase } = require('./src/db');
const { createApp } = require('./src/app');
const { seedIfEmpty } = require('./scripts/seed');

async function main() {
  const db = openDatabase(process.env.DATABASE_PATH || 'data/liban.db');
  // Free hosting erases the disk on every restart, so an empty database fills itself.
  if (await seedIfEmpty(db)) console.log('The database was empty: sample data added.');

  const app = createApp({ db, holidayUrl: process.env.HOLIDAY_API_URL || undefined });
  const port = process.env.PORT || 3000;
  app.listen(port, (error) => {
    if (error) throw error;
    console.log(`Liban is running on http://localhost:${port}`);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
