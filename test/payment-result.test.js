const test = require('node:test');
const assert = require('node:assert/strict');

test('confirmed payment moves to the success page only once', async () => {
    const { getPaymentResultAction } = await import('../js/payment-result-state.mjs');
    assert.equal(getPaymentResultAction('succeeded', 'payment-pending.html'), 'redirect-success');
    assert.equal(getPaymentResultAction('succeeded', 'payment-success.html'), 'show-success');
});

test('failed or canceled payment moves to the failure page only once', async () => {
    const { getPaymentResultAction } = await import('../js/payment-result-state.mjs');
    assert.equal(getPaymentResultAction('canceled', 'payment-pending.html'), 'redirect-failure');
    assert.equal(getPaymentResultAction('failed', 'payment-fail.html'), 'show-failure');
});

test('unknown payment status remains in a pending state', async () => {
    const { getPaymentResultAction } = await import('../js/payment-result-state.mjs');
    assert.equal(getPaymentResultAction('pending', 'payment-success.html'), 'show-pending');
    assert.equal(getPaymentResultAction(null, 'payment-pending.html'), 'show-pending');
});
