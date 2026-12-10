import { mkdir, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { run } from 'node:test';
import { fileURLToPath } from 'node:url';

const suites = new Map([
  ['pricing.scenarios.mjs', 'Pricing unit tests'],
  ['http.scenarios.mjs', 'Checkout HTTP contract'],
]);
const files = [...suites.keys()].map((file) => fileURLToPath(new URL(file, import.meta.url)));
const reportDirectory = new URL('../.releaselens/', import.meta.url);

async function collectRun(name, variant) {
  const tests = [];
  const stream = run({ files, argv: [variant], timeout: 10_000 });

  for await (const { type, data } of stream) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;

    const cause = data.details.error;
    const testName = /^([A-Z]+-\d+) \| (.+)$/.exec(data.name);
    const suite = data.file && suites.get(basename(data.file));

    // Node may report a failed file or suite after the failed leaf has been emitted.
    if (!testName || !suite) {
      if (type === 'test:fail' && cause?.failureType !== 'subtestsFailed') {
        throw new Error(`Test runner failed in ${data.name}`, { cause: cause?.cause ?? cause });
      }
      continue;
    }

    if (type === 'test:fail' && cause?.cause?.code !== 'ERR_ASSERTION') {
      throw new Error(`Could not execute ${testName[1]}`, { cause: cause?.cause ?? cause });
    }

    const status = data.skip || data.todo ? 'skipped' : type === 'test:pass' ? 'passed' : 'failed';
    tests.push({
      id: testName[1],
      title: testName[2],
      suite,
      project: 'Checkout API',
      status,
      durationMs: data.details.duration_ms,
    });
  }

  if (tests.length === 0) throw new Error(`No checkout test results received for ${name}`);
  return { name, tests };
}

async function main(args) {
  if (args.length > 1 || (args.length === 1 && args[0] !== '--clean')) {
    throw new Error('Usage: node demo/generate.mjs [--clean]');
  }

  const baseline = await collectRun('Checkout v1.4.0', 'baseline');
  const clean = args[0] === '--clean';
  const current = await collectRun(`Checkout v1.5.0-rc.${clean ? '2' : '1'}`, clean ? 'clean' : 'regression');

  await mkdir(reportDirectory, { recursive: true });
  for (const [file, runReport] of [['baseline.json', baseline], ['current.json', current]]) {
    await writeFile(new URL(file, reportDirectory), `${JSON.stringify(runReport, null, 2)}\n`);
    const statuses = ['passed', 'failed', 'skipped'];
    const counts = statuses.map((status) => `${runReport.tests.filter((test) => test.status === status).length} ${status}`);
    console.log(`${runReport.name}: ${counts.join(', ')} (.releaselens/${file})`);
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  const detail = error.cause ? `: ${error.cause.message}` : '';
  console.error(`Checkout demo: ${error.message}${detail}`);
  process.exitCode = 1;
}
