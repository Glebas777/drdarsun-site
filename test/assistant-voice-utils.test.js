const test = require('node:test');
const assert = require('node:assert/strict');

test('voice transcript removes repeated words and overlapping repeated phrases', async () => {
    const { normalizeRecognizedSpeech } = await import('../js/assistant-voice-utils.mjs');
    assert.equal(normalizeRecognizedSpeech('Привет привет, как дела?'), 'Привет как дела?');
    assert.equal(
        normalizeRecognizedSpeech('Подбери мне масло подбери мне масло для салата'),
        'Подбери мне масло для салата'
    );
    assert.equal(
        normalizeRecognizedSpeech('Проверь, пожалуйста. Проверь, пожалуйста.'),
        'Проверь, пожалуйста.'
    );
});

test('voice recognition errors explain microphone, network, and speech failures', async () => {
    const { getVoiceRecognitionErrorMessage } = await import('../js/assistant-voice-utils.mjs');
    assert.match(getVoiceRecognitionErrorMessage('not-allowed'), /доступ к микрофону/);
    assert.match(getVoiceRecognitionErrorMessage('network'), /Введите сообщение текстом/);
    assert.match(getVoiceRecognitionErrorMessage('no-speech'), /Речь не распознана/);
});
