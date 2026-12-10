import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePlaywright } from '../src/input.mjs';

const attempt = (status, duration = 10) => ({ status, duration });

function outcome(projectId, status, ...results) {
  return { projectId, projectName: projectId, status, results };
}

function report(tests, file = 'tests/checkout.spec.ts', line = 8) {
  return {
    errors: [],
    suites: [{
      title: file,
      specs: [],
      suites: [{
        title: 'Checkout',
        specs: [{ file, line, title: 'Coupons are case-insensitive', tests }],
      }],
    }],
  };
}

test('preserves projects, retries and expected failures as release evidence', () => {
  const { name, tests } = normalizePlaywright(report([
    outcome('', 'expected', attempt('passed')),
    outcome('chromium', 'flaky', attempt('timedOut', 30), attempt('passed')),
    outcome('firefox', 'expected', attempt('failed')),
    outcome('webkit', 'skipped'),
    outcome('mobile', 'unexpected', attempt('passed')),
  ]), 'candidate');
  assert.equal(name, 'candidate');
  assert.deepEqual(tests.map(({ project, status, durationMs }) => [project, status, durationMs]), [
    ['default', 'passed', 10],
    ['chromium', 'flaky', 40],
    ['firefox', 'failed', 10],
    ['webkit', 'skipped', 0],
    ['mobile', 'failed', 10],
  ]);
  assert.equal(new Set(tests.map(({ id }) => id)).size, tests.length);
});

test('matches moved lines, slash conventions, and reordered projects with repetitions', () => {
  const chromium = outcome('chromium', 'expected', attempt('passed'));
  const firefox = outcome('firefox', 'expected', attempt('passed'));
  const baseline = normalizePlaywright(report([chromium, firefox, chromium]), 'baseline');
  const candidate = normalizePlaywright(report([firefox, chromium, chromium], 'tests\\checkout.spec.ts', 30), 'candidate');
  assert.deepEqual(candidate.tests.map(({ id }) => id), [
    baseline.tests[1].id,
    baseline.tests[0].id,
    baseline.tests[2].id,
  ]);
  assert.notEqual(baseline.tests[0].id, baseline.tests[2].id);
});

test('rejects runner errors, interrupted attempts and incomplete outcomes', () => {
  assert.throws(() => normalizePlaywright({ ...report([]), errors: [{}] }, 'bad'), /runner errors/);
  assert.throws(() => normalizePlaywright(report([
    outcome('chromium', 'skipped', attempt('interrupted')),
  ]), 'bad'), /interrupted/);
  assert.throws(() => normalizePlaywright(report([
    outcome('chromium', 'expected'),
  ]), 'bad'), /missing.*attempt/);
});
