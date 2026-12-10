const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const schema = fs.readFileSync(path.join(__dirname, '../database/drdarsun-complete-schema.sql'), 'utf8');

test('Telegram webhook status constraint permits the claim function processing state', () => {
    assert.match(schema, /set local lock_timeout = '5s'/i);
    const allowedStatuses = /check\s*\(\s*status\s+in\s*\(\s*'pending'\s*,\s*'processing'\s*,\s*'completed'\s*\)\s*\)/i;
    assert.match(schema, allowedStatuses);
    assert.match(schema, /set\s+status\s*=\s*'processing'/i);
});
