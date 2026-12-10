const statusLabels = Object.freeze({
  passed: 'Passed',
  failed: 'Failed',
  flaky: 'Flaky',
  skipped: 'Skipped',
});

const changeLabels = Object.freeze({
  regressed: 'Regressed',
  recovered: 'Recovered',
  new: 'New',
  changed: 'Status changed',
  unchanged: 'Unchanged',
});

const tones = new Map([
  ['passed', 'green'], ['failed', 'red'], ['flaky', 'amber'], ['skipped', 'gray'],
  ['regressed', 'red'], ['recovered', 'green'], ['new', 'blue'],
]);

const numberFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 4 });

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, (character) => entities[character]);
}

function formatPercent(value) {
  return value == null ? '—' : `${percentFormat.format(value)}%`;
}

function formatSummaryPassRate(value) {
  return value == null ? '—' : `${numberFormat.format(value)}%`;
}

function badge(value, label) {
  const tone = tones.get(value) ?? 'gray';
  return `<span class="badge" data-tone="${tone}">${escapeHtml(label)}</span>`;
}

function renderChecks(checks) {
  const ordered = [...checks].sort((a, b) => Number(a.passed) - Number(b.passed));
  return ordered.map(({ name, actual, operator, limit, passed }) => {
    const format = /pass[ _-]*rate/i.test(name) ? formatPercent : formatMeasurement;
    const comparison = ({ '<=': '≤', '>=': '≥' })[operator] ?? operator;
    return `
      <li class="check">
        <span class="check-name">${escapeHtml(name)}</span>
        <span class="check-values" aria-label="Actual ${escapeHtml(format(actual))}, threshold ${escapeHtml(comparison)} ${escapeHtml(format(limit))}">
          <strong>${escapeHtml(format(actual))}</strong>
          <span>${escapeHtml(comparison)} ${escapeHtml(format(limit))}</span>
        </span>
        ${passed ? badge('passed', 'Met') : badge('failed', 'Missed')}
      </li>`;
  }).join('');
}

function formatMeasurement(value) {
  if (value == null) return '—';
  return typeof value === 'number' ? numberFormat.format(value) : String(value);
}

function renderOutcomeBar(summary) {
  if (!summary.total) return '<div class="outcome-bar" aria-hidden="true"></div>';
  const segments = Object.keys(statusLabels).filter((status) => summary[status] > 0);
  return `<div class="outcome-bar" aria-hidden="true">${segments.map((status) => {
    const width = Math.min(100, Math.max(0, (summary[status] / summary.total) * 100));
    return `<span data-tone="${tones.get(status)}" style="width:${width}%"></span>`;
  }).join('')}</div>`;
}

function renderOutcomeCounts(summary) {
  return Object.entries(statusLabels).map(([status, label]) => `
    <div>
      <dt><span class="dot" data-tone="${tones.get(status)}" aria-hidden="true"></span>${label}</dt>
      <dd>${numberFormat.format(summary[status])}</dd>
    </div>`).join('');
}

function renderComparison(summary) {
  return `<dl class="comparison">
    <div><dt>Regressions</dt><dd>${numberFormat.format(summary.regressions)}</dd></div>
    <div><dt>New tests</dt><dd>${numberFormat.format(summary.newTests)}</dd></div>
    <div><dt>Removed tests</dt><dd>${numberFormat.format(summary.removed)}</dd></div>
  </dl>`;
}

function renderOptions(labels, allLabel) {
  return `<option value="">${allLabel}</option>` + Object.entries(labels)
    .map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
}

function renderReviewLinks(summary) {
  const links = [];
  for (const [status, label] of [['failed', 'failed'], ['flaky', 'flaky'], ['skipped', 'skipped']]) {
    const count = summary[status];
    if (count) links.push(`<a href="#current-evidence" data-review-status="${status}"><span class="dot" data-tone="${tones.get(status)}"></span>${count} ${label} ${count === 1 ? 'test' : 'tests'}<b aria-hidden="true">↗</b></a>`);
  }
  if (summary.removed) {
    links.push(`<a href="#removed-title"><span class="dot" data-tone="amber"></span>${summary.removed} removed ${summary.removed === 1 ? 'test' : 'tests'}<b aria-hidden="true">↗</b></a>`);
  }
  if (!links.length) {
    links.push('<a href="#current-evidence" data-review-status="">View test evidence<b aria-hidden="true">↓</b></a>');
  }
  return `<nav class="review-links" aria-label="Review evidence">${links.join('')}</nav>`;
}

function renderTestRow(test, hasBaseline) {
  const status = Object.hasOwn(statusLabels, test.status) ? test.status : '';
  const change = Object.hasOwn(changeLabels, test.change) ? test.change : '';
  const baselineStatus = Object.hasOwn(statusLabels, test.baselineStatus) ? test.baselineStatus : '';
  const comparisonCells = hasBaseline ? `
    <td data-field="Baseline">${baselineStatus ? badge(baselineStatus, statusLabels[baselineStatus]) : '—'}</td>
    <td data-field="Change">${change ? badge(change, changeLabels[change]) : '—'}</td>` : '';
  return `<tr data-test data-test-id="${escapeHtml(test.id)}" data-status="${status}" data-change="${change}">
    <th scope="row"><strong>${escapeHtml(test.title)}</strong> <small>${escapeHtml(test.suite)}</small></th>
    <td data-field="Project">${escapeHtml(test.project)}</td>
    <td data-field="Status">${status ? badge(status, statusLabels[status]) : '—'}</td>${comparisonCells}
    <td data-field="Duration" class="numeric">${numberFormat.format(test.durationMs)} ms</td>
  </tr>`;
}

function renderEvidence(tests, hasBaseline) {
  if (!tests.length) {
    return '<p class="empty">The current run contains no test results.</p>';
  }
  const changeControl = hasBaseline ? `
    <label for="change">Change
      <select id="change">${renderOptions(changeLabels, 'All changes')}</select>
    </label>` : '';
  const comparisonColumns = hasBaseline ? '<th scope="col">Baseline</th><th scope="col">Change</th>' : '';
  const priority = { failed: 0, flaky: 1, skipped: 2, passed: 3 };
  const ordered = [...tests].sort((a, b) => priority[a.status] - priority[b.status]);
  return `
    <div class="filters" id="test-filters" hidden>
      <label class="search" for="query">Search tests
        <input id="query" type="search" placeholder="Name, ID, suite, project…">
      </label>
      <label for="status">Status
        <select id="status">${renderOptions(statusLabels, 'All statuses')}</select>
      </label>
      ${changeControl}
    </div>
    <div class="filter-feedback"><p class="result-count" id="result-count" role="status">${numberFormat.format(tests.length)} ${tests.length === 1 ? 'test' : 'tests'}</p>
      <button id="clear-filters" type="button" hidden>Clear filters</button></div>
    <div class="table-wrap" tabindex="0" role="region" aria-label="Current test results">
      <table>
        <caption class="sr-only">Results from the current test run</caption>
        <thead><tr>
          <th scope="col">Test / Suite</th><th scope="col">Project</th><th scope="col">Current</th>
          ${comparisonColumns}<th class="numeric" scope="col">Duration</th>
        </tr></thead>
        <tbody>
          ${ordered.map((test) => renderTestRow(test, hasBaseline)).join('')}
          <tr id="no-matches" hidden><td colspan="${hasBaseline ? 6 : 4}" class="empty">No tests match these filters.</td></tr>
        </tbody>
      </table>
    </div>`;
}

function renderRemoved(tests) {
  if (!tests.length) return '';
  return `<section class="panel evidence" aria-labelledby="removed-title">
    <div class="panel-heading">
      <h2 id="removed-title">Removed tests</h2>
      <p>These tests were present in the baseline run.</p>
    </div>
    <div class="table-wrap" tabindex="0" role="region" aria-label="Removed test results">
      <table>
        <caption class="sr-only">Baseline tests absent from the current run</caption>
        <thead><tr>
          <th scope="col">Test / Suite</th><th scope="col">Project</th><th scope="col">Baseline</th>
          <th class="numeric" scope="col">Duration</th>
        </tr></thead>
        <tbody>${tests.map((test) => renderTestRow(test, false)).join('')}</tbody>
      </table>
    </div>
  </section>`;
}

const styles = `
  :root {
    color-scheme: light;
    font-family: "Inter", "Segoe UI", system-ui, sans-serif;
    font-size: 15px;
    line-height: 1.5;
    color: #172722;
    background: #f1f3f8;
    --ink: #19253c;
    --muted: #526179;
    --accent: #344bc3;
    --line: #dce2ed;
    --surface: #fff;
    --green: #086344;
    --red: #982744;
    --amber: #805309;
    --gray: #465951;
    --blue: #224d80;
  }
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body { margin: 0; }
  h1, h2, p, dl, dd { margin: 0; }
  :focus-visible { outline: 3px solid #347e64; outline-offset: 3px; }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  .masthead { border-bottom: 1px solid var(--line); background: #fff; }
  .section-nav { display: flex; gap: 20px; margin-left: auto; }
  .section-nav a { color: var(--muted); font-size: .88rem; text-decoration: none; font-weight: 600; }
  .section-nav a:hover { color: var(--accent); text-decoration: underline; }
  .masthead-inner, main { width: min(1120px, calc(100% - 48px)); margin-inline: auto; }
  .masthead-inner { display: flex; align-items: center; gap: 12px; min-height: 66px; }
  .brand { display: flex; align-items: center; gap: 10px; font-size: 1.1rem; font-weight: 750; letter-spacing: -.025em; }
  .brand-mark {
    display: grid;
    place-items: center;
    width: 29px;
    height: 29px;
    border-radius: 8px;
    background: #374bc2;
  }
  .brand-mark::after {
    content: "";
    width: 12px;
    height: 12px;
    border: 1.5px solid #def9e7;
    border-radius: 50%;
    background: radial-gradient(circle, #def9e7 21%, transparent 25%);
  }
  main { display: grid; gap: 22px; padding-block: 26px 56px; }
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(220px, .48fr);
    align-items: center;
    gap: 28px;
    padding: clamp(24px, 4vw, 40px);
    border-radius: 20px;
    background: radial-gradient(ellipse at 95% 0%, #3b477b, transparent 70%), #18223b;
    color: #f5faf6;
  }
  .decision {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 4px 11px;
    border-radius: 99px;
    font-size: .73rem;
    font-weight: 800;
    letter-spacing: .075em;
    background: #dbfae7;
    color: #075333;
  }
  .decision[data-blocked] { background: #ffe3e9; color: #80213d; }
  .decision::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .hero h1 {
    margin-block: 11px 6px;
    font-size: clamp(2.15rem, 5vw, 3.65rem);
    letter-spacing: -.065em;
    line-height: 1.04;
  }
  .hero p { color: #d4e4db; }
  .review-links { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
  .review-links a { display: inline-flex; gap: 8px; align-items: center; padding: 8px 11px; border: 1px solid #71809c; border-radius: 7px; color: white; font-size: .84rem; font-weight: 600; text-decoration: none; }
  .review-links a:hover, .review-links a:focus-visible { background: #3a4767; }
  .review-links b { margin-left: 4px; color: #cbd9ff; }
  .run-context {
    display: grid;
    gap: 12px;
    padding: 16px 18px;
    border: 1px solid #637394;
    border-radius: 13px;
    background: #172138a6;
    overflow-wrap: anywhere;
  }
  .run-context div + div { border-top: 1px solid #475672; padding-top: 10px; }
  .run-context dt { color: #c6d3e9; font-size: .77rem; }
  .run-context dd { font-weight: 650; }
  .overview { display: grid; grid-template-columns: minmax(0, .94fr) minmax(0, 1.06fr); gap: 22px; }
  .panel { min-width: 0; border: 1px solid var(--line); border-radius: 17px; background: var(--surface); padding: 22px; }
  h2 { font-size: 1.13rem; line-height: 1.28; letter-spacing: -.025em; }
  .panel-heading { margin-bottom: 16px; }
  .panel-heading p { color: var(--muted); font-size: .86rem; margin-top: 4px; }
  .pass-rate { margin-bottom: 14px; }
  .pass-rate dt { color: var(--muted); font-size: .85rem; }
  .pass-rate dd { font-size: clamp(2.15rem, 4vw, 3.15rem); line-height: 1.08; font-weight: 760; letter-spacing: -.055em; }
  .outcome-bar { display: flex; gap: 3px; height: 11px; border-radius: 7px; background: #e6ede8; overflow: hidden; }
  [data-tone="green"] { --tone: var(--green); --wash: #e7f5eb; --swatch: #16835d; }
  [data-tone="red"] { --tone: var(--red); --wash: #fcebf0; --swatch: #ba4663; }
  [data-tone="amber"] { --tone: var(--amber); --wash: #fff1d9; --swatch: #d1932c; }
  [data-tone="gray"] { --tone: var(--gray); --wash: #eef2ef; --swatch: #8d9d96; }
  [data-tone="blue"] { --tone: var(--blue); --wash: #e9f1fb; --swatch: #4778a8; }
  .outcome-bar span, .dot { background: var(--swatch); }
  .dot { display: inline-block; flex: 0 0 8px; width: 8px; height: 8px; border-radius: 50%; }
  .outcome-counts, .comparison { display: grid; margin-top: 15px; gap: 8px; }
  .outcome-counts { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .comparison { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .outcome-counts div, .comparison div { background: #f4f7f4; border-radius: 8px; padding: 8px 10px; }
  .comparison div { background: #fff; border: 1px solid var(--line); }
  .outcome-counts dt, .comparison dt { display: flex; align-items: center; gap: 5px; font-size: .77rem; color: var(--muted); }
  .outcome-counts dd, .comparison dd { font-size: 1.16rem; font-weight: 700; line-height: 1.35; }
  .check-list { margin: 0; padding: 0; list-style: none; }
  .check {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(88px, auto) 62px;
    align-items: center;
    gap: 9px;
    min-height: 35px;
    border-top: 1px solid var(--line);
    font-size: .84rem;
  }
  .check-name { overflow-wrap: anywhere; }
  .check-values { display: flex; flex-wrap: wrap; gap: 3px 6px; justify-content: flex-end; color: var(--muted); }
  .check-values strong { color: var(--ink); }
  .check .badge { justify-self: end; }
  .badge {
    display: inline-flex;
    align-items: center;
    border-radius: 99px;
    background: var(--wash);
    color: var(--tone);
    padding: 3px 8px;
    font-size: .75rem;
    font-weight: 700;
    line-height: 1.4;
  }
  .filters { display: flex; flex-wrap: wrap; align-items: end; gap: 10px; margin-bottom: 10px; }
  .filters label { flex: 1 1 135px; display: grid; gap: 4px; font-size: .8rem; font-weight: 650; }
  .filters .search { flex: 3 1 245px; }
  input, select {
    width: 100%;
    min-width: 0;
    min-height: 43px;
    border: 1px solid #b5c4ba;
    border-radius: 8px;
    background: #fff;
    color: var(--ink);
    padding: 7px 10px;
    font: inherit;
    font-size: .9rem;
    font-weight: 450;
  }
  input::placeholder { color: var(--muted); }
  .filter-feedback { display: flex; align-items: center; justify-content: space-between; min-height: 32px; margin-bottom: 6px; }
  .result-count { color: var(--muted); font-size: .82rem; }
  #clear-filters { border: 0; background: transparent; padding: 5px; font: inherit; font-size: .84rem; color: var(--accent); text-decoration: underline; cursor: pointer; }
  [id] { scroll-margin-top: 12px; }
  .table-wrap { overflow: auto; border: 1px solid var(--line); border-radius: 10px; }
  table { width: 100%; text-align: left; border-collapse: collapse; font-size: .85rem; }
  thead { background: #f4f7f4; color: #3b4e43; }
  th, td { padding: 9px 11px; vertical-align: middle; }
  tbody tr { border-top: 1px solid var(--line); }
  tbody th { width: 43%; font-weight: 550; overflow-wrap: anywhere; }
  tbody tr:hover { background: #f8faf8; }
  tbody th small { display: block; color: var(--muted); font-size: .77rem; font-weight: 450; }
  tbody td { overflow-wrap: anywhere; }
  td.numeric, th.numeric { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .empty { color: var(--muted); text-align: center; padding: 25px 10px; }
  @media (max-width: 800px) {
    .overview { grid-template-columns: minmax(0, 1fr); gap: 14px; }
    main { gap: 14px; }
  }
  @media (max-width: 530px) {
    .masthead-inner, main { width: calc(100% - 26px); }
    .masthead-inner { min-height: 54px; }
    .hero { grid-template-columns: minmax(0, 1fr); gap: 18px; border-radius: 15px; }
    .panel { padding: 15px; }
    .comparison, .outcome-counts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .section-nav { gap: 12px; }
    .table-wrap table { display: block; }
    .table-wrap thead { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
    .table-wrap tbody { display: block; }
    .table-wrap tbody tr[data-test] { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 14px; }
    .table-wrap tbody th { width: auto; grid-column: 1 / -1; padding: 0 0 5px; text-align: left; }
    .table-wrap td[data-field] { padding: 0; text-align: left; }
    td[data-field]::before { content: attr(data-field); display: block; color: var(--muted); font-size: .72rem; }
  }
  @media print {
    :root { background: #fff; }
    main, .masthead-inner { width: 100%; }
    .filters { display: none !important; }
    .hero, .run-context { background: #fff; color: var(--ink); border: 1px solid var(--line); }
    .hero p, .run-context dt { color: var(--muted); }
    .table-wrap { overflow: visible; }
    .table-wrap table { min-width: 0; }
  }
`;

const filterScript = `
  (() => {
    const filters = document.getElementById('test-filters');
    if (!filters) return;

    const query = document.getElementById('query');
    const status = document.getElementById('status');
    const change = document.getElementById('change');
    const noMatches = document.getElementById('no-matches');
    const resultCount = document.getElementById('result-count');
    const clear = document.getElementById('clear-filters');
    const rows = Array.from(document.querySelectorAll('#current-evidence tr[data-test]'), (row) => ({
      row,
      searchText: [row.dataset.testId, row.cells[0].textContent, row.cells[1].textContent].join(' ').toLocaleLowerCase(),
    }));
    const formatNumber = new Intl.NumberFormat('en');

    function updateFilters() {
      const terms = query.value.toLocaleLowerCase().trim().split(/\\s+/).filter(Boolean);
      let matches = 0;
      for (const { row, searchText } of rows) {
        const statusMatches = !status.value || row.dataset.status === status.value;
        const changeMatches = !change?.value || row.dataset.change === change.value;
        const searchMatches = terms.every((term) => searchText.includes(term));
        row.hidden = !(statusMatches && changeMatches && searchMatches);
        if (!row.hidden) matches++;
      }

      noMatches.hidden = matches !== 0;
      clear.hidden = !query.value && !status.value && !change?.value;
      resultCount.textContent = matches === rows.length
        ? formatNumber.format(rows.length) + (rows.length === 1 ? ' test' : ' tests')
        : formatNumber.format(matches) + ' of ' + formatNumber.format(rows.length) + ' tests';
    }

    query.addEventListener('input', updateFilters);
    status.addEventListener('change', updateFilters);
    change?.addEventListener('change', updateFilters);
    function selectStatus(value) {
      query.value = '';
      status.value = value;
      if (change) change.value = '';
      updateFilters();
    }
    clear.addEventListener('click', () => { selectStatus(''); query.focus(); });
    for (const link of document.querySelectorAll('a[data-review-status]')) {
      link.addEventListener('click', () => selectStatus(link.dataset.reviewStatus));
    }
    filters.hidden = false;
    updateFilters();
  })();
`;

export function renderHtml(result) {
  const { currentName, baselineName, decision, summary, checks, tests, removedTests } = result;
  const blocked = decision === 'BLOCK';
  const hasBaseline = baselineName != null;
  const failedChecks = checks.filter((check) => !check.passed).length;
  const policySummary = failedChecks
    ? `${failedChecks} of ${checks.length} policy checks missed their thresholds.`
    : `All ${checks.length} policy checks passed.`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ReleaseLens · ${escapeHtml(currentName)}</title>
  <style>${styles}</style>
</head>
<body>
  <header class="masthead">
    <div class="masthead-inner">
      <div class="brand"><span class="brand-mark" aria-hidden="true"></span>ReleaseLens</div>
      <nav class="section-nav" aria-label="Report sections"><a href="#gate-title">Policy checks</a><a href="#current-evidence">Evidence</a></nav>
    </div>
  </header>
  <main>
    <section class="hero" aria-labelledby="release-title">
      <div>
        <span class="decision"${blocked ? ' data-blocked' : ''}>${blocked ? 'BLOCK' : 'PASS'}</span>
        <h1 id="release-title">${blocked ? 'Release blocked' : 'Ready to release'}</h1>
        <p>${policySummary}</p>
        ${renderReviewLinks(summary)}
      </div>
      <dl class="run-context">
        <div><dt>Current run</dt><dd>${escapeHtml(currentName)}</dd></div>
        ${hasBaseline ? `<div><dt>Baseline</dt><dd>${escapeHtml(baselineName)}</dd></div>` : ''}
      </dl>
    </section>
    <div class="overview">
      <section class="panel" aria-labelledby="outcomes-title">
        <div class="panel-heading">
          <h2 id="outcomes-title">Test outcomes</h2>
          <p>${numberFormat.format(summary.total)} ${summary.total === 1 ? 'test' : 'tests'} in the current run</p>
        </div>
        <dl class="pass-rate">
          <dt>Clean pass rate</dt>
          <dd>${formatSummaryPassRate(summary.passRate)}</dd>
        </dl>
        ${renderOutcomeBar(summary)}
        <dl class="outcome-counts">${renderOutcomeCounts(summary)}</dl>
        ${hasBaseline ? renderComparison(summary) : ''}
      </section>
      <section class="panel" aria-labelledby="gate-title">
        <div class="panel-heading">
          <h2 id="gate-title">Quality gate</h2>
          <p>Actual results and policy thresholds</p>
        </div>
        <ul class="check-list">${renderChecks(checks)}</ul>
      </section>
    </div>
    <section class="panel evidence" id="current-evidence" tabindex="-1" aria-labelledby="evidence-title">
      <div class="panel-heading"><h2 id="evidence-title">Test evidence</h2></div>
      ${renderEvidence(tests, hasBaseline)}
    </section>
    ${renderRemoved(removedTests)}
  </main>
  <script>${filterScript}</script>
</body>
</html>
`;
}
