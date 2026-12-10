function normalizeWord(word) {
    return word.toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu, '');
}

export function normalizeRecognizedSpeech(transcript) {
    const words = String(transcript || '').trim().split(/\s+/u).filter(Boolean);
    const normalized = words.map(normalizeWord);
    const result = [];

    for (let index = 0; index < words.length;) {
        const maxPatternLength = Math.min(8, Math.floor((words.length - index) / 2));
        let repeatedLength = 0;
        let repeatCount = 1;

        for (let length = maxPatternLength; length > 0; length -= 1) {
            let repeats = 1;
            while (index + (repeats + 1) * length <= words.length) {
                const patternStart = index;
                const repeatedStart = index + repeats * length;
                const matches = normalized.slice(patternStart, patternStart + length)
                    .every((word, offset) => word === normalized[repeatedStart + offset]);
                if (!matches) break;
                repeats += 1;
            }
            if (repeats > 1) {
                repeatedLength = length;
                repeatCount = repeats;
                break;
            }
        }

        const patternLength = repeatedLength || 1;
        result.push(...words.slice(index, index + patternLength));
        index += patternLength * (repeatedLength ? repeatCount : 1);
    }

    return result.join(' ');
}

export function getVoiceRecognitionErrorMessage(error) {
    const messages = {
        'audio-capture': 'Не удалось получить звук с микрофона. Проверьте, не занят ли он другим приложением.',
        'not-allowed': 'Разрешите сайту доступ к микрофону в настройках браузера.',
        'service-not-allowed': 'Голосовой ввод недоступен в этом браузере. Введите сообщение текстом.',
        network: 'Не удалось подключиться к сервису распознавания речи. Введите сообщение текстом или попробуйте ещё раз.',
        'no-speech': 'Речь не распознана. Попробуйте ещё раз и говорите чуть громче.'
    };
    return messages[error] || 'Не удалось распознать речь. Попробуйте ещё раз или введите сообщение текстом.';
}
