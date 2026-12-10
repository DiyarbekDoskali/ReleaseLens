import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze, DEFAULT_POLICY } from '../src/engine.mjs';

function testCase(id, status = 'passed') {
  return { id, title: `Case ${id}`, suite: 'Checkout', project: 'API', status, durationMs: 12.5 };
}

function report(name, ...tests) {
  return { name, tests };
}

test('a clean run passes with no baseline and no implied comparison', () => {
  const result = analyze({ current: report('candidate', testCase('a')) });
  assert.equal(result.currentName, 'candidate');
  assert.equal(result.baselineName, null);
  assert.equal(result.decision, 'PASS');
  assert.deepEqual(result.summary, {
    total: 1, passed: 1, failed: 0, skipped: 0, flaky: 0,
    passRate: 100, regressions: 0, removed: 0, newTests: 0,
  });
  assert.equal(result.tests[0].change, null);
  assert.equal(result.tests[0].baselineStatus, null);
  assert.ok(result.checks.every((check) => check.passed));
});

test('same IDs reveal regressions, recoveries, additions, and removals', () => {
  const baseline = report('baseline',
    testCase('new-fail'), testCase('new-flake'), testCase('new-skip'),
    testCase('recovery', 'failed'), testCase('removed'), testCase('retained'),
    testCase('status-change', 'skipped'));
  const current = report('candidate',
    testCase('added'), testCase('new-fail', 'failed'), testCase('new-skip', 'skipped'),
    testCase('new-flake', 'flaky'), testCase('retained'), testCase('recovery'),
    testCase('status-change', 'failed'));
  const result = analyze({ current, baseline });
  assert.equal(result.baselineName, 'baseline');
  assert.equal(result.decision, 'BLOCK');
  assert.deepEqual(result.summary, {
    total: 7, passed: 3, failed: 2, skipped: 1, flaky: 1,
    passRate: 50, regressions: 3, removed: 1, newTests: 1,
  });
  assert.deepEqual(result.tests.map(({ baselineStatus, change }) => [baselineStatus, change]), [
    [null, 'new'], ['passed', 'regressed'], ['passed', 'regressed'],
    ['passed', 'regressed'], ['passed', 'unchanged'], ['failed', 'recovered'],
    ['skipped', 'changed'],
  ]);
  assert.deepEqual(result.removedTests, [testCase('removed')]);
  assert.deepEqual(result.checks.filter(({ passed }) => !passed).map(({ name }) => name), [
    'Failed tests', 'Flaky tests', 'Regressions', 'Removed tests', 'Skipped tests', 'Clean pass rate',
  ]);
});

test('checks include exact thresholds and distinguish flaky and skipped tests from clean passes', () => {
  const current = report('candidate', testCase('a'), testCase('b', 'flaky'), testCase('c', 'skipped'));
  const allowed = analyze({ current, policy: { maxFlaky: 1, maxSkipped: 1, minPassRate: 50 } });
  assert.equal(allowed.decision, 'PASS');
  assert.deepEqual(allowed.checks.at(-1), {
    name: 'Clean pass rate', actual: 50, operator: '>=', limit: 50, passed: true,
  });
  assert.equal(analyze({
    current, policy: { maxFlaky: 1, maxSkipped: 1, minPassRate: 50.01 },
  }).decision, 'BLOCK');
  assert.equal(DEFAULT_POLICY.maxFlaky, 0);
});

test('empty and all-skipped runs block even if the configured limits would otherwise allow them', () => {
  const policy = { minPassRate: 0, maxSkipped: 1 };
  for (const current of [report('empty'), report('all skipped', testCase('a', 'skipped'))]) {
    const result = analyze({ current, policy });
    assert.equal(result.decision, 'BLOCK');
    assert.equal(result.summary.passRate, 0);
    assert.deepEqual(result.checks.filter(({ passed }) => !passed), [
      { name: 'Executed tests', actual: 0, operator: '>=', limit: 1, passed: false },
    ]);
  }
});

test('duplicate IDs are rejected independently in both reports', () => {
  const clean = report('current', testCase('a'));
  const duplicates = report('duplicate', testCase('a'), testCase('a', 'failed'));
  assert.throws(() => analyze({ current: duplicates }), /Current report repeats test id "a"/);
  assert.throws(() => analyze({ current: clean, baseline: duplicates }), /Baseline report repeats test id "a"/);
});

test('reports must contain a name and a valid array of named test cases', () => {
  assert.throws(() => analyze({ current: report('  ') }), /Current report name/);
  assert.throws(() => analyze({ current: { name: 'present' } }), /tests must be an array/);
  assert.throws(() => analyze({ current: report('bad', undefined) }), /test #1 must be an object/);
  assert.throws(() => analyze({ current: report('bad', testCase('')) }), /test #1 id/);
  assert.throws(() => analyze({
    current: report('bad', { ...testCase('a'), title: null }),
  }), /test #1 title/);
  assert.throws(() => analyze({
    current: report('bad', { ...testCase('a'), status: 'pending' }),
  }), /test #1 status/);
  assert.throws(() => analyze({
    current: report('bad', { ...testCase('a'), durationMs: Infinity }),
  }), /test #1 durationMs/);
});

test('policy rejects unknown keys and invalid limits', () => {
  const current = report('candidate', testCase('a'));
  assert.throws(() => analyze({ current, policy: null }), /Policy must be an object/);
  assert.throws(() => analyze({ current, policy: { maxFlakes: 1 } }), /Unknown policy key "maxFlakes"/);
  assert.throws(() => analyze({ current, policy: { maxFailures: -1 } }), /Policy maxFailures/);
  assert.throws(() => analyze({ current, policy: { maxFlaky: 0.1 } }), /Policy maxFlaky/);
  assert.throws(() => analyze({ current, policy: { minPassRate: 101 } }), /Policy minPassRate/);
  assert.throws(() => analyze({ current, policy: { minPassRate: '95' } }), /Policy minPassRate/);
});
