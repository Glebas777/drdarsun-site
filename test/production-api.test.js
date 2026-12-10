const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const createProductionApi = require('../production-api');

const userId = '123e4567-e89b-42d3-a456-426614174000';
const factoryId = '123e4567-e89b-42d3-a456-426614174001';
const jobId = '123e4567-e89b-42d3-a456-426614174002';

async function startServer(router) {
    const app = express();
    app.use(express.json());
    app.use('/api/production', router);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return {
        server,
        url: `http://127.0.0.1:${server.address().port}/api/production`
    };
}

function response(data, status = 200) {
    return Response.json(data, { status });
}

function makeFetch() {
    const requests = [];
    const fetchImpl = async (url, init = {}) => {
        const parsed = new URL(url);
        requests.push({ url: parsed, init });
        if (parsed.pathname.endsWith('/auth/v1/user')) return response({ id: userId });
        if (parsed.pathname.endsWith('/rest/v1/factory_users')) {
            return response([{
                factory_id: factoryId,
                factories: { id: factoryId, name: 'Маслобойня', status: 'active' }
            }]);
        }
        if (parsed.pathname.endsWith('/rest/v1/production_jobs') && init.method === 'PATCH') {
            return response([{ id: jobId, order_id: '42', status: 'in_production' }]);
        }
        if (parsed.pathname.endsWith('/rest/v1/production_jobs')) {
            return response([{
                id: jobId,
                order_id: '42',
                items: [{ name: 'Подсолнечное масло', quantity: 2 }],
                status: 'accepted'
            }]);
        }
        if (parsed.pathname.endsWith('/rest/v1/rpc/update_factory_production_job')) {
            return response({ id: jobId, order_id: '42', status: 'in_production' });
        }
        throw new Error(`Unexpected request: ${url}`);
    };
    fetchImpl.requests = requests;
    return fetchImpl;
}

const env = {
    SUPABASE_URL: 'https://database.example',
    SUPABASE_ANON_KEY: 'public-key',
    SUPABASE_SERVICE_ROLE_KEY: 'server-key'
};

test('factory work queue only returns production details without customer information', async t => {
    const fetchImpl = makeFetch();
    const server = await startServer(createProductionApi({ env, fetch: fetchImpl }));
    t.after(() => new Promise(resolve => server.server.close(resolve)));

    const response = await fetch(`${server.url}/jobs`, {
        headers: { Authorization: 'Bearer factory-session' }
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.factory, 'Маслобойня');
    assert.equal(body.jobs[0].order_id, '42');
    assert.equal('customer_name' in body.jobs[0], false);
    assert.equal('delivery_address' in body.jobs[0], false);
    const jobQuery = fetchImpl.requests.find(request => request.url.pathname.endsWith('/rest/v1/production_jobs'));
    assert.equal(jobQuery.url.searchParams.get('factory_id'), `eq.${factoryId}`);
    assert.equal(jobQuery.url.searchParams.get('select').includes('customer'), false);
});

test('factory status updates are forwarded only after role verification', async t => {
    const fetchImpl = makeFetch();
    const server = await startServer(createProductionApi({ env, fetch: fetchImpl }));
    t.after(() => new Promise(resolve => server.server.close(resolve)));

    const response = await fetch(`${server.url}/jobs/${jobId}`, {
        method: 'PATCH',
        headers: {
            Authorization: 'Bearer factory-session',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ status: 'in_production' })
    });
    assert.equal(response.status, 200);
    const rpc = fetchImpl.requests.find(request => request.url.pathname.endsWith('/rpc/update_factory_production_job'));
    assert.deepEqual(JSON.parse(rpc.init.body), {
        p_job_id: jobId,
        p_factory_id: factoryId,
        p_user_id: userId,
        p_next_status: 'in_production'
    });
});
