const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeIngredients, calculateAdvance, isValidPhone } = require('../custom-blend-validation');

test('blend ingredients require 2-4 unique product IDs totaling exactly 100%', () => {
    assert.deepEqual(normalizeIngredients([
        { product_id: 'flax-oil', percentage: 65 },
        { product_id: 'walnut-oil', percentage: 35 }
    ]), [
        { product_id: 'flax-oil', percentage: 65 },
        { product_id: 'walnut-oil', percentage: 35 }
    ]);
    assert.equal(normalizeIngredients([{ product_id: 'one', percentage: 100 }]), null);
    assert.equal(normalizeIngredients([
        { product_id: 'one', percentage: 60 },
        { product_id: 'one', percentage: 40 }
    ]), null);
    assert.equal(normalizeIngredients([
        { product_id: 'one', percentage: 60 },
        { product_id: 'two', percentage: 39 }
    ]), null);
    assert.equal(normalizeIngredients([
        { product_id: 'one', percentage: 97 },
        { product_id: 'two', percentage: 1 },
        { product_id: 'three', percentage: 1 },
        { product_id: 'four', percentage: 1 }
    ]), null);
});

test('advance calculation rounds to kopeks and rejects invalid quote inputs', () => {
    assert.equal(calculateAdvance(1000), 300);
    assert.equal(calculateAdvance(999.99), 300);
    assert.equal(calculateAdvance(0), null);
    assert.equal(calculateAdvance(1000, 0), null);
});

test('phone validation accepts international display formats only with 10-15 digits', () => {
    assert.equal(isValidPhone('+7 (999) 123-45-67'), true);
    assert.equal(isValidPhone('9991234567'), true);
    assert.equal(isValidPhone('1234567'), false);
    assert.equal(isValidPhone('+7 999 abc 1234'), false);
});
