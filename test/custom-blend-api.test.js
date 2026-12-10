const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const createCustomBlendApi = require('../custom-blend-api');

const userId = '00000000-0000-4000-8000-000000000001';
const requestId = '00000000-0000-4000-8000-000000000002';

async function withRouter(options, run) {
    const app = express();
    app.use(express.json());
    app.use('/api/custom-blends', createCustomBlendApi(options));
    const server = app.listen(0);
    await once(server, 'listening');
    try {
        await run(`http://127.0.0.1:${server.address().port}/api/custom-blends`);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
}

function createAuthResponse() {
    return Response.json({ id: userId, email: 'customer@example.com' });
}

test('custom blend catalog and request creation require an authenticated account', async () => {
    await withRouter({ env: {} }, async baseUrl => {
        const [catalog, requests] = await Promise.all([
            fetch(`${baseUrl}/products`),
            fetch(`${baseUrl}/requests`, { method: 'POST' })
        ]);
        assert.deepEqual([catalog.status, requests.status], [401, 401]);
    });
});

test('customer request saves only a validated 2-4 oil blend with an idempotency key', async () => {
    let insertedRequest;
    await withRouter({
        env: {
            SUPABASE_URL: 'https://supabase.example',
            SUPABASE_ANON_KEY: 'anon-key',
            SUPABASE_SERVICE_ROLE_KEY: 'service-key'
        },
        fetch: async (url, init = {}) => {
            const target = String(url);
            if (target.endsWith('/auth/v1/user')) return createAuthResponse();
            if (target.includes('/rest/v1/custom_blend_requests?') && init.method !== 'POST') {
                return Response.json([]);
            }
            if (target.includes('/rest/v1/products?')) {
                return Response.json([
                    { id: 'oil-a', name: 'Масло льняное', category: 'Масла', price: 500 },
                    { id: 'oil-b', name: 'Масло тыквенное', category: 'Масла', price: 700 }
                ]);
            }
            if (target.includes('/rest/v1/custom_blend_requests?') && init.method === 'POST') {
                insertedRequest = JSON.parse(init.body);
                return Response.json([{
                    id: requestId,
                    request_id: insertedRequest.request_id,
                    status: 'pending_quote',
                    created_at: '2025-01-01T00:00:00Z'
                }]);
            }
            throw new Error(`Unexpected request: ${target}`);
        }
    }, async baseUrl => {
        const response = await fetch(`${baseUrl}/requests`, {
            method: 'POST',
            headers: {
                Authorization: 'Bearer user-session-token',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                request_id: '00000000-0000-4000-8000-000000000003',
                customer_name: 'Покупатель',
                customer_phone: '+7 999 123-45-67',
                delivery_address: 'Москва, улица Тестовая, 1',
                total_volume_ml: 500,
                ingredients: [
                    { product_id: 'oil-a', percentage: 60 },
                    { product_id: 'oil-b', percentage: 40 }
                ],
                notes: ''
            })
        });
        assert.equal(response.status, 201);
        assert.equal(response.headers.get('cache-control'), 'private, no-store');
        assert.equal(insertedRequest.user_id, userId);
        assert.equal(insertedRequest.status, 'pending_quote');
        assert.deepEqual(insertedRequest.ingredients, [
            { product_id: 'oil-a', percentage: 60 },
            { product_id: 'oil-b', percentage: 40 }
        ]);
        assert.equal((await response.json()).request.id, requestId);
    });
});

test('custom blend request rejects invalid composition before accessing product data', async () => {
    let productsRequested = false;
    await withRouter({
        env: {
            SUPABASE_URL: 'https://supabase.example',
            SUPABASE_ANON_KEY: 'anon-key',
            SUPABASE_SERVICE_ROLE_KEY: 'service-key'
        },
        fetch: async url => {
            if (String(url).endsWith('/auth/v1/user')) return createAuthResponse();
            productsRequested = true;
            throw new Error('Invalid composition must be rejected before product lookup.');
        }
    }, async baseUrl => {
        const response = await fetch(`${baseUrl}/requests`, {
            method: 'POST',
            headers: {
                Authorization: 'Bearer user-session-token',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                request_id: '00000000-0000-4000-8000-000000000003',
                customer_name: 'Покупатель',
                customer_phone: '+7 999 123-45-67',
                delivery_address: 'Москва, улица Тестовая, 1',
                total_volume_ml: 500,
                ingredients: [
                    { product_id: 'oil-a', percentage: 70 },
                    { product_id: 'oil-b', percentage: 40 }
                ]
            })
        });
        assert.equal(response.status, 400);
        assert.equal(productsRequested, false);
    });
});
