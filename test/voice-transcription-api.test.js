const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const createVoiceTranscriptionHandler = require('../voice-transcription-api');

const origin = 'https://drdarsun.ru';
const env = {
    CLOUDFLARE_ACCOUNT_ID: 'account-id',
    CLOUDFLARE_API_TOKEN: 'api-token'
};

async function withHandler(options, run) {
    const app = express();
    app.post(
        '/transcribe',
        express.raw({ type: 'audio/*', limit: '2mb' }),
        createVoiceTranscriptionHandler({
            isOriginAllowed: candidate => candidate === origin,
            ...options
        })
    );
    const server = app.listen(0);
    await once(server, 'listening');
    try {
        await run(`http://127.0.0.1:${server.address().port}/transcribe`);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
}

test('voice transcription forwards bounded audio to Cloudflare and returns recognized text', async () => {
    const audio = Buffer.from([1, 2, 3, 4]);
    let providerRequest;
    await withHandler({
        env,
        fetch: async (url, init) => {
            providerRequest = { url: String(url), init };
            return Response.json({ success: true, result: { text: 'Подбери масло для салата' } });
        }
    }, async url => {
        const response = await fetch(url, {
            method: 'POST',
            headers: { Origin: origin, 'Content-Type': 'audio/webm;codecs=opus' },
            body: audio
        });
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { text: 'Подбери масло для салата' });
    });

    assert.match(providerRequest.url, /\/ai\/run\/@cf\/openai\/whisper$/);
    assert.equal(providerRequest.init.headers.Authorization, 'Bearer api-token');
    assert.equal(providerRequest.init.headers['Content-Type'], 'application/octet-stream');
    assert.deepEqual(providerRequest.init.body, audio);
});

test('voice transcription rejects unapproved origins before contacting the provider', async () => {
    let providerCalled = false;
    await withHandler({
        env,
        fetch: async () => {
            providerCalled = true;
            return Response.json({ success: true, result: { text: 'hello' } });
        }
    }, async url => {
        const response = await fetch(url, {
            method: 'POST',
            headers: { Origin: 'https://attacker.example', 'Content-Type': 'audio/webm' },
            body: Buffer.from([1, 2, 3])
        });
        assert.equal(response.status, 403);
    });
    assert.equal(providerCalled, false);
});

test('voice transcription reports missing provider configuration instead of attempting a request', async () => {
    await withHandler({
        env: {},
        fetch: async () => {
            throw new Error('Provider must not be called without configuration.');
        }
    }, async url => {
        const response = await fetch(url, {
            method: 'POST',
            headers: { Origin: origin, 'Content-Type': 'audio/webm' },
            body: Buffer.from([1, 2, 3])
        });
        assert.equal(response.status, 503);
        assert.match((await response.json()).error, /не настроен/i);
    });
});
