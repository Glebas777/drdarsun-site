const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const createTelegramIntegrationRouter = require('../telegram-integration');

const factoryId = '123e4567-e89b-42d3-a456-426614174001';
const orderId = '42';

async function withRouter(fetchImpl, run) {
    const app = express();
    app.use(express.json());
    app.use('/api/telegram', createTelegramIntegrationRouter({
        env: {
            ADMIN_BOT_TOKEN: 'admin-token',
            MY_CHAT_ID: '123456789',
            SUPABASE_URL: 'https://database.example',
            SUPABASE_SERVICE_ROLE_KEY: 'service-key'
        },
        fetch: fetchImpl
    }));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        await run(`http://127.0.0.1:${server.address().port}/api/telegram`);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
}

const headers = {
    Authorization: 'Bearer admin-token',
    'X-Telegram-Chat-Id': '123456789',
    'Content-Type': 'application/json'
};

test('only the configured admin owner can create a factory through an existing account', async () => {
    let created;
    await withRouter(async (url, init = {}) => {
        const target = String(url);
        if (target.endsWith('/rest/v1/rpc/create_managed_factory')) {
            created = JSON.parse(init.body);
            return Response.json([{
                factory_id: factoryId,
                factory_name: 'Маслобойня',
                factory_user_id: '123e4567-e89b-42d3-a456-426614174002'
            }]);
        }
        if (target.includes('/rest/v1/telegram_admin_audit')) return Response.json(null);
        throw new Error(`Unexpected request: ${target}`);
    }, async baseUrl => {
        const forbidden = await fetch(`${baseUrl}/admin/factories`, {
            method: 'POST',
            headers: { ...headers, 'X-Telegram-Chat-Id': '987654321' },
            body: JSON.stringify({ name: 'Маслобойня', email: 'factory@example.com' })
        });
        assert.equal(forbidden.status, 403);

        const invalid = await fetch(`${baseUrl}/admin/factories`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ name: 'A', email: 'not-an-email' })
        });
        assert.equal(invalid.status, 400);
        assert.equal(created, undefined);

        const response = await fetch(`${baseUrl}/admin/factories`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ name: 'Маслобойня', email: 'factory@example.com' })
        });
        assert.equal(response.status, 201);
        assert.deepEqual(created, { p_name: 'Маслобойня', p_email: 'factory@example.com' });
        assert.equal((await response.json()).factory.factory_id, factoryId);
    });
});

test('admin product creation preserves the perishable, made-to-order setting', async () => {
    let savedProduct;
    await withRouter(async (url, init = {}) => {
        const target = String(url);
        if (target.includes('/rest/v1/products?select=id,name,price,description,category,image_url,volume,packaging_type,pressing_type,shelf_life_months,is_perishable,made_to_order')) {
            savedProduct = JSON.parse(init.body);
            return Response.json([{ id: 'perishable-product', ...savedProduct }]);
        }
        if (target.includes('/rest/v1/telegram_admin_audit')) return Response.json(null);
        throw new Error(`Unexpected request: ${target}`);
    }, async baseUrl => {
        const response = await fetch(`${baseUrl}/panel/products`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                kind: 'hummus',
                name: 'Свежий хумус',
                category: 'Хумус',
                description: '',
                image_url: 'assets/images/encyclopedia/hummus.svg',
                price: 500,
                volume: '200 г',
                packaging_type: 'Банка',
                pressing_type: 'Приготовление по рецептуре',
                shelf_life_months: 6,
                is_perishable: true
            })
        });
        assert.equal(response.status, 201);
        assert.equal(savedProduct.is_perishable, true);
        assert.equal(savedProduct.made_to_order, true);
        assert.equal((await response.json()).product.name, 'Свежий хумус');
    });
});

test('factory assignment only shares the order number and item list, not customer details', async () => {
    let savedJob;
    await withRouter(async (url, init = {}) => {
        const target = String(url);
        if (target.includes('/rest/v1/orders?select=id,items,status,payment_method&id=')) {
            return Response.json([{
                id: orderId,
                items: [
                    { name: 'Урбеч свежий', quantity: 1, is_perishable: true, made_to_order: true },
                    { name: 'Масло длительного хранения', quantity: 2, is_perishable: false, made_to_order: false }
                ],
                status: 'paid',
                payment_method: 'card',
                customer_name: 'Покупатель',
                delivery_address: 'Скрытый адрес'
            }]);
        }
        if (target.includes('/rest/v1/factories?select=id,status&id=')) return Response.json([{ id: factoryId, status: 'active' }]);
        if (target.includes('/rest/v1/production_jobs?select=id,order_id,factory_id,items,status,created_at')) {
            savedJob = JSON.parse(init.body);
            return Response.json([{ id: '123e4567-e89b-42d3-a456-426614174003', ...savedJob }]);
        }
        if (target.includes('/rest/v1/telegram_admin_audit')) return Response.json(null);
        throw new Error(`Unexpected request: ${target}`);
    }, async baseUrl => {
        const response = await fetch(`${baseUrl}/admin/production/jobs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ order_id: orderId, factory_id: factoryId })
        });
        assert.equal(response.status, 201);
        assert.deepEqual(savedJob, {
            order_id: orderId,
            factory_id: factoryId,
            items: [{ name: 'Урбеч свежий', quantity: 1, is_perishable: true, made_to_order: true }],
            status: 'queued'
        });
        assert.equal('customer_name' in savedJob, false);
        assert.equal('delivery_address' in savedJob, false);
    });
});

test('ordinary long-life orders cannot be assigned to production', async () => {
    let productionJobCreated = false;
    await withRouter(async (url, init = {}) => {
        const target = String(url);
        if (target.includes('/rest/v1/orders?select=id,items,status,payment_method&id=')) {
            return Response.json([{
                id: orderId,
                items: [{ name: 'Масло длительного хранения', quantity: 1, is_perishable: false, made_to_order: false }],
                status: 'paid',
                payment_method: 'card'
            }]);
        }
        if (target.includes('/rest/v1/factories?select=id,status&id=')) return Response.json([{ id: factoryId, status: 'active' }]);
        if (target.includes('/rest/v1/production_jobs')) productionJobCreated = true;
        if (target.includes('/rest/v1/telegram_admin_audit')) return Response.json(null);
        throw new Error(`Unexpected request: ${target}`);
    }, async baseUrl => {
        const response = await fetch(`${baseUrl}/admin/production/jobs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ order_id: orderId, factory_id: factoryId })
        });
        assert.equal(response.status, 409);
        assert.equal(productionJobCreated, false);
    });
});

test('admin production queue excludes orders without made-to-order items', async () => {
    await withRouter(async url => {
        const target = String(url);
        if (target.includes('/rest/v1/orders?select=id,items,status,payment_method,created_at')) {
            return Response.json([
                {
                    id: '41',
                    items: [{ name: 'Масло', made_to_order: false, is_perishable: false }],
                    status: 'paid',
                    payment_method: 'card'
                },
                {
                    id: orderId,
                    items: [
                        { name: 'Масло', made_to_order: false, is_perishable: false },
                        { name: 'Свежий хумус', made_to_order: true, is_perishable: true }
                    ],
                    status: 'paid',
                    payment_method: 'card'
                }
            ]);
        }
        if (target.includes('/rest/v1/production_jobs?select=id,order_id,factory_id,items,status,created_at,updated_at')) {
            return Response.json([]);
        }
        if (target.includes('/rest/v1/production_jobs?select=order_id')) return Response.json([]);
        throw new Error(`Unexpected request: ${target}`);
    }, async baseUrl => {
        const response = await fetch(`${baseUrl}/admin/production/queue`, { headers });
        assert.equal(response.status, 200);
        const result = await response.json();
        assert.deepEqual(result.orders.map(order => order.id), [orderId]);
        assert.deepEqual(result.orders[0].items.map(item => item.name), ['Масло', 'Свежий хумус']);
    });
});
