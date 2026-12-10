import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const scratch = fileURLToPath(new URL('../.releaselens/', import.meta.url));

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  if (result.error) {
    throw result.error;
  }
  return result;
}

function report(status) {
  return JSON.stringify({
    name: 'Checkout',
    tests: [{
      id: 'checkout:shipping-boundary',
      title: 'Free shipping at the threshold',
      suite: 'Contract',
      project: 'API',
      status,
      durationMs: 42,
    }],
  });
}

async function workspace(t) {
  await mkdir(scratch, { recursive: true });
  const directory = await mkdtemp(join(scratch, 'cli-test-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  return directory;
}

test('returns exit 1 and saves HTML and JSON for a regression, then exit 0 for the fix', async (t) => {
  const directory = await workspace(t);
  await writeFile(join(directory, 'baseline.json'), report('passed'));
  await writeFile(join(directory, 'current.json'), report('failed'));
  const args = ['--current', 'current.json', '--baseline', 'baseline.json',
    '--html', 'reports/evidence.html', '--json', 'reports/evidence.json'];
  const blocked = run(directory, ...args);
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.match(blocked.stdout, /BLOCK.*1 failed/);
  assert.match(await readFile(join(directory, 'reports/evidence.html'), 'utf8'), /Free shipping at the threshold/);
  const parsed = JSON.parse(await readFile(join(directory, 'reports/evidence.json'), 'utf8'));
  assert.equal(parsed.decision, 'BLOCK');
  assert.equal(parsed.tests[0].change, 'regressed');

  await writeFile(join(directory, 'current.json'), '\uFEFF' + report('passed'));
  const passed = run(directory, ...args);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /^PASS/);
  const updated = JSON.parse(await readFile(join(directory, 'reports/evidence.json'), 'utf8'));
  assert.equal(updated.decision, 'PASS');
});

test('reports malformed JSON and missing paths as errors', async (t) => {
  const directory = await workspace(t);
  await writeFile(join(directory, 'broken.json'), '{');
  const malformed = run(directory, '--current', 'broken.json');
  assert.equal(malformed.status, 2);
  assert.match(malformed.stderr, /broken\.json: invalid JSON/);
  const missing = run(directory, '--html', 'report.html');
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--current FILE is required/);
});

test('protects input evidence from output paths', async (t) => {
  const directory = await workspace(t);
  const original = report('passed');
  await writeFile(join(directory, 'current.json'), original);
  const result = run(directory, '--current', 'current.json', '--json', './current.json');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /distinct/);
  assert.equal(await readFile(join(directory, 'current.json'), 'utf8'), original);
});

test('prints help without reading any files', () => {
  const result = run(undefined, '--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Exit codes/);
});
