const test = require('node:test');
const assert = require('node:assert/strict');

test('assistant sticker tokens become standalone message segments', async () => {
    const { splitAssistantReply } = await import('../js/assistant-message-format.mjs');
    assert.deepEqual(splitAssistantReply('Здравствуйте! :hello: Чем помочь?'), [
        { type: 'text', text: 'Здравствуйте!' },
        { type: 'sticker', code: ':hello:' },
        { type: 'text', text: 'Чем помочь?' }
    ]);
    assert.deepEqual(splitAssistantReply(':eat:'), [{ type: 'sticker', code: ':eat:' }]);
});

test('assistant inline formatting recognizes common markdown without interpreting HTML', async () => {
    const { parseAssistantInlineMarkdown } = await import('../js/assistant-message-format.mjs');
    assert.deepEqual(parseAssistantInlineMarkdown('**важно** *курсив* ~~удалено~~ `код` <b>текст</b>'), [
        { type: 'bold', text: 'важно' },
        { type: 'text', text: ' ' },
        { type: 'italic', text: 'курсив' },
        { type: 'text', text: ' ' },
        { type: 'strike', text: 'удалено' },
        { type: 'text', text: ' ' },
        { type: 'code', text: 'код' },
        { type: 'text', text: ' <b>текст</b>' }
    ]);
});
