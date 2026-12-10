# ReleaseLens

ReleaseLens is a QA release gate that compares automated test results with a known-good run, applies configurable release criteria, and explains the decision in a standalone HTML dashboard. It accepts Playwright JSON and a small runner-neutral JSON format.

[Sample HTML report](examples/blocked.html) · [Sample JSON decision](examples/blocked.json) · [QA case study](docs/qa-case-study.md)

![ReleaseLens dashboard showing a blocked checkout release, policy thresholds, and test evidence](examples/dashboard.png)

## Run the checkout demo

Requires Node.js 22 or newer. The demo and CLI use the Node standard library, so setup takes no package install.

```sh
node --test
node demo/generate.mjs
node src/cli.mjs --current .releaselens/current.json --baseline .releaselens/baseline.json --html .releaselens/report.html --json .releaselens/decision.json
```

Open `.releaselens/report.html` in a browser. The candidate charges $5.99 in shipping at the $50 free-shipping boundary. The unit and HTTP contract tests catch the defect, and ReleaseLens returns **BLOCK**. The report also shows one skipped check, one removed check, and one new check.

```sh
node demo/generate.mjs --clean
node src/cli.mjs --current .releaselens/current.json --baseline .releaselens/baseline.json --html .releaselens/report.html
```

The fixed candidate passes all 13 checkout tests. Running the gate with `--html` again replaces the previous dashboard.

## Connect your tests

Use the full JSON reporter output from an existing Playwright suite. On PowerShell, run these commands.

```powershell
$env:PLAYWRIGHT_JSON_OUTPUT_NAME = 'playwright-current.json'
npx playwright test --reporter=json
```

Generate and save a report from a known-good revision as `playwright-baseline.json`. Use the same projects, test scope, and repetition count for both runs. A filtered, sharded, or failures-only report can make absent tests look removed. See the [Playwright JSON reporter documentation](https://playwright.dev/docs/test-reporters#json-reporter).

```sh
node src/cli.mjs --current playwright-current.json --baseline playwright-baseline.json --policy policy.json --html .releaselens/playwright.html
```

The importer keeps projects separate, adds attempt durations, and distinguishes recovered retries from a clean pass. An expected failure still counts as a failure under this gate. Skipped results include tests Playwright marks skipped when they never start. Report-level runner errors and interrupted attempts are invalid input.

For another runner, emit a UTF-8 JSON object with the run name and its test results.

```json
{
  "name": "Checkout v1.5.0",
  "tests": [
    {
      "id": "PRICE-03",
      "title": "Waives shipping at exactly $50",
      "suite": "Pricing unit tests",
      "project": "Checkout API",
      "status": "passed",
      "durationMs": 1.8
    }
  ]
}
```

Use unique, stable IDs across revisions. Supported outcomes are `passed`, `failed`, `skipped`, and `flaky` for a test that passed after an unsuccessful attempt. Supply `--json` to save a structured decision and `--html` to save the interactive report. Both output flags are optional. Omit `--baseline` to evaluate a single run without comparison.

## Release policy

Edit [policy.json](policy.json) and supply it with `--policy policy.json`. Omitted keys inherit the defaults.

| Policy key | Default | Evidence checked |
| --- | ---: | --- |
| `maxFailures` | 0 | Current failures |
| `maxFlaky` | 0 | Current passes that took a retry after failure |
| `maxRegressions` | 0 | Baseline passes now failed, flaky, or skipped |
| `maxRemoved` | 0 | Baseline tests missing from the current run |
| `maxSkipped` | 0 | Current skipped tests |
| `minPassRate` | 95 | Clean passes as a percentage of non-skipped tests |

A run must execute at least one test. Comparisons match test IDs and classify additions, removals, regressions, and recoveries. A recovery is a transition from a non-passing baseline status to a clean pass. ReleaseLens evaluates thresholds before display rounding.

| CLI exit | Meaning |
| ---: | --- |
| `0` | Pass |
| `1` | Policy block, with evidence written to requested paths |
| `2` | Invalid arguments, invalid report or policy, or file error |

## GitHub Actions

[The QA workflow](.github/workflows/qa.yml) runs the suite on Linux with Node 22 and Windows with Node 24. It expects a policy block for the regression candidate, requires a pass from the fixed candidate, and uploads both decisions and dashboards.

To publish the project, create an empty GitHub repository and run the following from the ReleaseLens directory. Replace the placeholder remote with your repository URL. [GitHub publishing guide](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)

```sh
git init -b main
git add .
git commit -m "Build ReleaseLens QA release gate"
git remote add origin https://github.com/YOUR-USERNAME/releaselens.git
git push -u origin main
```
