const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const schema = fs.readFileSync(path.join(__dirname, '../database/production-workflow.sql'), 'utf8');

test('production data is private and factory users advance jobs only through ordered stages', () => {
    assert.match(schema, /set local lock_timeout = '5s'/i);
    assert.match(schema, /alter table public\.production_jobs enable row level security/i);
    assert.match(schema, /revoke all on public\.factories,[\s\S]*?from public, anon, authenticated/i);
    assert.match(schema, /where fu\.factory_id = p_factory_id and fu\.user_id = p_user_id[\s\S]*?fu\.status = 'active' and f\.status = 'active'/i);
    assert.match(schema, /current_job\.status = 'queued' and p_next_status = 'accepted'[\s\S]*?current_job\.status = 'quality_check' and p_next_status = 'ready_for_dispatch'/i);
    assert.match(schema, /status = case when payment_method = 'cash' then 'pending' else 'paid' end/i);
});
