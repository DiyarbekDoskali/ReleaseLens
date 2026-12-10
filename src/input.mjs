import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const outcomes = new Set(['expected', 'unexpected', 'flaky', 'skipped']);
const attemptStatuses = new Set(['passed', 'failed', 'timedOut', 'skipped']);

export async function readJson(path) {
  const contents = await readFile(path, 'utf8');
  try {
    return JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`${path}: invalid JSON`);
  }
}

export async function readReport(path) {
  const data = await readJson(path);
  if (isRecord(data) && Array.isArray(data.tests)) {
    return data;
  }
  if (isRecord(data) && Array.isArray(data.suites)) {
    try {
      return normalizePlaywright(data, basename(path, extname(path)));
    } catch (error) {
      throw new Error(`${path}: ${error.message}`, { cause: error });
    }
  }
  throw new Error(`${path}: expected a ReleaseLens report or Playwright JSON report`);
}

export function normalizePlaywright(report, name) {
  if (!isRecord(report) || !Array.isArray(report.suites) || !Array.isArray(report.errors)) {
    throw new Error('invalid Playwright report: expected suites and errors arrays');
  }
  if (report.errors.length > 0) {
    throw new Error('Playwright reported runner errors. Fix the run and regenerate the full report.');
  }

  const tests = [];
  function visit(suite, parents) {
    if (!isRecord(suite) || typeof suite.title !== 'string' || !Array.isArray(suite.specs)
        || (suite.suites !== undefined && !Array.isArray(suite.suites))) {
      throw new Error('invalid Playwright suite');
    }
    const suites = [...parents, suite.title];
    for (const spec of suite.specs) {
      if (!isRecord(spec) || !isText(spec.title) || !isText(spec.file)
          || !Array.isArray(spec.tests) || spec.tests.length === 0) {
        throw new Error('invalid Playwright test specification');
      }
      const location = spec.file.replaceAll('\\', '/');
      const repetitions = new Map();
      for (const test of spec.tests) {
        if (!isRecord(test) || typeof test.projectId !== 'string' || typeof test.projectName !== 'string') {
          throw new Error(`invalid Playwright project for "${spec.title}"`);
        }
        const repetition = repetitions.get(test.projectId) ?? 0;
        repetitions.set(test.projectId, repetition + 1);
        const identity = JSON.stringify([location, suites.slice(1).filter(Boolean), spec.title, test.projectId, repetition]);
        tests.push({
          id: createHash('sha256').update(identity).digest('hex'),
          title: spec.title,
          suite: suites.filter(Boolean).join(' › ') || location,
          project: test.projectName || test.projectId || 'default',
          ...evaluateAttempts(test, spec.title),
        });
      }
    }
    for (const child of suite.suites ?? []) {
      visit(child, suites);
    }
  }
  for (const suite of report.suites) {
    visit(suite, []);
  }
  return { name, tests };
}

function evaluateAttempts(test, title) {
  if (!outcomes.has(test.status) || !Array.isArray(test.results)) {
    throw new Error(`invalid Playwright outcome for "${title}"`);
  }
  let durationMs = 0;
  let lastExecuted;
  let hadFailure = false;
  for (const attempt of test.results) {
    if (!isRecord(attempt) || !attemptStatuses.has(attempt.status)
        || !Number.isFinite(attempt.duration) || attempt.duration < 0) {
      throw new Error(`invalid or interrupted Playwright attempt for "${title}"`);
    }
    durationMs += attempt.duration;
    if (attempt.status !== 'skipped') {
      lastExecuted = attempt.status;
    }
    if (attempt.status === 'failed' || attempt.status === 'timedOut') {
      hadFailure = true;
    }
  }
  if (!lastExecuted && test.status !== 'skipped') {
    throw new Error(`missing Playwright attempt for "${title}"`);
  }

  let status = 'failed';
  if (!lastExecuted) {
    status = 'skipped';
  } else if (lastExecuted === 'passed' && hadFailure && test.status === 'flaky') {
    status = 'flaky';
  } else if (lastExecuted === 'passed' && test.status === 'expected') {
    status = 'passed';
  }
  return { status, durationMs };
}
