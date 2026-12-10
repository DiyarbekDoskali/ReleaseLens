# QA case study · Checkout release candidate

## Release risk

Checkout promises free shipping at a post-discount subtotal of $50 or more. A threshold mistake can overcharge a customer even when ordinary cart totals look correct. Pricing uses integer cents so the boundary has an exact representation.

## Test design

| Risk | Coverage | Expected result |
| --- | --- | --- |
| Off-by-one threshold | `PRICE-02`, `PRICE-03`, `PRICE-04` | Below $50 costs $5.99. Exactly $50 and above cost $0. |
| Discount order | `PRICE-05` | A 10% coupon on $50 reduces the shipping-eligible subtotal to $45. |
| Wrong client quote | `HTTP-01`, `HTTP-02` | The quote returns the contracted JSON fields and the correct total. |
| Bad cart or coupon | `PRICE-06`, `PRICE-07`, `HTTP-03`, `HTTP-05` | Unknown products, empty carts, unknown coupons, and zero quantities produce defined errors. |
| Malformed request or unknown route | `HTTP-04`, `HTTP-06` | Invalid JSON returns 400 and a missing route returns 404. |

[Pricing unit tests](../demo/pricing.scenarios.mjs) call the calculation directly. [HTTP contract tests](../demo/http.scenarios.mjs) use standard Request and Response objects to exercise routing, JSON serialization, headers, and status codes in process.

## Defect and release decision

**Reproduce.** Generate the regression candidate with `node demo/generate.mjs`. Its contract test submits two $25 mugs to `POST /quote` with no coupon.

| Field | Expected | Candidate |
| --- | ---: | ---: |
| Subtotal | $50.00 | $50.00 |
| Shipping | $0.00 | $5.99 |
| Total | $50.00 | $55.99 |

**Root cause.** The candidate uses `>` at the threshold. `PRICE-03` isolates the fee error and `HTTP-02` shows it reaches the customer-facing total.

**Coverage change.** The candidate skips the previously passing coupon contract check and omits the empty-cart unit check. The new zero-quantity check passes. The report records each change separately.

**Resolution.** The fixed candidate restores inclusive comparison, runs both missing checks, and retains the new quantity test. The regression candidate blocks with two failures and three baseline regressions, including the skip. The fixed candidate passes with 13 clean results. [Blocked report](../examples/blocked.html)

## Verification of ReleaseLens

The project tests cover threshold enforcement, malformed evidence, exit codes, Playwright retry normalization, baseline identity, and dashboard filtering. The CI workflow also exercises both checkout candidates, so a change that always returns pass or always returns block fails the build.
