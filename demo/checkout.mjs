const products = new Map([
  ['coffee', 1250],
  ['mug', 2500],
  ['filters', 500],
]);

export class CheckoutError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export function createCheckout({ shippingRegression = false } = {}) {
  return function quote(input) {
    const { items, coupon } = input ?? {};
    if (!Array.isArray(items) || items.length === 0 || items.length > 20) {
      throw new CheckoutError('INVALID_CART');
    }

    let subtotalCents = 0;
    for (const item of items) {
      const { sku, quantity } = item ?? {};
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        throw new CheckoutError('INVALID_QUANTITY');
      }
      const priceCents = products.get(sku);
      if (priceCents === undefined) {
        throw new CheckoutError('UNKNOWN_PRODUCT');
      }
      subtotalCents += priceCents * quantity;
    }

    if (coupon !== undefined && coupon !== 'WELCOME10') {
      throw new CheckoutError('UNKNOWN_COUPON');
    }

    const discountCents = coupon === 'WELCOME10' ? Math.round(subtotalCents / 10) : 0;
    const discountedSubtotal = subtotalCents - discountCents;
    // The candidate raises the free-shipping boundary by one cent.
    const freeShipping = shippingRegression ? discountedSubtotal > 5000 : discountedSubtotal >= 5000;
    const shippingCents = freeShipping ? 0 : 599;

    return {
      currency: 'USD',
      subtotalCents,
      discountCents,
      shippingCents,
      totalCents: discountedSubtotal + shippingCents,
    };
  };
}

export function createCheckoutHandler(options) {
  const quote = createCheckout(options);

  return async function handle(request) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/quote') {
      return Response.json({ error: 'NOT_FOUND' }, { status: 404 });
    }

    let input;
    try {
      input = await request.json();
    } catch (error) {
      if (error instanceof SyntaxError) return Response.json({ error: 'INVALID_JSON' }, { status: 400 });
      throw error;
    }

    try {
      return Response.json(quote(input));
    } catch (error) {
      if (error instanceof CheckoutError) return Response.json({ error: error.code }, { status: 422 });
      throw error;
    }
  };
}
