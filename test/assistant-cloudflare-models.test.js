const test = require('node:test');
const assert = require('node:assert/strict');
const getCloudflareModelCandidates = require('../assistant-cloudflare-models');

test('Cloudflare assistant model candidates prefer configured model and include current fallback once', () => {
    assert.deepEqual(
        getCloudflareModelCandidates(' @cf/custom/model '),
        ['@cf/custom/model', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']
    );
    assert.deepEqual(
        getCloudflareModelCandidates('@cf/meta/llama-3.3-70b-instruct-fp8-fast'),
        ['@cf/meta/llama-3.3-70b-instruct-fp8-fast']
    );
    assert.deepEqual(
        getCloudflareModelCandidates('  '),
        ['@cf/meta/llama-3.3-70b-instruct-fp8-fast']
    );
});
