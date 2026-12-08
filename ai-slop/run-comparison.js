// Runs comparison.spec.js and prints both versions side by side.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const run = spawnSync(process.execPath,
  [require.resolve('jest/bin/jest'), '--config', 'ai-slop/jest.config.js', '--json', '--silent'],
  { cwd: root, encoding: 'utf8' });
if (!run.stdout) {
  console.error(run.stderr);
  process.exit(1);
}

const tests = JSON.parse(run.stdout).testResults.flatMap((file) => file.assertionResults);
if (tests.length === 0) {
  console.error(run.stderr);
  process.exit(1);
}
const result = (version, title) =>
  (tests.find((t) => t.ancestorTitles[0] === version && t.title === title).status === 'passed' ? 'pass' : 'FAIL');
const titles = tests.filter((t) => t.ancestorTitles[0] === 'engineered').map((t) => t.title);
const passed = (version) => titles.filter((title) => result(version, title) === 'pass').length;

const lines = [
  `${'Test'.padEnd(48)}AI slop   Engineered`,
  ...titles.map((title) => `${title.padEnd(48)}${result('slop', title).padEnd(10)}${result('engineered', title)}`),
  `${'Passed'.padEnd(48)}${`${passed('slop')}/${titles.length}`.padEnd(10)}${passed('engineered')}/${titles.length}`,
];
console.log(lines.join('\n'));
fs.writeFileSync(path.join(root, 'docs', 'slop-test-results.txt'), `${lines.join('\n')}\n`);
process.exit(passed('engineered') === titles.length ? 0 : 1);
