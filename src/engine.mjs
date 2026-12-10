export const DEFAULT_POLICY = Object.freeze({
  maxFailures: 0,
  maxFlaky: 0,
  maxRegressions: 0,
  maxRemoved: 0,
  maxSkipped: 0,
  minPassRate: 95,
});

const STATUSES = new Set(['passed', 'failed', 'skipped', 'flaky']);

function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateString(value, label, { allowEmpty = false } = {}) {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())) {
    throw new TypeError(`${label} must be ${allowEmpty ? 'a string' : 'a nonempty string'}.`);
  }
}

function readReport(report, label) {
  if (!isRecord(report)) throw new TypeError(`${label} report must be an object.`);
  validateString(report.name, `${label} report name`);
  if (!Array.isArray(report.tests)) {
    throw new TypeError(`${label} report tests must be an array.`);
  }

  const ids = new Set();
  const tests = Array.from(report.tests, (test, index) => {
    const location = `${label} report test #${index + 1}`;
    if (!isRecord(test)) throw new TypeError(`${location} must be an object.`);
    const { id, title, suite, project, status, durationMs } = test;
    validateString(id, `${location} id`);
    validateString(title, `${location} title`);
    validateString(suite, `${location} suite`, { allowEmpty: true });
    validateString(project, `${location} project`, { allowEmpty: true });
    if (!STATUSES.has(status)) {
      throw new TypeError(`${location} status must be passed, failed, skipped, or flaky.`);
    }
    if (!Number.isFinite(durationMs) || durationMs < 0) {
      throw new TypeError(`${location} durationMs must be a finite nonnegative number.`);
    }
    if (ids.has(id)) throw new TypeError(`${label} report repeats test id ${JSON.stringify(id)}.`);
    ids.add(id);
    return { id, title, suite, project, status, durationMs };
  });
  return { name: report.name, tests };
}

function readPolicy(input) {
  if (!isRecord(input)) throw new TypeError('Policy must be an object.');
  const policy = { ...DEFAULT_POLICY };
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(DEFAULT_POLICY, key)) {
      throw new TypeError(`Unknown policy key ${JSON.stringify(key)}.`);
    }
    if (key === 'minPassRate') {
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        throw new TypeError('Policy minPassRate must be a percentage from 0 to 100.');
      }
    } else if (!Number.isSafeInteger(value) || value < 0) {
      throw new TypeError(`Policy ${key} must be a nonnegative safe integer.`);
    }
    policy[key] = value;
  }
  return policy;
}

function compareStatus(status, baselineStatus) {
  if (baselineStatus === null) return 'new';
  if (baselineStatus === 'passed' && status !== 'passed') return 'regressed';
  if (baselineStatus !== 'passed' && status === 'passed') return 'recovered';
  return status === baselineStatus ? 'unchanged' : 'changed';
}

function check(name, actual, operator, limit) {
  const passed = operator === '>=' ? actual >= limit : actual <= limit;
  return { name, actual, operator, limit, passed };
}

export function analyze({ current, baseline = null, policy = {} }) {
  const candidate = readReport(current, 'Current');
  const reference = baseline === null ? null : readReport(baseline, 'Baseline');
  const limits = readPolicy(policy);

  const baselineById = new Map(reference?.tests.map((test) => [test.id, test]));
  const summary = {
    total: candidate.tests.length,
    passed: 0,
    failed: 0,
    skipped: 0,
    flaky: 0,
    passRate: 0,
    regressions: 0,
    removed: 0,
    newTests: 0,
  };
  const tests = candidate.tests.map((test) => {
    const baselineStatus = baselineById.get(test.id)?.status ?? null;
    const change = reference ? compareStatus(test.status, baselineStatus) : null;
    baselineById.delete(test.id);
    summary[test.status] += 1;
    if (change === 'regressed') summary.regressions += 1;
    if (change === 'new') summary.newTests += 1;
    return { ...test, baselineStatus, change };
  });
  const removedTests = [...baselineById.values()];
  summary.removed = removedTests.length;
  const executed = summary.total - summary.skipped;
  if (executed > 0) summary.passRate = (100 * summary.passed) / executed;

  const checks = [
    check('Executed tests', executed, '>=', 1),
    check('Failed tests', summary.failed, '<=', limits.maxFailures),
    check('Flaky tests', summary.flaky, '<=', limits.maxFlaky),
    check('Regressions', summary.regressions, '<=', limits.maxRegressions),
    check('Removed tests', summary.removed, '<=', limits.maxRemoved),
    check('Skipped tests', summary.skipped, '<=', limits.maxSkipped),
    check('Clean pass rate', summary.passRate, '>=', limits.minPassRate),
  ];

  return {
    currentName: candidate.name,
    baselineName: reference?.name ?? null,
    decision: checks.every((result) => result.passed) ? 'PASS' : 'BLOCK',
    summary,
    checks,
    tests,
    removedTests,
  };
}
