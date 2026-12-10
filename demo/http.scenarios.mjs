import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCheckoutHandler } from './checkout.mjs';

const variant = process.argv[2] ?? 'baseline';
const regression = variant === 'regression';
const handle = createCheckoutHandler({ shippingRegression: regression });
const baseUrl = 'http://checkout.example';

async function postQuote(input) {
  const request = new Request(`${baseUrl}/quote`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof input === 'string' ? input : JSON.stringify(input),
  });
  const response = await handle(request);
  assert.match(response.headers.get('content-type'), /^application\/json\b/);
  return { status: response.status, body: await response.json() };
}

test('HTTP-01 | Returns a complete checkout quote', async () => {
  const result = await postQuote({ items: [{ sku: 'coffee', quantity: 1 }] });
  assert.deepEqual(result, {
    status: 200,
    body: { currency: 'USD', subtotalCents: 1250, discountCents: 0, shippingCents: 599, totalCents: 1849 },
  });
});

test('HTTP-02 | Quotes zero shipping at the $50 boundary', async () => {
  const result = await postQuote({ items: [{ sku: 'mug', quantity: 2 }] });
  assert.equal(result.status, 200);
  assert.equal(result.body.totalCents, 5000);
});

test('HTTP-03 | Reports an unknown coupon as a business error', {
  skip: regression && 'Simulated candidate gap: the coupon contract check was disabled',
}, async () => {
  const result = await postQuote({ items: [{ sku: 'mug', quantity: 2 }], coupon: 'EXPIRED' });
  assert.deepEqual(result, { status: 422, body: { error: 'UNKNOWN_COUPON' } });
});

test('HTTP-04 | Returns a validation message for invalid JSON', async () => {
  const result = await postQuote('{');
  assert.deepEqual(result, { status: 400, body: { error: 'INVALID_JSON' } });
});

test('HTTP-06 | Returns 404 for an unknown route', async () => {
  const response = await handle(new Request(`${baseUrl}/missing`, { method: 'POST' }));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'NOT_FOUND' });
});

if (variant !== 'baseline') {
  test('HTTP-05 | Rejects zero quantity in a cart line', async () => {
    const result = await postQuote({ items: [{ sku: 'coffee', quantity: 0 }] });
    assert.deepEqual(result, { status: 422, body: { error: 'INVALID_QUANTITY' } });
  });
}
