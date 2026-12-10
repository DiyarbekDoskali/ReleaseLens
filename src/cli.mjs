#!/usr/bin/env node

import { randomUUID } from 'node:crypto';
import { mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { analyze } from './engine.mjs';
import { readJson, readReport } from './input.mjs';
import { renderHtml } from './report.mjs';

const help = `ReleaseLens — release quality gate

Usage: node src/cli.mjs --current FILE [options]

  --current FILE    Current ReleaseLens or Playwright JSON report
  --baseline FILE   Compare against a prior full run
  --policy FILE     Override default thresholds with a JSON policy
  --html FILE       Write a standalone HTML dashboard
  --json FILE       Write the machine-readable decision
  -h, --help        Show help

Exit codes: 0 pass, 1 policy block, 2 invalid input or I/O error
`;

const options = {
  current: { type: 'string' },
  baseline: { type: 'string' },
  policy: { type: 'string' },
  html: { type: 'string' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
};

async function pathKey(path) {
  const absolute = resolve(path);
  let canonical;
  try {
    canonical = await realpath(absolute);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
    const parent = dirname(absolute);
    canonical = parent === absolute ? absolute : join(await pathKey(parent), basename(absolute));
  }
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

async function validatePaths(values) {
  if (!values.current) {
    throw new Error('--current FILE is required. Run with --help for usage.');
  }
  const inputs = new Set();
  for (const option of ['current', 'baseline', 'policy', 'html', 'json']) {
    const path = values[option];
    if (path === undefined) {
      continue;
    }
    if (!path.trim()) {
      throw new Error(`--${option} requires a file path`);
    }
    const key = await pathKey(path);
    if ((option === 'html' || option === 'json') && inputs.has(key)) {
      throw new Error(`--${option} needs a path distinct from the inputs and other output`);
    }
    inputs.add(key);
  }
}

async function writeReport(path, text) {
  const directory = dirname(resolve(path));
  await mkdir(directory, { recursive: true });
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, text, { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, resolve(path));
  } finally {
    await rm(temporary, { force: true });
  }
}

async function main(args) {
  const { values } = parseArgs({ args, options });
  if (args.length === 0 || values.help) {
    console.log(help.trimEnd());
    return 0;
  }
  await validatePaths(values);

  const [current, baseline, policy] = await Promise.all([
    readReport(values.current),
    values.baseline ? readReport(values.baseline) : undefined,
    values.policy ? readJson(values.policy) : undefined,
  ]);
  const result = analyze({ current, baseline, policy });
  if (values.html) {
    await writeReport(values.html, renderHtml(result));
  }
  if (values.json) {
    await writeReport(values.json, JSON.stringify(result, null, 2) + '\n');
  }

  const { total, passed, failed, flaky, skipped } = result.summary;
  console.log(`${result.decision} · ${total} tests · ${passed} passed · ${failed} failed · ${flaky} flaky · ${skipped} skipped`);
  for (const check of result.checks.filter(({ passed }) => !passed)) {
    const actual = check.actual === null ? 'unavailable' : Number(check.actual.toFixed(2));
    console.log(`  ${check.name}: ${actual} (required ${check.operator} ${check.limit})`);
  }
  return result.decision === 'PASS' ? 0 : 1;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`ReleaseLens: ${error.message}`);
  process.exitCode = 2;
}
