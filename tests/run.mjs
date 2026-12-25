// Runs the unit tests, then every browser suite in tests/e2e against a local server.
// Usage: npm test            (all)       node tests/run.mjs study ux   (some suites)
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer } from './server.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const run = (command, args, env = {}) => new Promise(resolve => {
  const child = spawn(command, args, { cwd: here, env: { ...process.env, ...env } });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  child.on('close', code => resolve({ code, output }));
});

const picked = process.argv.slice(2);
const suites = readdirSync(new URL('e2e/', import.meta.url)).filter(name => name.endsWith('.cjs')).map(name => name.replace('.cjs', '')).filter(name => !picked.length || picked.includes(name));
const results = [];

if (!picked.length || picked.includes('unit')) {
  const { code, output } = await run(process.execPath, ['--test', 'unit.mjs']);
  results.push({ name: 'unit', ok: code === 0, detail: output.match(/# pass \d+/)?.[0] || '', output });
}

if (!picked.length || picked.includes('rls')) {
  const { code, output } = await run(process.execPath, ['rls.mjs']);
  const failures = output.split('\n').filter(line => line.startsWith('FAIL '));
  results.push({ name: 'rls', ok: code === 0 && !failures.length && /ALL PASS/.test(output), detail: `${output.split('\n').filter(line => line.startsWith('PASS ')).length} database rules`, output });
}

if (!picked.length || picked.includes('coach-function')) {
  const { code, output } = await run(process.execPath, ['coach-function.mjs']);
  results.push({ name: 'coach-function', ok: code === 0 && /ALL PASS/.test(output), detail: `${output.split('\n').filter(line => line.startsWith('PASS ')).length} AI routing checks`, output });
}

for (const [name, file, what] of [['reminders-sql', 'reminders-sql.mjs', 'reminder queries'], ['reminders-function', 'reminders-function.mjs', 'reminder sending checks'], ['calendar-feed-function', 'calendar-feed-function.mjs', 'calendar link checks']]) {
  if (picked.length && !picked.includes(name)) continue;
  const { code, output } = await run(process.execPath, [file]);
  results.push({ name, ok: code === 0 && /ALL PASS/.test(output), detail: `${output.split('\n').filter(line => line.startsWith('PASS ')).length} ${what}`, output });
}

const server = await startServer();
for (const name of suites) {
  // Light mode once per colour theme: themes set their own backgrounds, and one once broke light mode.
  const themes = ['midnight', 'emerald', 'royal', 'ocean', 'sunset', 'rose', 'violet'];
  const runs = name === 'axe' ? [['axe (dark)', { MODE: 'dark' }], ...themes.map(theme => [`axe (light, ${theme})`, { MODE: 'light', THEME: theme }]), ['axe (light, slower phone)', { MODE: 'light', CORES: '2' }], ['axe (dark, slower phone)', { MODE: 'dark', CORES: '2' }]] : [[name, {}]];
  for (const [label, env] of runs) {
    const started = Date.now();
    const { code, output } = await run(process.execPath, [`e2e/${name}.cjs`], env);
    const failures = output.split('\n').filter(line => line.startsWith('FAIL '));
    const passes = output.split('\n').filter(line => line.startsWith('PASS ')).length;
    const axeClean = name !== 'axe' || /TOTALS \{\}/.test(output);
    const ok = code === 0 && !failures.length && axeClean;
    results.push({ name: label, ok, detail: name === 'axe' ? (axeClean ? '0 violations' : 'violations found') : `${passes} passed${failures.length ? `, ${failures.length} failed` : ''} · ${((Date.now() - started) / 1000).toFixed(0)}s`, output });
  }
}
server.close();

for (const result of results) console.log(`${result.ok ? '✓' : '✗'} ${result.name.padEnd(14)} ${result.detail}`);
const failed = results.filter(result => !result.ok);
for (const result of failed) console.log(`\n── ${result.name} ──\n${result.output.split('\n').filter(line => !line.startsWith('PASS ')).slice(-40).join('\n')}`);
console.log(failed.length ? `\n${failed.length} suite(s) failed` : `\nAll ${results.length} suites passed`);
process.exit(failed.length ? 1 : 0);
