const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { once } = require('node:events');
const createOAuthCallbacksRouter = require('../oauth-callbacks');

const state = 'a'.repeat(64);

async function requestCallback(provider) {
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (url, init = {}) => {
        const parsedUrl = new URL(String(url));
        requests.push({ url: parsedUrl, init });
        if (parsedUrl.pathname.endsWith('/token')) {
            return Response.json({ access_token: `${provider}-access-token` });
        }
        if (provider === 'google' && parsedUrl.pathname.endsWith('/userinfo')) {
            return Response.json({ email: 'person@example.com', name: 'Test User', verified_email: true });
        }
        if (provider === 'yandex' && parsedUrl.pathname.endsWith('/info')) {
            return Response.json({ default_email: 'person@example.com', real_name: 'Test User' });
        }
        if (parsedUrl.pathname.endsWith('/auth/v1/admin/generate_link')) {
            return Response.json({ hashed_token: 'test-token-hash' });
        }
        throw new Error(`Unexpected OAuth request: ${parsedUrl.href}`);
    };

    const app = express();
    app.use('/auth/v1', createOAuthCallbacksRouter({
        env: {
            SUPABASE_URL: 'https://supabase.example',
            SUPABASE_SERVICE_ROLE_KEY: 'service-key',
            GOOGLE_CLIENT_SECRET: 'google-secret',
            YANDEX_CLIENT_ID: 'yandex-client',
            YANDEX_SECRET_ID: 'yandex-secret'
        }
    }));
    const server = app.listen(0);
    await once(server, 'listening');

    try {
        const result = await new Promise((resolve, reject) => {
            const url = `http://127.0.0.1:${server.address().port}/auth/v1/callback/${provider}?code=test-code&state=${state}`;
            const request = http.get(url, response => {
                response.resume();
                response.on('end', () => resolve({
                    statusCode: response.statusCode,
                    location: response.headers.location
                }));
            });
            request.on('error', reject);
        });
        return { ...result, requests };
    } finally {
        globalThis.fetch = originalFetch;
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
}

for (const provider of ['google', 'yandex']) {
    test(`${provider} OAuth callback uses the built-in fetch and redirects with a validated login token`, async () => {
        const result = await requestCallback(provider);
        assert.equal(result.statusCode, 302);
        const redirect = new URL(result.location);
        assert.equal(redirect.origin, 'https://drdarsun.ru');
        assert.equal(redirect.pathname, '/auth/confirm.html');
        assert.equal(redirect.searchParams.get('token_hash'), 'test-token-hash');
        assert.equal(redirect.searchParams.get('provider'), provider);
        assert.equal(redirect.searchParams.get('state'), state);
        assert.equal(result.requests.length, 3);
    });
}
