#!/usr/bin/env node
// Runs every automated FridgeWise test in one go and prints one summary.
//
//   npm run test:all                 unit tests + API tests + security-rules tests
//   npm run test:all -- --skip-rules skip the rules tests (use if Java is not installed)
//   npm run test:all -- --e2e        also run the browser-free end-to-end test (needs the Auth emulator)
//   npm run test:all -- --kitchens   also run tests/kitchens/run.mjs (needs emulators or a real Firebase project in .env)
//   npm run test:all -- --verbose    print every test name, not just failures
//
// It also writes test-results/tc-results.csv: one row per Excel test case (TC-001...)
// that has an automated check, with PASS or FAIL, so you can paste it into the sheet.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const args = new Set(process.argv.slice(2));
const VERBOSE = args.has('--verbose');
const OUT = 'test-results';
mkdirSync(OUT, { recursive: true });

const TOTAL_TCS = 589;                       // TC-001 ... TC-589 in FridgeWise_Test_Cases_v1_1.xlsx
const c = process.stdout.isTTY ? { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', b: '\x1b[1m', d: '\x1b[2m', x: '\x1b[0m' } : { g: '', r: '', y: '', b: '', d: '', x: '' };
const line = (ch = '=') => ch.repeat(70);

function run(cmd) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(cmd, { shell: true, stdio: 'inherit', cwd: root });
    p.on('close', (code) => resolve({ code, secs: ((Date.now() - t0) / 1000).toFixed(1) }));
    p.on('error', () => resolve({ code: 1, secs: '0' }));
  });
}
const hasJava = () => { try { return spawnSync('java', ['-version'], { stdio: 'ignore', shell: true }).status === 0; } catch { return false; } };

const reporter = (file) => `--reporter=${VERBOSE ? 'verbose' : 'default'} --reporter=json --outputFile.json=${OUT}/${file}`;
const steps = [
  { name: 'Unit tests (logic, no emulator)', json: 'unit.json', cmd: `npx vitest run tests/unit ${reporter('unit.json')}` },
  { name: 'API tests (server code, in-memory database)', json: 'api.json', cmd: `npx vitest run tests/api ${reporter('api.json')}` }
];
if (!args.has('--skip-rules')) {
  if (hasJava()) {
    steps.push({
      name: 'Security-rules tests (Firestore emulator)', json: 'rules.json', needsEmulator: true,
      cmd: `npx firebase emulators:exec --config firebase.test.json --only firestore --project demo-fridgewise "npx vitest run tests/rules ${reporter('rules.json')}"`
    });
  } else console.log(`${c.y}Java was not found, so the security-rules tests are skipped. Install Java 11+ to run them (or pass --skip-rules to hide this).${c.x}\n`);
}
if (args.has('--e2e')) steps.push({ name: 'End-to-end test (Auth emulator)', cmd: 'npm run test:e2e', exitOnly: true });
if (args.has('--kitchens')) steps.push({ name: 'Kitchens test (tests/kitchens/run.mjs)', cmd: 'npm run test:kitchens', exitOnly: true });

for (const s of steps) if (s.json) rmSync(`${OUT}/${s.json}`, { force: true });

const results = [];
for (const s of steps) {
  console.log(`\n${c.b}${line()}\n▶ ${s.name}\n${line()}${c.x}`);
  const r = await run(s.cmd);
  results.push({ ...s, ...r });
}

// ---------- collect results ----------
const tests = [];            // { file, name, status, message, step }
const fileErrors = [];       // test files that could not run at all
for (const s of results) {
  if (!s.json || !existsSync(`${OUT}/${s.json}`)) { if (s.json) fileErrors.push({ step: s.name, message: 'No result file was written (the test run did not start).' }); continue; }
  let j; try { j = JSON.parse(readFileSync(`${OUT}/${s.json}`, 'utf8')); } catch { fileErrors.push({ step: s.name, message: 'Result file could not be read.' }); continue; }
  for (const f of j.testResults || []) {
    const file = path.relative(root, f.name).replace(/\\/g, '/');
    if (f.status === 'failed' && !(f.assertionResults || []).length) fileErrors.push({ step: s.name, file, message: (f.message || 'The file failed before any test ran.').split('\n').slice(0, 4).join(' ') });
    for (const a of f.assertionResults || []) {
      tests.push({ step: s.name, file, name: a.fullName || [...(a.ancestorTitles || []), a.title].join(' > '), status: a.status === 'passed' ? 'pass' : a.status === 'failed' ? 'fail' : 'skip', message: (a.failureMessages || []).join('\n').split('\n')[0] });
    }
  }
}

// ---------- per test case ----------
const tcMap = new Map();     // 'TC-045' -> { pass, fail, names[] }
for (const t of tests) {
  for (const id of new Set(t.name.match(/TC-\d{3}/g) || [])) {
    const e = tcMap.get(id) || { pass: 0, fail: 0, names: [] };
    if (t.status === 'pass') e.pass++; else if (t.status === 'fail') e.fail++;
    e.names.push(t.name.replace(/^.*?> /, '')); tcMap.set(id, e);
  }
}
const ids = [...tcMap.keys()].sort();
const csv = ['Test Case No,Automated result,Passing checks,Failing checks'];
for (const id of ids) { const e = tcMap.get(id); csv.push(`${id},${e.fail ? 'FAIL' : e.pass ? 'PASS' : 'NOT RUN'},${e.pass},${e.fail}`); }
writeFileSync(`${OUT}/tc-results.csv`, csv.join('\n') + '\n');

const pass = tests.filter((t) => t.status === 'pass').length;
const fail = tests.filter((t) => t.status === 'fail');
const skip = tests.filter((t) => t.status === 'skip').length;

console.log(`\n${c.b}${line()}\nSUMMARY\n${line()}${c.x}`);
for (const s of results) {
  const mine = tests.filter((t) => t.step === s.name);
  const bad = mine.filter((t) => t.status === 'fail').length;
  const ok = s.code === 0 && !fileErrors.some((e) => e.step === s.name);
  const detail = s.json ? `${mine.filter((t) => t.status === 'pass').length} passed, ${bad} failed` : (s.code === 0 ? 'passed' : 'FAILED (see output above)');
  console.log(`${ok ? c.g + '✔' : c.r + '✘'}${c.x} ${s.name.padEnd(48)} ${detail}  ${c.d}(${s.secs}s)${c.x}`);
}
console.log(`\nTests: ${c.g}${pass} passed${c.x}, ${fail.length ? c.r : ''}${fail.length} failed${c.x}${skip ? `, ${skip} skipped` : ''}, ${tests.length} total`);

for (const e of fileErrors) console.log(`\n${c.r}✘ Could not run${e.file ? ' ' + e.file : ''} (${e.step}):${c.x} ${e.message}${/ECONNREFUSED|8080/.test(e.message) ? '\n  → the Firestore emulator was not running; use "npm run test:all" (it starts it) or "npm run test:rules".' : ''}`);

if (fail.length) {
  console.log(`\n${c.r}${c.b}FAILED TESTS${c.x}`);
  for (const t of fail) console.log(`  ${c.r}✘${c.x} ${t.name}\n      ${c.d}${t.message}${c.x}`);
}

const failingTCs = ids.filter((id) => tcMap.get(id).fail);
const passingTCs = ids.filter((id) => !tcMap.get(id).fail && tcMap.get(id).pass);
const range = (list) => { const n = list.map((x) => +x.slice(3)).sort((a, b) => a - b); const out = []; for (let i = 0; i < n.length;) { let j = i; while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++; out.push(i === j ? `TC-${String(n[i]).padStart(3, '0')}` : `TC-${String(n[i]).padStart(3, '0')}–${String(n[j]).padStart(3, '0')}`); i = j + 1; } return out.join(', '); };
const all = Array.from({ length: TOTAL_TCS }, (_, i) => `TC-${String(i + 1).padStart(3, '0')}`);
const manual = all.filter((id) => !tcMap.has(id));

console.log(`\n${c.b}EXCEL TEST CASES (${TOTAL_TCS} in the sheet)${c.x}`);
console.log(`  ${c.g}${passingTCs.length} have an automated check and pass${c.x}`);
console.log(`  ${failingTCs.length ? c.r : ''}${failingTCs.length} have an automated check that FAILS${failingTCs.length ? ': ' + range(failingTCs) : ''}${c.x}`);
console.log(`  ${manual.length} have no automated check yet, so test them by hand`);
if (VERBOSE || manual.length < 400) console.log(`  ${c.d}Manual: ${range(manual)}${c.x}`);
console.log(`\nWritten: ${OUT}/tc-results.csv (paste the PASS/FAIL column into the Excel sheet). Failures marked PASS above only cover the logic: look at the screen too for UI test cases.`);

const anyBad = fail.length || fileErrors.length || results.some((r) => r.exitOnly && r.code !== 0);
console.log(anyBad ? `\n${c.r}${c.b}SOME TESTS FAILED${c.x}\n` : `\n${c.g}${c.b}ALL AUTOMATED TESTS PASSED${c.x}\n`);
process.exit(anyBad ? 1 : 0);
