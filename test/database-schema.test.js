const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const schema = fs.readFileSync(path.join(__dirname, '../database/drdarsun-complete-schema.sql'), 'utf8');

test('single additive database schema includes existing site repairs and custom blend integrity', () => {
    assert.match(schema, /add column if not exists review_text text/i);
    assert.match(schema, /telegram_webhook_updates_status_check[\s\S]*?'processing'/i);
    assert.match(schema, /alter column telegram_chat_id type text using telegram_chat_id::text/i);
    assert.match(schema, /create table if not exists public\.custom_blend_requests/i);
    assert.match(schema, /is_valid_custom_blend_ingredients/i);
    assert.match(schema, /sum\(case[\s\S]*?\) = 100/i);
    assert.match(schema, /alter table public\.custom_blend_requests enable row level security/i);
    assert.match(schema, /revoke all on public\.couriers,[\s\S]*?public\.custom_blend_requests,[\s\S]*?from public, anon, authenticated/i);
    assert.match(schema, /revoke all on public\.site_toast_notifications, public\.products,[\s\S]*?public\.orders\s+from public, anon, authenticated/i);
    assert.match(schema, /revoke all on public\.favorites, public\.wallets, public\.devices, public\.notification_settings\s+from public, anon, authenticated/i);
    assert.match(schema, /add column if not exists is_perishable boolean not null default false/i);
    assert.match(schema, /add column if not exists made_to_order boolean not null default false/i);
    assert.match(schema, /add column if not exists ingredients text/i);
    assert.match(schema, /create table if not exists public\.user_carts[\s\S]*?references auth\.users \(id\) on delete cascade/i);
    assert.match(schema, /alter table public\.user_carts enable row level security/i);
    assert.match(schema, /create policy user_carts_owner_access[\s\S]*?user_id = auth\.uid\(\)/i);
    assert.match(schema, /revoke all on public\.user_carts from public, anon, authenticated/i);
    assert.match(schema, /check \(not is_perishable or made_to_order\)/i);
    assert.match(schema, /foreach table_name in array array\['favorites', 'wallets', 'devices', 'notification_settings'\]/i);
    assert.match(schema, /create policy orders_read_own on public\.orders for select to authenticated using \(user_id = auth\.uid\(\)\)/i);
    assert.match(schema, /create policy products_public_read on public\.products for select to anon, authenticated using \(true\)/i);
    assert.match(schema, /create policy brand_reviews_approved_read on public\.brand_reviews for select to anon, authenticated using \(status = 'approved'\)/i);
    assert.match(schema, /set local lock_timeout = '5s'/i);
    assert.match(schema, /orphaned user_id values; resolve them before applying this migration/i);
});

test('database security audit is read-only and reports table grants, RLS, functions, and policies', () => {
    const audit = fs.readFileSync(path.join(__dirname, '../database/schema-security-audit.sql'), 'utf8');

    assert.match(audit, /relrowsecurity/);
    assert.match(audit, /has_table_privilege/);
    assert.match(audit, /has_function_privilege/);
    assert.match(audit, /from pg_policies/);
    assert.doesNotMatch(audit, /\b(insert|update|delete|alter|drop|create)\s+(into|table|policy|function|index)?\b/i);
});
