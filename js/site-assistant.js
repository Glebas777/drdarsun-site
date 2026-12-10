import {
    getVoiceRecognitionErrorMessage,
    normalizeRecognizedSpeech
} from './assistant-voice-utils.mjs?v=voice-errors-2';
import {
    parseAssistantInlineMarkdown,
    splitAssistantReply
} from './assistant-message-format.mjs?v=assistant-markdown-2';

const STICKERS = [
    { code: ':hello:', url: 'assets/images/hello.png' },
    { code: ':hooray:', url: 'assets/images/hooray.png' },
    { code: ':ok:', url: 'assets/images/ok.png' },
    { code: ':oops:', url: 'assets/images/oops.png' },
    { code: ':question:', url: 'assets/images/question.png' },
    { code: ':eat:', url: 'assets/images/eat.png' }
];

const ACTIONS = {
    copy: { label: 'Копировать сообщение', path: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>' },
    share: { label: 'Поделиться сообщением', path: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.6 6.8-4.2m-6.8 7 6.8 4.2"/>' },
    edit: { label: 'Изменить сообщение', path: '<path d="M12 20h9"/><path d="m16.5 3.5 4 4L9 19l-5 1 1-5z"/>' },
    continue: { label: 'Продолжить ответ', path: '<path d="M8 5v14l11-7z"/>' }
};

const assistant = document.querySelector('[data-site-assistant]');
const toggle = assistant && document.querySelector(`[aria-controls="${assistant.id}"]`);
const closeButton = assistant?.querySelector('[data-assistant-close]');
const messages = assistant?.querySelector('[data-assistant-messages]');
const suggestions = assistant?.querySelector('[data-assistant-suggestions]');
const form = assistant?.querySelector('[data-assistant-form]');
const input = assistant?.querySelector('[data-assistant-input]');
const sendButton = assistant?.querySelector('[data-assistant-send]');
const stopButton = assistant?.querySelector('[data-assistant-stop]');
const stickersButton = assistant?.querySelector('[data-assistant-stickers]');
const stickersPanel = assistant?.querySelector('[data-assistant-stickers-panel]');
const voiceButton = assistant?.querySelector('[data-assistant-voice]');
const context = assistant?.dataset.context === 'catalog' ? 'catalog' : 'site';
const siteAssistantApi = 'https://drdarsun-site-main.layero.app/api/site-assistant';
const historyKey = `drdarsun-site-assistant-v1-${context}`;
const stickerByCode = new Map(STICKERS.map(sticker => [sticker.code, sticker]));
let busy = false;
let activeRequest;
let editingMessage;
let recognition;
let voiceHeld = false;
let voiceBaseText = '';
let voiceFinalSegments = [];
let voiceInterimText = '';
let voiceFinalSegmentKeys = new Set();
let recognitionActive = false;
let voiceRecorder;
let voiceRecorderStream;
let voiceRecorderChunks = [];
let voiceRecordingTimer;
let voiceTranscribing = false;

if (assistant && toggle && messages && form && input && sendButton) {
    const comparisonSelection = new Map();

    function buildSuggestions() {
        if (!suggestions) return;
        const prompts = context === 'catalog'
            ? ['Подбери масло для салата', 'Чем отличаются урбечи?', 'Сравни два товара', 'Какие товары под заказ?']
            : ['Как хранить урбеч?', 'Подбери масло для салата', 'Сравни два товара', 'Как оформить заказ?'];
        suggestions.replaceChildren(...prompts.map(prompt => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.assistantPrompt = prompt;
            button.textContent = prompt;
            return button;
        }));
    }

    function scrollToLatest() {
        messages.scrollTop = messages.scrollHeight;
    }

    function appendFormattedText(element, text) {
        const tags = { bold: 'strong', italic: 'em', strike: 'del', code: 'code' };
        for (const token of parseAssistantInlineMarkdown(text)) {
            if (token.type === 'text') {
                element.append(document.createTextNode(token.text));
                continue;
            }
            const formatted = document.createElement(tags[token.type]);
            formatted.textContent = token.text;
            element.appendChild(formatted);
        }
    }

    function createStickerMessage(code) {
        const sticker = stickerByCode.get(code);
        if (!sticker) return null;
        const wrapper = document.createElement('div');
        wrapper.className = 'msg-wrapper bot is-sticker-only';
        wrapper.dataset.sender = 'bot';
        wrapper.dataset.text = code;
        wrapper.dataset.stickerCode = code;
        const bubble = document.createElement('div');
        bubble.className = 'msg msg--sticker';
        const image = document.createElement('img');
        image.className = 'msg-sticker-img';
        image.src = sticker.url;
        image.alt = `Стикер ${code.slice(1, -1)}`;
        image.width = 64;
        image.height = 64;
        image.decoding = 'async';
        bubble.appendChild(image);
        wrapper.appendChild(bubble);
        messages.appendChild(wrapper);
        scrollToLatest();
        return wrapper;
    }

    function createTextMessage(text, sender, streaming = false) {
        const wrapper = document.createElement('div');
        wrapper.className = `msg-wrapper ${sender}${streaming ? ' is-streaming' : ''}`;
        wrapper.dataset.sender = sender;
        wrapper.dataset.text = text;
        const bubble = document.createElement('div');
        bubble.className = 'msg';
        wrapper.appendChild(bubble);
        return { wrapper, bubble };
    }

    function appendReplyMessages(text, sender) {
        const segments = sender === 'bot' ? splitAssistantReply(text) : [{ type: 'text', text }];
        let lastWrapper = null;
        for (const segment of segments) {
            if (segment.type === 'sticker') {
                lastWrapper = createStickerMessage(segment.code);
                continue;
            }
            const { wrapper, bubble } = createTextMessage(segment.text, sender);
            appendFormattedText(bubble, segment.text);
            attachMessageActions(wrapper);
            messages.appendChild(wrapper);
            lastWrapper = wrapper;
        }
        scrollToLatest();
        saveHistory();
        return lastWrapper;
    }

    function addMessage(text, sender) {
        return appendReplyMessages(text, sender);
    }

    function saveHistory() {
        const history = Array.from(messages.querySelectorAll('.msg-wrapper'))
            .filter(wrapper => ['user', 'bot'].includes(wrapper.dataset.sender) && wrapper.dataset.ephemeral !== 'true')
            .slice(-40)
            .map(wrapper => ({
                sender: wrapper.dataset.sender,
                text: wrapper.dataset.text.slice(0, 1200)
            }));
        try {
            localStorage.setItem(historyKey, JSON.stringify(history));
        } catch (error) {
            console.warn('Site assistant history could not be saved:', error);
        }
    }

    function notifyAction(wrapper, message) {
        const status = wrapper.querySelector('[data-message-status]');
        if (status) status.textContent = message;
        window.setTimeout(() => {
            if (status?.isConnected) status.textContent = '';
        }, 2200);
    }

    async function copyText(text) {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return;
        }
        const temporaryInput = document.createElement('textarea');
        temporaryInput.value = text;
        temporaryInput.setAttribute('readonly', '');
        temporaryInput.style.position = 'fixed';
        temporaryInput.style.opacity = '0';
        document.body.appendChild(temporaryInput);
        temporaryInput.select();
        const copied = document.execCommand('copy');
        temporaryInput.remove();
        if (!copied) throw new Error('Clipboard access is unavailable.');
    }

    function createActionButton(action) {
        const detail = ACTIONS[action];
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `assistant-message-action assistant-message-action--${action}`;
        button.dataset.action = action;
        button.setAttribute('aria-label', detail.label);
        button.title = detail.label;
        button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${detail.path}</svg>`;
        return button;
    }

    function attachMessageActions(wrapper) {
        if (wrapper.querySelector('.assistant-message-actions')) return;
        if (wrapper.dataset.stickerCode) return;
        const sender = wrapper.dataset.sender;
        if (!['user', 'bot'].includes(sender)) return;

        const actions = document.createElement('div');
        actions.className = 'assistant-message-actions';
        actions.append(createActionButton('copy'), createActionButton('share'));
        if (sender === 'user') actions.append(createActionButton('edit'));
        if (sender === 'bot') actions.append(createActionButton('continue'));

        const meta = wrapper.querySelector('.msg-meta') || document.createElement('div');
        meta.className = 'msg-meta';
        if (!meta.textContent) {
            meta.textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        }
        const status = document.createElement('span');
        status.className = 'assistant-message-status';
        status.dataset.messageStatus = '';
        status.setAttribute('aria-live', 'polite');
        meta.appendChild(status);
        wrapper.append(actions, meta);

        actions.addEventListener('click', async event => {
            const button = event.target.closest('button[data-action]');
            if (!button) return;
            const text = wrapper.dataset.text || '';
            try {
                if (button.dataset.action === 'copy') {
                    await copyText(text);
                    notifyAction(wrapper, 'Скопировано');
                } else if (button.dataset.action === 'share') {
                    if (navigator.share) {
                        await navigator.share({ title: 'Доктор ДарСан', text, url: window.location.href });
                    } else {
                        await copyText(text);
                    }
                    notifyAction(wrapper, navigator.share ? 'Окно отправки открыто' : 'Скопировано для отправки');
                } else if (button.dataset.action === 'edit' && sender === 'user' && !busy) {
                    editingMessage?.classList.remove('is-editing');
                    editingMessage = wrapper;
                    wrapper.classList.add('is-editing');
                    input.value = text;
                    input.placeholder = 'Измените сообщение и отправьте…';
                    input.focus({ preventScroll: true });
                } else if (button.dataset.action === 'continue' && sender === 'bot') {
                    sendMessage('Продолжи предыдущий ответ без повтора.', { displayText: 'Продолжить ответ' });
                }
            } catch (error) {
                if (error?.name === 'AbortError') return;
                notifyAction(wrapper, 'Не удалось выполнить действие');
                console.error('Assistant message action failed:', error);
            }
        });
    }

    function updateComparisonControls() {
        messages.querySelectorAll('[data-assistant-compare-product]').forEach(button => {
            const selected = comparisonSelection.has(button.dataset.assistantCompareProduct);
            button.setAttribute('aria-pressed', String(selected));
            button.textContent = selected ? 'Выбран · 1 из 2' : 'Сравнить';
            button.disabled = busy;
        });
        messages.querySelectorAll('[data-assistant-compare-status]').forEach(status => {
            status.hidden = comparisonSelection.size === 0;
            status.textContent = comparisonSelection.size
                ? 'Выбери второй товар — Доктор сравнит их по данным каталога.'
                : '';
        });
    }

    function sendProductComparison(product) {
        if (busy) return;
        const id = String(product.id);
        if (comparisonSelection.has(id)) {
            comparisonSelection.delete(id);
            updateComparisonControls();
            return;
        }

        comparisonSelection.set(id, product);
        if (comparisonSelection.size < 2) {
            updateComparisonControls();
            return;
        }

        const [first, second] = comparisonSelection.values();
        comparisonSelection.clear();
        updateComparisonControls();
        sendMessage(
            `Сравни товары по информации из каталога: ${first.name} и ${second.name}. Укажи только подтверждённые различия в цене, описании, хранении и изготовлении; если данных не хватает, скажи об этом.`,
            { displayText: `Сравнить: ${first.name} и ${second.name}` }
        );
    }

    function safeProductImageUrl(imageUrl) {
        const fallback = new URL('assets/images/product-bottle-placeholder.png', document.baseURI).href;
        if (typeof imageUrl !== 'string' || !imageUrl.trim()) return fallback;
        try {
            const url = new URL(imageUrl, document.baseURI);
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : fallback;
        } catch {
            return fallback;
        }
    }

    function createAssistantProductList(products) {
        if (!Array.isArray(products)) return null;
        const items = products.slice(0, 3).filter(product =>
            product && product.id != null &&
            String(product.id).trim().length > 0 &&
            String(product.id).length <= 120 &&
            typeof product.name === 'string' && product.name.trim()
        );
        if (!items.length) return null;

        const panel = document.createElement('div');
        panel.className = 'assistant-product-list';
        panel.setAttribute('aria-label', 'Подходящие товары из каталога');
        const heading = document.createElement('p');
        heading.className = 'assistant-product-list__heading';
        heading.textContent = items.length > 1 ? 'Варианты из каталога' : 'Вариант из каталога';
        const status = document.createElement('p');
        status.className = 'assistant-product-list__status';
        status.dataset.assistantCompareStatus = '';
        status.setAttribute('aria-live', 'polite');
        status.hidden = true;
        const list = document.createElement('div');
        list.className = 'assistant-product-list__items';

        items.forEach(item => {
            const product = {
                id: String(item.id),
                name: item.name.trim().slice(0, 120),
                category: typeof item.category === 'string' ? item.category.slice(0, 80) : '',
                description: typeof item.description === 'string' ? item.description.slice(0, 240) : '',
                imageUrl: safeProductImageUrl(item.imageUrl),
                priceValue: Number.isFinite(item.priceValue) && item.priceValue >= 0 ? item.priceValue : null,
                madeToOrder: item.madeToOrder === true,
                isPerishable: item.isPerishable === true,
                shelfLifeMonths: Number.isFinite(item.shelfLifeMonths) ? item.shelfLifeMonths : null
            };
            const card = document.createElement('article');
            card.className = 'assistant-product-card';
            const image = document.createElement('img');
            image.className = 'assistant-product-card__image';
            image.src = product.imageUrl;
            image.alt = '';
            image.loading = 'lazy';
            image.decoding = 'async';
            image.addEventListener('error', () => {
                image.hidden = true;
            }, { once: true });

            const info = document.createElement('div');
            info.className = 'assistant-product-card__info';
            const category = document.createElement('span');
            category.className = 'assistant-product-card__category';
            category.textContent = product.category || 'Dr. DarSun';
            const name = document.createElement('a');
            name.className = 'assistant-product-card__name';
            name.href = `product.html?id=${encodeURIComponent(product.id)}`;
            name.textContent = product.name;
            const description = document.createElement('p');
            description.className = 'assistant-product-card__description';
            description.textContent = product.description;
            const price = document.createElement('strong');
            price.className = 'assistant-product-card__price';
            price.textContent = product.priceValue === null
                ? 'Цена уточняется'
                : `${new Intl.NumberFormat('ru-RU').format(product.priceValue)} ₽`;
            info.append(category, name, price);
            if (product.description) info.appendChild(description);

            const actions = document.createElement('div');
            actions.className = 'assistant-product-card__actions';
            const cartButton = document.createElement('button');
            cartButton.type = 'button';
            cartButton.className = 'assistant-product-card__cart';
            cartButton.textContent = product.madeToOrder ? 'В корзину под заказ' : 'В корзину';
            cartButton.setAttribute('aria-label', `Добавить «${product.name}» в корзину`);
            cartButton.disabled = product.priceValue === null;
            cartButton.addEventListener('click', async () => {
                cartButton.disabled = true;
                try {
                    const { addToCart } = await import('./cart.js?v=cart-sync-1');
                    await addToCart({
                        id: product.id,
                        name: product.name,
                        price: product.priceValue,
                        image: product.imageUrl,
                        made_to_order: product.madeToOrder,
                        is_perishable: product.isPerishable,
                        shelf_life_months: product.shelfLifeMonths
                    });
                } catch (error) {
                    console.error('Recommended product could not be added to cart:', error);
                    window.showToast?.('Не удалось добавить товар в корзину. Открой карточку товара и попробуй ещё раз.', 'error');
                } finally {
                    cartButton.disabled = product.priceValue === null;
                }
            });
            const compareButton = document.createElement('button');
            compareButton.type = 'button';
            compareButton.className = 'assistant-product-card__compare';
            compareButton.dataset.assistantCompareProduct = product.id;
            compareButton.setAttribute('aria-pressed', 'false');
            compareButton.setAttribute('aria-label', `Сравнить «${product.name}»`);
            compareButton.textContent = 'Сравнить';
            compareButton.addEventListener('click', () => sendProductComparison(product));
            actions.append(cartButton, compareButton);
            card.append(image, info, actions);
            list.appendChild(card);
        });

        panel.append(heading, status, list);
        return panel;
    }

    async function addTypedAssistantReply(text, request, products = []) {
        let lastTextWrapper;
        let lastWrapper;
        const segments = splitAssistantReply(text);
        for (const segment of segments) {
            if (segment.type === 'sticker') {
                lastWrapper = createStickerMessage(segment.code);
                continue;
            }

            const { wrapper, bubble } = createTextMessage(segment.text, 'bot', true);
            wrapper.setAttribute('aria-live', 'off');
            const textNode = document.createTextNode('');
            const cursor = document.createElement('span');
            cursor.className = 'assistant-reply-cursor';
            cursor.setAttribute('aria-hidden', 'true');
            cursor.textContent = '▋';
            bubble.append(textNode, cursor);
            messages.appendChild(wrapper);
            scrollToLatest();

            const characters = Array.from(segment.text);
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                textNode.data = segment.text;
            } else {
                const chunkSize = Math.max(1, Math.ceil(characters.length / 300));
                for (let index = 0; index < characters.length; index += chunkSize) {
                    if (request.stopped) {
                        textNode.data = segment.text;
                        break;
                    }
                    textNode.appendData(characters.slice(index, index + chunkSize).join(''));
                    scrollToLatest();
                    await new Promise(resolve => window.setTimeout(resolve, 22));
                }
            }

            cursor.remove();
            bubble.replaceChildren();
            appendFormattedText(bubble, segment.text);
            wrapper.classList.remove('is-streaming');
            wrapper.removeAttribute('aria-live');
            lastTextWrapper = wrapper;
            lastWrapper = wrapper;
        }

        const productList = createAssistantProductList(products);
        if (productList && lastTextWrapper) {
            lastTextWrapper.appendChild(productList);
        } else if (productList) {
            const productWrapper = document.createElement('div');
            productWrapper.className = 'msg-wrapper bot assistant-product-only';
            productWrapper.dataset.sender = 'bot';
            productWrapper.dataset.text = '';
            productWrapper.dataset.ephemeral = 'true';
            productWrapper.appendChild(productList);
            messages.appendChild(productWrapper);
            lastWrapper = productWrapper;
        }
        if (lastTextWrapper) attachMessageActions(lastTextWrapper);
        scrollToLatest();
        saveHistory();
        return lastWrapper;
    }

    function restoreHistory() {
        try {
            const stored = localStorage.getItem(historyKey);
            if (!stored) {
                messages.querySelectorAll('.msg-wrapper').forEach(attachMessageActions);
                return;
            }
            const history = JSON.parse(stored);
            if (!Array.isArray(history)) throw new Error('Invalid assistant history format');
            const entries = history.slice(-40).filter(item =>
                item && ['user', 'bot'].includes(item.sender) && typeof item.text === 'string'
            );
            if (!entries.length) {
                messages.querySelectorAll('.msg-wrapper').forEach(attachMessageActions);
                return;
            }
            messages.replaceChildren();
            entries.forEach(item => addMessage(item.text.slice(0, 1200), item.sender));
        } catch (error) {
            console.warn('Site assistant history could not be restored:', error);
            messages.replaceChildren();
            try {
                localStorage.removeItem(historyKey);
            } catch (storageError) {
                console.warn('Invalid site assistant history could not be removed:', storageError);
            }
        }
    }

    function setOpen(open) {
        assistant.classList.toggle('active', open);
        assistant.setAttribute('aria-hidden', String(!open));
        assistant.inert = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Закрыть чат с Доктором ДарСан' : 'Открыть чат с Доктором ДарСан');
        if (open && !input.disabled) input.focus({ preventScroll: true });
        else if (!open) toggle.focus({ preventScroll: true });
    }

    function getHistoryForRequest() {
        return Array.from(messages.querySelectorAll('.msg-wrapper'))
            .filter(wrapper => ['user', 'bot'].includes(wrapper.dataset.sender) && wrapper.dataset.ephemeral !== 'true')
            .slice(0, -1)
            .slice(-8)
            .map(wrapper => ({
                role: wrapper.dataset.sender === 'bot' ? 'assistant' : 'user',
                content: wrapper.dataset.text
            }));
    }

    function setBusy(nextBusy) {
        busy = nextBusy;
        sendButton.disabled = nextBusy;
        input.disabled = nextBusy;
        updateComparisonControls();
        if (stopButton) {
            stopButton.hidden = !nextBusy;
            stopButton.disabled = !nextBusy;
        }
    }

    async function requestReply(text) {
        const request = { controller: new AbortController(), stopped: false, timedOut: false };
        activeRequest = request;
        const typing = document.createElement('div');
        typing.className = 'msg-wrapper bot is-typing';
        typing.dataset.sender = 'typing';
        const bubble = document.createElement('div');
        bubble.className = 'msg';
        bubble.innerHTML = '<span>Доктор ДарСан печатает</span><span class="assistant-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
        typing.appendChild(bubble);
        messages.appendChild(typing);
        scrollToLatest();
        const timeout = window.setTimeout(() => {
            request.timedOut = true;
            request.controller.abort();
        }, 35_000);

        try {
            let lastError;
            let data = null;
            const maxAttempts = 4;
            for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
                if (request.stopped) break;
                try {
                    const response = await fetch(siteAssistantApi, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ message: text, history: getHistoryForRequest(), context }),
                        signal: request.controller.signal
                    });
                    data = await response.json().catch(() => null);
                    if (response.status === 503 && attempt < maxAttempts - 1) {
                        const retryAfter = Number(response.headers.get('Retry-After') || data?.retry_after);
                        const delay = Number.isFinite(retryAfter) && retryAfter > 0
                            ? Math.min(8000, Math.max(1000, retryAfter * 1000))
                            : Math.min(8000, 2500 * (2 ** attempt));
                        await new Promise(resolve => window.setTimeout(resolve, delay));
                        continue;
                    }
                    if (!response.ok) {
                        const message = response.status >= 500
                            ? data?.message
                            : data?.message || data?.error;
                        throw new Error(message || 'Сервис помощника временно недоступен. Попробуйте позже.');
                    }
                    break;
                } catch (error) {
                    lastError = error;
                    const networkFailure = error?.name === 'TypeError' ||
                        /failed to fetch|networkerror|load failed/i.test(error?.message || '');
                    if (networkFailure && attempt < maxAttempts - 1) {
                        await new Promise(resolve => window.setTimeout(resolve, Math.min(8000, 2500 * (2 ** attempt))));
                        continue;
                    }
                    throw error;
                }
            }
            if (!data || typeof data?.reply !== 'string' || !data.reply.trim()) {
                throw lastError || new Error(data?.message || data?.error || 'Не удалось получить ответ. Попробуйте позже.');
            }
            typing.remove();
            await addTypedAssistantReply(data.reply.trim().slice(0, 4000), request, data.products);
        } catch (error) {
            if (!request.stopped) {
                const networkFailure = error?.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(error?.message || '');
                addMessage(
                    request.timedOut ? 'Ответ задерживается. Попробуйте отправить сообщение ещё раз.' :
                        networkFailure ? 'Сервис помощника не ответил. Возможно, он запускается или временно недоступен. Подождите несколько секунд и попробуйте ещё раз.' :
                        error.message || 'Не удалось связаться с помощником. Попробуйте позже.',
                    'bot'
                );
                console.error('Site assistant request failed:', error);
            }
        } finally {
            window.clearTimeout(timeout);
            typing.remove();
            if (activeRequest === request) {
                activeRequest = null;
                setBusy(false);
                input.focus({ preventScroll: true });
            }
        }
    }

    function sendMessage(text = input.value.trim(), options = {}) {
        if (!text || busy || text.length > 1200) return;
        if (comparisonSelection.size) {
            comparisonSelection.clear();
            updateComparisonControls();
        }
        if (suggestions) suggestions.hidden = true;
        if (editingMessage) {
            const wrappers = Array.from(messages.children);
            const editIndex = wrappers.indexOf(editingMessage);
            if (editIndex >= 0) wrappers.slice(editIndex).forEach(wrapper => wrapper.remove());
            editingMessage = null;
            input.placeholder = input.dataset.placeholder;
        }
        addMessage(options.displayText || text, 'user');
        input.value = '';
        setBusy(true);
        requestReply(text);
    }

    toggle.addEventListener('click', () => setOpen(!assistant.classList.contains('active')));
    closeButton?.addEventListener('click', () => setOpen(false));
    stopButton?.addEventListener('click', () => {
        if (!activeRequest) return;
        activeRequest.stopped = true;
        activeRequest.controller.abort();
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        sendMessage();
    });
    suggestions?.addEventListener('click', event => {
        const button = event.target.closest('button[data-assistant-prompt]');
        if (!button) return;
        sendMessage(button.dataset.assistantPrompt, { displayText: button.textContent.trim() });
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && editingMessage) {
            editingMessage.classList.remove('is-editing');
            editingMessage = null;
            input.value = '';
            input.placeholder = input.dataset.placeholder;
        } else if (event.key === 'Escape' && assistant.classList.contains('active')) {
            setOpen(false);
        }
    });

    if (stickersButton && stickersPanel) {
        STICKERS.forEach(sticker => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'sticker-item';
            button.setAttribute('aria-label', `Отправить стикер ${sticker.code}`);
            const image = document.createElement('img');
            image.src = sticker.url;
            image.alt = '';
            button.appendChild(image);
            button.addEventListener('click', () => {
                stickersPanel.classList.remove('active');
                stickersButton.setAttribute('aria-expanded', 'false');
                sendMessage(sticker.code);
            });
            stickersPanel.appendChild(button);
        });
        stickersButton.addEventListener('click', () => {
            const open = !stickersPanel.classList.contains('active');
            stickersPanel.classList.toggle('active', open);
            stickersButton.setAttribute('aria-expanded', String(open));
        });
    }

    if (voiceButton) {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        const canRecordAudio = Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);

        function stopVoiceStream() {
            voiceRecorderStream?.getTracks().forEach(track => track.stop());
            voiceRecorderStream = null;
        }

        function showVoiceError(error) {
            const errorName = typeof error === 'string' ? error : error?.name;
            const errorCode = errorName === 'NotAllowedError'
                ? 'not-allowed'
                : ['NotFoundError', 'NotReadableError'].includes(errorName)
                    ? 'audio-capture'
                    : errorName;
            window.showToast?.(getVoiceRecognitionErrorMessage(errorCode), 'error');
        }

        async function transcribeRecording(blob) {
            voiceTranscribing = true;
            voiceButton.disabled = true;
            sendButton.disabled = true;
            input.placeholder = 'Распознаём запись…';
            try {
                const response = await fetch(`${siteAssistantApi}/transcribe`, {
                    method: 'POST',
                    headers: { 'Content-Type': blob.type || 'audio/webm' },
                    body: blob,
                    signal: AbortSignal.timeout(35_000)
                });
                const data = await response.json().catch(() => null);
                if (!response.ok || typeof data?.text !== 'string') {
                    throw new Error(data?.error || 'Не удалось распознать речь. Введите сообщение текстом.');
                }
                const transcript = normalizeRecognizedSpeech(data.text);
                if (!transcript) {
                    window.showToast?.(getVoiceRecognitionErrorMessage('no-speech'), 'error');
                    return;
                }
                const prefix = input.value.trim();
                input.value = `${prefix}${prefix ? ' ' : ''}${transcript}`.slice(0, 1200);
                input.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (error) {
                console.warn('Voice recording transcription failed:', error);
                window.showToast?.(error.message || getVoiceRecognitionErrorMessage('network'), 'error');
            } finally {
                voiceTranscribing = false;
                voiceButton.disabled = false;
                sendButton.disabled = false;
                input.placeholder = input.dataset.placeholder;
            }
        }

        if (canRecordAudio) {
            function stopRecording() {
                if (!voiceHeld) return;
                voiceHeld = false;
                window.clearTimeout(voiceRecordingTimer);
                voiceButton.classList.remove('is-recording');
                voiceButton.setAttribute('aria-pressed', 'false');
                if (voiceRecorder?.state === 'recording') {
                    input.placeholder = 'Распознаём запись…';
                    voiceRecorder.stop();
                } else {
                    input.placeholder = input.dataset.placeholder;
                }
            }

            async function startRecording(event) {
                if (busy || voiceHeld || voiceTranscribing) return;
                event?.preventDefault();
                voiceHeld = true;
                voiceBaseText = input.value.trim();
                input.placeholder = 'Подключаем микрофон…';
                voiceButton.classList.add('is-recording');
                voiceButton.setAttribute('aria-pressed', 'true');
                if (event?.pointerId != null && voiceButton.setPointerCapture) {
                    voiceButton.setPointerCapture(event.pointerId);
                }

                try {
                    voiceRecorderStream = await navigator.mediaDevices.getUserMedia({
                        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
                    });
                    if (!voiceHeld) {
                        stopVoiceStream();
                        return;
                    }

                    const supportedMimeType = [
                        'audio/webm;codecs=opus',
                        'audio/ogg;codecs=opus',
                        'audio/mp4'
                    ].find(type => MediaRecorder.isTypeSupported(type));
                    voiceRecorder = new MediaRecorder(
                        voiceRecorderStream,
                        supportedMimeType ? { mimeType: supportedMimeType } : undefined
                    );
                    const recorder = voiceRecorder;
                    let recorderFailed = false;
                    voiceRecorderChunks = [];
                    recorder.addEventListener('dataavailable', audioEvent => {
                        if (audioEvent.data.size) voiceRecorderChunks.push(audioEvent.data);
                    });
                    recorder.addEventListener('stop', () => {
                        const audio = new Blob(voiceRecorderChunks, {
                            type: recorder.mimeType || supportedMimeType || 'audio/webm'
                        });
                        voiceRecorderChunks = [];
                        voiceRecorder = null;
                        stopVoiceStream();
                        if (recorderFailed) return;
                        if (audio.size) void transcribeRecording(audio);
                        else window.showToast?.(getVoiceRecognitionErrorMessage('no-speech'), 'error');
                    });
                    recorder.addEventListener('error', () => {
                        recorderFailed = true;
                        voiceHeld = false;
                        window.clearTimeout(voiceRecordingTimer);
                        voiceButton.classList.remove('is-recording');
                        voiceButton.setAttribute('aria-pressed', 'false');
                        input.placeholder = input.dataset.placeholder;
                        voiceRecorderChunks = [];
                        stopVoiceStream();
                        window.showToast?.(getVoiceRecognitionErrorMessage('audio-capture'), 'error');
                    }, { once: true });
                    recorder.start();
                    input.placeholder = 'Говорите — отпустите, когда закончите…';
                    voiceRecordingTimer = window.setTimeout(() => {
                        window.showToast?.('Запись ограничена 30 секундами; распознаём её.', 'success');
                        stopRecording();
                    }, 30_000);
                } catch (error) {
                    const wasHeld = voiceHeld;
                    voiceHeld = false;
                    voiceButton.classList.remove('is-recording');
                    voiceButton.setAttribute('aria-pressed', 'false');
                    input.placeholder = input.dataset.placeholder;
                    stopVoiceStream();
                    if (wasHeld) showVoiceError(error);
                }
            }

            voiceButton.addEventListener('pointerdown', startRecording);
            voiceButton.addEventListener('pointerup', stopRecording);
            voiceButton.addEventListener('pointercancel', stopRecording);
            voiceButton.addEventListener('lostpointercapture', stopRecording);
            voiceButton.addEventListener('keydown', event => {
                if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) startRecording(event);
            });
            voiceButton.addEventListener('keyup', event => {
                if (event.key === ' ' || event.key === 'Enter') stopRecording();
            });
            voiceButton.addEventListener('blur', stopRecording);
            window.addEventListener('blur', stopRecording);
        } else if (SpeechRecognition) {
            recognition = new SpeechRecognition();
            recognition.lang = 'ru-RU';
            recognition.continuous = true;
            recognition.interimResults = true;
            recognition.maxAlternatives = 1;

            function renderVoiceDraft() {
                const spokenText = normalizeRecognizedSpeech(
                    [...voiceFinalSegments, voiceInterimText].filter(Boolean).join(' ')
                );
                input.value = `${voiceBaseText}${voiceBaseText && spokenText ? ' ' : ''}${spokenText}`.slice(0, 1200);
            }

            function resetVoiceButton() {
                voiceHeld = false;
                voiceButton.classList.remove('is-recording');
                voiceButton.setAttribute('aria-pressed', 'false');
                input.placeholder = input.dataset.placeholder;
            }

            function startVoice(event) {
                if (busy || voiceHeld || recognitionActive) return;
                event?.preventDefault();
                voiceHeld = true;
                recognitionActive = true;
                voiceBaseText = input.value.trim();
                voiceFinalSegments = [];
                voiceInterimText = '';
                voiceFinalSegmentKeys = new Set();
                renderVoiceDraft();
                voiceButton.classList.add('is-recording');
                voiceButton.setAttribute('aria-pressed', 'true');
                input.placeholder = 'Говорите — текст появится здесь…';
                if (event?.pointerId != null && voiceButton.setPointerCapture) {
                    voiceButton.setPointerCapture(event.pointerId);
                }
                try {
                    recognition.start();
                } catch (error) {
                    recognitionActive = false;
                    resetVoiceButton();
                    console.warn('Voice input could not start:', error);
                }
            }

            function stopVoice() {
                if (!voiceHeld) return;
                resetVoiceButton();
                voiceInterimText = '';
                renderVoiceDraft();
                try {
                    recognition.stop();
                } catch (error) {
                    recognitionActive = false;
                    console.warn('Voice input could not stop:', error);
                }
            }

            voiceButton.addEventListener('pointerdown', startVoice);
            voiceButton.addEventListener('pointerup', stopVoice);
            voiceButton.addEventListener('pointercancel', stopVoice);
            voiceButton.addEventListener('lostpointercapture', stopVoice);
            voiceButton.addEventListener('keydown', event => {
                if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) startVoice(event);
            });
            voiceButton.addEventListener('keyup', event => {
                if (event.key === ' ' || event.key === 'Enter') stopVoice();
            });
            voiceButton.addEventListener('blur', stopVoice);
            window.addEventListener('blur', stopVoice);
            recognition.onresult = event => {
                if (!recognitionActive) return;
                const interimSegments = [];
                for (let index = 0; index < event.results.length; index += 1) {
                    const result = event.results[index];
                    if (result.isFinal) {
                        const transcript = normalizeRecognizedSpeech(result[0]?.transcript);
                        const key = transcript.toLocaleLowerCase('ru-RU');
                        if (transcript && !voiceFinalSegmentKeys.has(key)) {
                            voiceFinalSegmentKeys.add(key);
                            voiceFinalSegments.push(transcript);
                        }
                    } else if (result[0]?.transcript?.trim()) {
                        interimSegments.push(result[0].transcript.trim());
                    }
                }
                voiceInterimText = normalizeRecognizedSpeech(interimSegments.join(' '));
                renderVoiceDraft();
            };
            recognition.onerror = event => {
                recognitionActive = false;
                resetVoiceButton();
                voiceInterimText = '';
                renderVoiceDraft();
                if (event.error !== 'no-speech' && event.error !== 'aborted') {
                    console.warn('Voice input failed:', event.error);
                    window.showToast?.(getVoiceRecognitionErrorMessage(event.error), 'error');
                } else if (event.error === 'no-speech') {
                    window.showToast?.(getVoiceRecognitionErrorMessage(event.error), 'error');
                }
            };
            recognition.onend = () => {
                if (voiceHeld) {
                    voiceInterimText = '';
                    renderVoiceDraft();
                    try {
                        recognition.start();
                    } catch (error) {
                        recognitionActive = false;
                        resetVoiceButton();
                        console.warn('Voice input could not restart:', error);
                    }
                } else {
                    recognitionActive = false;
                    resetVoiceButton();
                    voiceInterimText = '';
                    renderVoiceDraft();
                }
            };
        }
        if (!canRecordAudio && !SpeechRecognition) voiceButton.hidden = true;
    }

    input.dataset.placeholder = input.placeholder;
    assistant.inert = true;
    buildSuggestions();
    restoreHistory();
}
