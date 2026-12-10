const { isYooKassaConfigured } = require('./yookassa-api');

function getOrderOptions(env = process.env) {
    const databaseReady = Boolean(
        String(env.SUPABASE_URL || '').trim() &&
        String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
    );
    const online = databaseReady &&
        env.ONLINE_PAYMENTS_ENABLED === 'true' &&
        isYooKassaConfigured(env);
    return {
        cash: databaseReady && env.CASH_ORDERS_ENABLED === 'true',
        card: online,
        sbp: online
    };
}

module.exports = getOrderOptions;
