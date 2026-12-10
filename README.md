# ReleaseLens

ReleaseLens helps a QA engineer decide whether a release is ready to ship. It compares a candidate’s test results with a known-good run, checks them against the team’s release policy, and generates a searchable HTML report showing which tests changed. It accepts Playwright JSON and a small runner-neutral JSON format.

The checkout demo starts with a customer buying two $25 mugs. The order qualifies for free shipping, but a change from `>=` to `>` adds a $5.99 fee. A pricing unit test catches the boundary error, and an HTTP contract test confirms that the quote returns **$55.99**. ReleaseLens blocks the candidate. After the fix, all 13 checkout tests pass and the same policy approves the release.

[Sample HTML report](examples/blocked.html) · [Sample JSON decision](examples/blocked.json) · [QA case study](docs/qa-case-study.md)

![ReleaseLens dashboard showing a blocked checkout release, policy thresholds, and test evidence](examples/dashboard.png)

## QA skills demonstrated

| Skill | Evidence in this project |
| --- | --- |
| Boundary-value analysis | Test carts below, exactly at, and above $50, then check how applying a coupon affects shipping eligibility. [Pricing tests](demo/pricing.scenarios.mjs) |
| API contract testing | Verify customer-facing totals, JSON fields, HTTP status codes, and error responses for invalid inputs. [Checkout contract tests](demo/http.scenarios.mjs) |
| Regression analysis | Match test IDs across releases to identify newly failing, skipped, and removed checks. Track passes that required a retry separately from clean passes. [Example decision](examples/blocked.json) |
| CI automation | Exercise both release decisions on Linux and Windows. The workflow expects the faulty candidate to block, requires the fixed candidate to pass, and saves the reports for review. [GitHub Actions workflow](.github/workflows/qa.yml) |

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
