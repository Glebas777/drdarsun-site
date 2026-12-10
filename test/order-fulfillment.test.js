const test = require('node:test');
const assert = require('node:assert/strict');
const { getProductFulfillment } = require('../order-fulfillment');

test('short-lived and explicitly perishable products require production after order', () => {
    assert.deepEqual(getProductFulfillment({
        is_perishable: false,
        made_to_order: false,
        shelf_life_months: 1
    }), {
        is_perishable: true,
        made_to_order: true
    });
    assert.deepEqual(getProductFulfillment({
        is_perishable: true,
        made_to_order: false,
        shelf_life_months: 6
    }), {
        is_perishable: true,
        made_to_order: true
    });
});

test('long-life products remain standard orders unless explicitly made to order', () => {
    assert.deepEqual(getProductFulfillment({
        is_perishable: false,
        made_to_order: false,
        shelf_life_months: 6
    }), {
        is_perishable: false,
        made_to_order: false
    });
    assert.deepEqual(getProductFulfillment({
        is_perishable: false,
        made_to_order: true,
        shelf_life_months: 6
    }), {
        is_perishable: false,
        made_to_order: true
    });
});
