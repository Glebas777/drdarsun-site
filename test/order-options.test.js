const test = require('node:test');
const assert = require('node:assert/strict');
const getOrderOptions = require('../order-options');

test('checkout remains closed by default', () => {
    assert.deepEqual(getOrderOptions({}), { cash: false, card: false, sbp: false });
});

const database = {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'server-only-key'
};

test('checkout stays closed when required database configuration is missing', () => {
    assert.deepEqual(getOrderOptions({
        CASH_ORDERS_ENABLED: 'true',
        ONLINE_PAYMENTS_ENABLED: 'true',
        YU_KASSA_SHOP_ID: '123456',
        YU_KASSA_SECRET: 'server-only-secret'
    }), { cash: false, card: false, sbp: false });
});

test('cash-on-delivery requires the server database configuration', () => {
    assert.deepEqual(getOrderOptions({ ...database, CASH_ORDERS_ENABLED: 'true' }), {
        cash: true,
        card: false,
        sbp: false
    });
});

test('online methods require database configuration, an explicit enable flag and both YooKassa secrets', () => {
    assert.deepEqual(getOrderOptions({
        ...database,
        ONLINE_PAYMENTS_ENABLED: 'true',
        YU_KASSA_SHOP_ID: '123456',
        YU_KASSA_SECRET: 'server-only-secret'
    }), { cash: false, card: true, sbp: true });

    assert.deepEqual(getOrderOptions({
        ...database,
        ONLINE_PAYMENTS_ENABLED: 'true',
        YU_KASSA_SHOP_ID: '123456'
    }), { cash: false, card: false, sbp: false });

    assert.deepEqual(getOrderOptions({
        ...database,
        YU_KASSA_SHOP_ID: '123456',
        YU_KASSA_SECRET: 'server-only-secret'
    }), { cash: false, card: false, sbp: false });
});
