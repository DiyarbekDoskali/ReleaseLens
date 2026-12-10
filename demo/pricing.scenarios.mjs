import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createCheckout } from './checkout.mjs';

const regression = process.argv[2] === 'regression';
const quote = createCheckout({ shippingRegression: regression });

test('PRICE-01 | Calculates line totals in integer cents', () => {
  const result = quote({ items: [{ sku: 'coffee', quantity: 2 }, { sku: 'mug', quantity: 1 }] });
  assert.equal(result.subtotalCents, 5000);
});

test('PRICE-02 | Charges shipping below the $50 boundary', () => {
  const result = quote({ items: [{ sku: 'mug', quantity: 1 }, { sku: 'filters', quantity: 4 }] });
  assert.equal(result.shippingCents, 599);
});

test('PRICE-03 | Waives shipping at exactly $50', () => {
  const result = quote({ items: [{ sku: 'mug', quantity: 2 }] });
  assert.equal(result.shippingCents, 0);
});

test('PRICE-04 | Waives shipping above $50', () => {
  const result = quote({ items: [{ sku: 'coffee', quantity: 5 }] });
  assert.equal(result.shippingCents, 0);
});

test('PRICE-05 | Calculates shipping after applying a coupon', () => {
  const result = quote({ items: [{ sku: 'mug', quantity: 2 }], coupon: 'WELCOME10' });
  assert.deepEqual(result, {
    currency: 'USD',
    subtotalCents: 5000,
    discountCents: 500,
    shippingCents: 599,
    totalCents: 5099,
  });
});

test('PRICE-06 | Rejects an unknown product', () => {
  assert.throws(() => quote({ items: [{ sku: 'missing', quantity: 1 }] }), {
    code: 'UNKNOWN_PRODUCT',
  });
});

if (!regression) {
  test('PRICE-07 | Rejects an empty cart', () => {
    assert.throws(() => quote({ items: [] }), { code: 'INVALID_CART' });
  });
}
