const AUDIO_CONTENT_TYPES = new Set([
    'audio/webm',
    'audio/ogg',
    'audio/wav',
    'audio/mp4',
    'audio/mpeg',
    'audio/aac',
    'audio/flac'
]);
const MAX_AUDIO_BYTES = 2 * 1024 * 1024;

function createVoiceTranscriptionHandler(options = {}) {
    const env = options.env || process.env;
    const request = options.fetch || ((...args) => globalThis.fetch(...args));
    const isOriginAllowed = options.isOriginAllowed || (() => false);

    return async function transcribeVoice(req, res) {
        res.setHeader('Cache-Control', 'no-store');
        const origin = req.get('Origin');
        if (!origin || !isOriginAllowed(origin)) {
            return res.status(403).json({ error: 'Запрос голосового ввода с этого сайта не разрешён.' });
        }

        const contentType = (req.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
        if (!AUDIO_CONTENT_TYPES.has(contentType)) {
            return res.status(415).json({ error: 'Формат записи не поддерживается.' });
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
            return res.status(400).json({ error: 'Запись пустая. Удерживайте кнопку и говорите.' });
        }
        if (req.body.length > MAX_AUDIO_BYTES) {
            return res.status(413).json({ error: 'Запись слишком большая. Говорите не дольше 30 секунд.' });
        }

        const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim();
        const apiToken = env.CLOUDFLARE_API_TOKEN?.trim();
        if (!accountId || !apiToken) {
            return res.status(503).json({ error: 'Сервис распознавания речи не настроен.' });
        }

        try {
            const response = await request(
                `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/@cf/openai/whisper`,
                {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${apiToken}`,
                        'Content-Type': 'application/octet-stream'
                    },
                    body: req.body,
                    signal: AbortSignal.timeout(30_000)
                }
            );
            const data = await response.json().catch(() => null);
            const text = typeof data?.result?.text === 'string' ? data.result.text.trim() : '';
            if (!response.ok || data?.success === false || !text) {
                console.warn('Voice transcription provider returned an unusable response:', response.status);
                return res.status(502).json({ error: 'Не удалось распознать речь. Попробуйте ещё раз или введите текст.' });
            }
            return res.json({ text: text.slice(0, 1200) });
        } catch (error) {
            const code = error?.cause?.code || error?.code || error?.name || 'RequestError';
            console.error('Voice transcription request failed:', code);
            return res.status(String(code).includes('TIMEOUT') || code === 'TimeoutError' ? 504 : 502)
                .json({ error: 'Сервис распознавания речи временно недоступен. Попробуйте позже или введите текст.' });
        }
    };
}

module.exports = createVoiceTranscriptionHandler;
