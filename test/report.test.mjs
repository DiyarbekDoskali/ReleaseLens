import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { renderHtml } from '../src/report.mjs';

const current = {
  id: 'check-1',
  title: 'applies a valid discount',
  suite: 'Checkout',
  project: 'Chromium',
  status: 'failed',
  durationMs: 125,
  baselineStatus: 'passed',
  change: 'regressed',
};

const result = {
  currentName: 'Candidate',
  baselineName: 'Main',
  decision: 'BLOCK',
  summary: { total: 1, passed: 0, failed: 1, flaky: 0, skipped: 0, passRate: 0, regressions: 1, removed: 0, newTests: 0 },
  checks: [{ name: 'Clean pass rate', actual: 0, operator: '>=', limit: 95, passed: false }],
  tests: [current],
  removedTests: [],
};

test('renders a gate decision and escapes imported text in the report', () => {
  const name = '</title><script>window.injected = "yes"</script>';
  const html = renderHtml({
    ...result,
    currentName: name,
    tests: [{ ...current, title: '<checkout>', suite: 'Sales & Billing', project: "Testers' Chrome" }],
    removedTests: [{ ...current, title: 'legacy API check', status: 'passed' }],
  });

  assert.ok(html.includes('Release blocked'));
  assert.ok(html.includes('≥ 95%'));
  assert.ok(html.includes('Removed tests'));
  assert.ok(html.includes('legacy API check'));
  assert.ok(html.includes('&lt;/title&gt;&lt;script&gt;'));
  assert.ok(html.includes('&lt;checkout&gt;'));
  assert.ok(html.includes('Sales &amp; Billing'));
  assert.ok(html.includes('Testers&#39; Chrome'));
  assert.ok(!html.includes(name));
});

test('omits comparison controls without a baseline and explains an empty run', () => {
  const withoutBaseline = renderHtml({ ...result, baselineName: null });
  assert.ok(!withoutBaseline.includes('<select id="change">'));
  assert.ok(!withoutBaseline.includes('<dt>Regressions</dt>'));
  const empty = renderHtml({ ...result, tests: [] });
  assert.ok(empty.includes('The current run contains no test results.'));
  assert.ok(!empty.includes('id="test-filters"'));
});

test('client filters combine search, status and comparison and update the empty state', () => {
  const html = renderHtml(result);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const controls = new Map(
    ['test-filters', 'query', 'status', 'change', 'no-matches', 'result-count', 'clear-filters'].map((id) => {
      const element = {
        value: '',
        hidden: true,
        focus() { this.focused = true; },
        addEventListener(event, callback) { this[event] = callback; },
      };
      return [id, element];
    }),
  );
  const rows = [
    { dataset: { status: 'failed', change: 'regressed' }, cells: [{ textContent: 'applies a valid discount Checkout' }, { textContent: 'Chromium' }] },
    { dataset: { status: 'passed', change: 'new' }, cells: [{ textContent: 'shows inventory Checkout' }, { textContent: 'Firefox' }] },
  ];
  const shortcut = { dataset: { reviewStatus: 'failed' }, addEventListener(event, callback) { this[event] = callback; } };
  const document = {
    getElementById: (id) => controls.get(id),
    querySelectorAll: (selector) => selector === 'a[data-review-status]' ? [shortcut] : rows,
  };
  runInNewContext(script, { document });

  const filter = (id, value, event) => {
    const control = controls.get(id);
    control.value = value;
    control[event]();
  };
  assert.equal(controls.get('test-filters').hidden, false);
  filter('query', 'CHROMIUM  discount', 'input');
  filter('status', 'failed', 'change');
  assert.equal(rows[0].hidden, false);
  assert.equal(rows[1].hidden, true);
  assert.equal(controls.get('result-count').textContent, '1 of 2 tests');
  filter('change', 'new', 'change');
  assert.equal(rows[0].hidden, true);
  assert.equal(controls.get('no-matches').hidden, false);
  assert.equal(controls.get('result-count').textContent, '0 of 2 tests');
  shortcut.click();
  assert.equal(controls.get('result-count').textContent, '1 of 2 tests');
  assert.equal(controls.get('query').value, '');
  assert.equal(controls.get('change').value, '');
  assert.equal(controls.get('status').value, 'failed');
  controls.get('clear-filters').click();
  assert.equal(controls.get('result-count').textContent, '2 tests');
  assert.equal(controls.get('clear-filters').hidden, true);
  assert.ok(controls.get('query').focused);
});
