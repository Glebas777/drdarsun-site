import { supabase } from './supabase-client.js?v=site-auth-2';

const form = document.getElementById('custom-blend-form');
const rowsContainer = document.getElementById('blend-rows');
const status = document.getElementById('blend-status');
const result = document.getElementById('blend-result');
const addButton = document.getElementById('blend-add');
const submitButton = document.getElementById('blend-submit');
const count = document.getElementById('blend-count');
const totalValue = document.getElementById('blend-total-value');
let sessionToken = '';
let selectedProducts = [];

function showStatus(message, kind = 'info') {
    status.textContent = message;
    status.dataset.kind = kind;
    status.hidden = false;
}

function updateTotal() {
    const fields = [...rowsContainer.querySelectorAll('[data-blend-percent]')];
    const total = fields.reduce((sum, field) => sum + (Number(field.value) || 0), 0);
    totalValue.textContent = String(total);
    document.getElementById('blend-total')?.classList.toggle('is-invalid', total !== 100);
    count.textContent = `${fields.length} / 4 масел`;
    addButton.disabled = fields.length >= 4;
    for (const row of rowsContainer.querySelectorAll('.blend-row')) {
        row.querySelector('[data-blend-remove]').disabled = fields.length <= 2;
    }
}

function renderRow(productId = '', percentage = 50) {
    const row = document.createElement('div');
    row.className = 'blend-row';

    const selectLabel = document.createElement('label');
    selectLabel.className = 'sr-only';
    selectLabel.textContent = 'Масло';
    const select = document.createElement('select');
    select.required = true;
    select.setAttribute('aria-label', 'Выберите масло');
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Выберите масло';
    select.append(placeholder);
    for (const product of selectedProducts) {
        const option = document.createElement('option');
        option.value = String(product.id);
        option.textContent = product.name;
        select.append(option);
    }
    select.value = productId;
    select.addEventListener('change', updateRowOptions);
    selectLabel.append(select);

    const percentLabel = document.createElement('label');
    percentLabel.className = 'blend-percent';
    percentLabel.append(document.createTextNode('Доля'));
    const percentInput = document.createElement('input');
    percentInput.type = 'number';
    percentInput.min = '2';
    percentInput.max = '99';
    percentInput.step = '1';
    percentInput.value = String(percentage);
    percentInput.required = true;
    percentInput.dataset.blendPercent = 'true';
    percentInput.setAttribute('aria-label', 'Доля масла в процентах');
    percentInput.addEventListener('input', updateTotal);
    percentLabel.append(percentInput, document.createTextNode('%'));

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'blend-remove';
    removeButton.textContent = 'Удалить';
    removeButton.setAttribute('aria-label', 'Удалить масло из состава');
    removeButton.dataset.blendRemove = 'true';
    removeButton.addEventListener('click', () => {
        row.remove();
        updateRowOptions();
    });

    row.append(selectLabel, percentLabel, removeButton);
    rowsContainer.append(row);
    updateRowOptions();
}

function updateRowOptions() {
    const selects = [...rowsContainer.querySelectorAll('select')];
    const usedIds = new Set(selects.map(select => select.value).filter(Boolean));
    for (const select of selects) {
        const ownId = select.value;
        for (const option of select.options) {
            option.disabled = Boolean(option.value && option.value !== ownId && usedIds.has(option.value));
        }
    }
    updateTotal();
}

function toIngredients() {
    return [...rowsContainer.querySelectorAll('.blend-row')].map(row => ({
        product_id: row.querySelector('select').value,
        percentage: Number(row.querySelector('[data-blend-percent]').value)
    }));
}

async function requestJson(path, options = {}) {
    const response = await fetch(`/api/custom-blends${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${sessionToken}`,
            'Content-Type': 'application/json',
            ...(options.headers || {})
        },
        signal: AbortSignal.timeout(12000)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Не удалось выполнить запрос. Попробуйте позже.');
    return body;
}

async function loadProducts() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    sessionToken = data.session?.access_token || '';
    if (!sessionToken) {
        showStatus('Чтобы отправить индивидуальную заявку, войдите в аккаунт.', 'warning');
        const login = document.createElement('a');
        login.className = 'btn btn--primary';
        login.href = `login.html?redirect=${encodeURIComponent('custom-order.html')}`;
        login.textContent = 'Войти или зарегистрироваться';
        status.append(' ', login);
        return;
    }
    const { products = [] } = await requestJson('/products');
    if (!products.length) {
        showStatus('Сейчас в каталоге нет масел, доступных для индивидуальной смеси.', 'warning');
        return;
    }
    selectedProducts = products;
    status.hidden = true;
    form.hidden = false;
    renderRow('', 50);
    renderRow('', 50);
}

addButton.addEventListener('click', () => {
    const currentCount = rowsContainer.querySelectorAll('.blend-row').length;
    if (currentCount >= 4) return;
    const nextCount = currentCount + 1;
    const basePercentage = Math.floor(100 / nextCount);
    [...rowsContainer.querySelectorAll('[data-blend-percent]')].forEach((field, index) => {
        field.value = String(basePercentage + (index === 0 ? 100 % nextCount : 0));
    });
    renderRow('', basePercentage);
});

form.addEventListener('submit', async event => {
    event.preventDefault();
    result.hidden = true;
    const ingredients = toIngredients();
    const total = ingredients.reduce((sum, item) => sum + item.percentage, 0);
    if (ingredients.length < 2 || ingredients.length > 4 ||
        ingredients.some(item => !item.product_id || !Number.isInteger(item.percentage) || item.percentage < 2) ||
        new Set(ingredients.map(item => item.product_id)).size !== ingredients.length ||
        total !== 100) {
        showStatus('Проверьте состав: выберите 2–4 разных масла и распределите ровно 100%.', 'error');
        return;
    }

    const idempotencyKey = 'custom-blend-request-id';
    let requestId = sessionStorage.getItem(idempotencyKey);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId || '')) {
        requestId = crypto.randomUUID();
        sessionStorage.setItem(idempotencyKey, requestId);
    }
    submitButton.disabled = true;
    submitButton.textContent = 'Отправляем заявку…';
    try {
        const payload = Object.fromEntries(new FormData(form));
        const { request } = await requestJson('/requests', {
            method: 'POST',
            body: JSON.stringify({
                ...payload,
                total_volume_ml: Number(payload.total_volume_ml),
                ingredients,
                request_id: requestId
            })
        });
        sessionStorage.removeItem(idempotencyKey);
        form.hidden = true;
        status.hidden = true;
        result.replaceChildren();
        const heading = document.createElement('h2');
        heading.textContent = 'Заявка отправлена';
        const message = document.createElement('p');
        message.textContent = `Номер заявки: ${request.id}. Мы рассчитаем стоимость и покажем предложение в вашем профиле. До согласования цены оплата не требуется.`;
        const profileLink = document.createElement('a');
        profileLink.className = 'btn btn--primary';
        profileLink.href = 'profile.html#tab-orders';
        profileLink.textContent = 'Перейти в профиль';
        result.append(heading, message, profileLink);
        result.hidden = false;
    } catch (error) {
        showStatus(error.message || 'Не удалось отправить заявку. Проверьте соединение и попробуйте снова.', 'error');
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = 'Отправить на расчёт';
    }
});

loadProducts().catch(error => {
    console.error('Custom blend page initialization failed:', error);
    showStatus(error.message || 'Не удалось загрузить каталог масел. Обновите страницу позже.', 'error');
});
