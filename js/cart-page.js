import { supabase } from './supabase-client.js?v=site-auth-2';
import {
    getFulfillmentFlags,
    initializeCartSync,
    persistCartToAccount,
    updateCartCount
} from './cart.js?v=cart-sync-1';

const cartItems = document.getElementById('cart-items');
const checkoutButton = document.getElementById('checkout-btn');
const checkoutForm = document.getElementById('checkout-form');
const copyCartButton = document.getElementById('cart-copy-list');
const currency = new Intl.NumberFormat('ru-RU');
const paymentHelp = document.getElementById('checkout-payment-help');
const fulfillmentNote = document.getElementById('cart-fulfillment-note');
const checkoutStatus = document.getElementById('checkout-status');
const checkoutStatusActions = document.getElementById('checkout-status-actions');
const checkoutRetryButton = document.getElementById('checkout-retry');
const paymentChoices = [...document.querySelectorAll('input[name="payment_method"]')];
let availablePaymentMethods = new Set();
let orderOptionsLoaded = false;
let orderOptionsFailed = false;
let cartFulfillmentVerified = false;
let cartFulfillmentFailed = false;
let activeRequestId = null;
const checkoutRequestStorageKey = 'darsun_pending_checkout_request';
if (checkoutButton) checkoutButton.disabled = true;

function getCheckoutRequestId() {
    if (activeRequestId) return activeRequestId;
    try {
        const storedId = sessionStorage.getItem(checkoutRequestStorageKey);
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storedId || '')) {
            activeRequestId = storedId;
            return activeRequestId;
        }
    } catch (error) {
        console.warn('Checkout idempotency key could not be loaded:', error);
    }
    activeRequestId = crypto.randomUUID();
    try {
        sessionStorage.setItem(checkoutRequestStorageKey, activeRequestId);
    } catch (error) {
        console.warn('Checkout idempotency key could not be saved:', error);
    }
    return activeRequestId;
}

function clearCheckoutRequestId() {
    activeRequestId = null;
    try {
        sessionStorage.removeItem(checkoutRequestStorageKey);
    } catch (error) {
        console.warn('Checkout idempotency key could not be cleared:', error);
    }
}

paymentChoices.forEach(choice => {
    choice.addEventListener('change', clearCheckoutRequestId);
});

function updateCheckoutAvailability() {
    let hasItems = false;
    try {
        hasItems = readCart().length > 0;
    } catch (error) {
        console.error('Cart could not be read while checking checkout availability:', error);
        hasItems = true;
    }

    const canCheckout = orderOptionsLoaded &&
        availablePaymentMethods.size > 0 &&
        (!hasItems || cartFulfillmentVerified);
    checkoutButton.disabled = !canCheckout;
    checkoutButton.textContent = !orderOptionsLoaded
        ? 'Проверяем способы заказа…'
        : hasItems && !cartFulfillmentVerified
            ? cartFulfillmentFailed ? 'Не удалось проверить товары' : 'Проверяем состав заказа…'
            : availablePaymentMethods.size
                ? 'Оформить заказ'
                : 'Заказы временно недоступны';
    const submitButton = checkoutForm?.querySelector('button[type="submit"]');
    if (submitButton) {
        submitButton.disabled = !orderOptionsLoaded || availablePaymentMethods.size === 0;
        submitButton.textContent = availablePaymentMethods.size
            ? 'Отправить заказ'
            : 'Заказы временно недоступны';
    }

    const checkoutUnavailable = hasItems && (
        cartFulfillmentFailed ||
        (orderOptionsLoaded && availablePaymentMethods.size === 0)
    );
    if (checkoutStatus) {
        checkoutStatus.hidden = !checkoutUnavailable;
        checkoutStatusActions.hidden = !checkoutUnavailable;
        if (checkoutUnavailable) {
            checkoutStatus.textContent = cartFulfillmentFailed
                ? 'Не удалось подтвердить данные товаров. Корзина сохранена; пока оформление недоступно. Напишите нам — поможем проверить заказ.'
                : orderOptionsFailed
                    ? 'Не удалось проверить оформление. Корзина сохранена на этом устройстве; повторите проверку или напишите нам.'
                    : 'Приём заказов временно приостановлен. Корзина сохранена; свяжитесь с нами, если нужна помощь.';
            checkoutRetryButton.hidden = !orderOptionsFailed || cartFulfillmentFailed;
        }
    }
}

async function loadOrderOptions() {
    try {
        const response = await fetch('https://drdarsun-site-main.layero.app/api/order-options', {
            cache: 'no-store',
            signal: AbortSignal.timeout(10_000)
        });
        const options = await response.json().catch(() => null);
        if (!response.ok || !options || typeof options !== 'object' ||
            !['cash', 'card', 'sbp'].every(method => typeof options[method] === 'boolean')) {
            throw new Error(options?.error || 'Не удалось проверить доступные способы заказа.');
        }
        availablePaymentMethods = new Set(
            paymentChoices
                .filter(choice => options[choice.value] === true)
                .map(choice => choice.value)
        );
        paymentChoices.forEach(choice => { choice.disabled = !availablePaymentMethods.has(choice.value); });
        orderOptionsLoaded = true;
        orderOptionsFailed = false;
        document.documentElement.dataset.orderIntake = availablePaymentMethods.size ? 'active' : 'paused';
        if (paymentHelp) {
            const hasOnlinePayment = availablePaymentMethods.has('card') || availablePaymentMethods.has('sbp');
            paymentHelp.textContent = hasOnlinePayment && availablePaymentMethods.has('cash')
                ? 'Выберите онлайн-оплату на защищённой странице или оплату курьеру при получении.'
                : hasOnlinePayment
                    ? 'Оплата откроется на защищённой странице провайдера. Заказ перейдёт в обработку после подтверждения платежа.'
                    : availablePaymentMethods.has('cash')
                        ? 'Заказ будет сохранён после подтверждения. Оплата — курьеру при получении.'
                        : 'Приём заказов временно приостановлен. Корзина сохранится на этом устройстве.';
        }
    } catch (error) {
        console.error('Order availability check failed:', error);
        availablePaymentMethods.clear();
        orderOptionsLoaded = true;
        orderOptionsFailed = true;
        if (paymentHelp) paymentHelp.textContent = 'Не удалось проверить доступность оформления. Повторите проверку или свяжитесь с нами.';
    }
    updateCheckoutAvailability();
}

checkoutRetryButton?.addEventListener('click', async () => {
    checkoutRetryButton.disabled = true;
    checkoutRetryButton.textContent = 'Проверяем…';
    await loadOrderOptions();
    checkoutRetryButton.disabled = false;
    checkoutRetryButton.textContent = 'Повторить проверку';
});

function updateFulfillmentNote(message) {
    if (!fulfillmentNote) return;
    fulfillmentNote.textContent = message;
    fulfillmentNote.hidden = !message;
}

async function verifyCartFulfillment() {
    let cart;
    try {
        cart = readCart();
    } catch (error) {
        cartFulfillmentVerified = false;
        updateFulfillmentNote(error.message);
        updateCheckoutAvailability();
        return;
    }
    if (!cart.length) {
        cartFulfillmentVerified = true;
        cartFulfillmentFailed = false;
        updateFulfillmentNote('');
        updateCheckoutAvailability();
        return;
    }

    cartFulfillmentVerified = false;
    cartFulfillmentFailed = false;
    updateFulfillmentNote('Проверяем, какие товары изготавливаются после заказа…');
    updateCheckoutAvailability();
    try {
        const productIds = [...new Set(cart.map(item => item.id))];
        const { data: products, error } = await supabase
            .from('products')
            .select('id,is_perishable,made_to_order,shelf_life_months')
            .in('id', productIds);
        if (error) throw error;
        if (!Array.isArray(products) || products.length !== productIds.length) {
            throw new Error('В корзине есть товар, для которого не удалось проверить способ изготовления.');
        }

        const fulfillmentById = new Map(products.map(product => {
            return [String(product.id), getFulfillmentFlags(product)];
        }));
        const refreshedCart = cart.map(item => {
            const fulfillment = fulfillmentById.get(item.id);
            if (!fulfillment) throw new Error('Не удалось проверить способ изготовления одного из товаров.');
            return { ...item, ...fulfillment };
        });
        await writeCart(refreshedCart);
        cartFulfillmentVerified = true;
        updateFulfillmentNote(refreshedCart.some(item => item.made_to_order)
            ? 'В корзине есть товары «под заказ»: их изготовят после принятия заказа. Обычные товары из этой корзины отправим вместе с ними.'
            : '');
        renderCart();
    } catch (error) {
        console.error('Cart fulfillment lookup failed:', error);
        cartFulfillmentFailed = true;
        updateFulfillmentNote('');
    }
    updateCheckoutAvailability();
}

function showToast(message, type = 'success') {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    container.scrollTop = container.scrollHeight;
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 350);
    }, 3200);
}

function readCart() {
    let parsed;
    try {
        parsed = JSON.parse(localStorage.getItem('cart') || '[]');
    } catch (error) {
        console.error('Cart data is invalid:', error);
        throw new Error('Не удалось прочитать корзину. Очистите данные сайта и добавьте товары снова.');
    }
    if (!Array.isArray(parsed)) throw new Error('Формат корзины повреждён.');
    return parsed.filter(item =>
        item &&
        item.id != null &&
        typeof item.name === 'string' &&
        Number.isFinite(Number(item.price)) &&
        Number(item.price) >= 0 &&
        Number.isInteger(Number(item.quantity)) &&
        Number(item.quantity) > 0
    ).map(item => ({ ...item, id: String(item.id), price: Number(item.price), quantity: Number(item.quantity) }));
}

async function copyCartList() {
    let cart;
    try {
        cart = readCart();
    } catch (error) {
        showToast(error.message, 'error');
        return;
    }
    if (!cart.length) {
        showToast('Корзина пуста — нечего копировать.', 'error');
        return;
    }

    const lines = cart.map(item =>
        `• ${item.name} × ${item.quantity} — ${currency.format(item.price * item.quantity)} ₽`
    );
    const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const text = `Список покупок Dr. DarSun\n${lines.join('\n')}\nИтого: ${currency.format(total)} ₽`;
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            let copied = false;
            try {
                textarea.select();
                copied = document.execCommand('copy');
            } finally {
                textarea.remove();
            }
            if (!copied) throw new Error('Clipboard copy was rejected.');
        }
        showToast('Список корзины скопирован.');
    } catch (error) {
        console.error('Cart list could not be copied:', error);
        showToast('Не удалось скопировать список. Проверьте разрешение на буфер обмена.', 'error');
    }
}

copyCartButton?.addEventListener('click', copyCartList);

function writeCart(cart) {
    localStorage.setItem('cart', JSON.stringify(cart));
    return persistCartToAccount(cart);
}

function setImageSource(image, source) {
    const placeholder = 'assets/images/product-bottle-placeholder.png';
    image.addEventListener('error', () => {
        if (image.dataset.placeholderApplied) return;
        image.dataset.placeholderApplied = 'true';
        image.src = placeholder;
    }, { once: true });
    if (typeof source !== 'string' || !source.trim()) {
        image.src = placeholder;
        return;
    }
    try {
        const url = new URL(source, window.location.href);
        if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Unsupported image URL');
        image.src = url.href;
    } catch (error) {
        console.warn('Cart item image URL ignored:', error);
        image.src = placeholder;
    }
}

function createCartItem(item) {
    const row = document.createElement('article');
    row.className = 'cart-item';

    const imageFrame = document.createElement('div');
    imageFrame.className = 'cart-item__img';
    const image = document.createElement('img');
    image.alt = item.name;
    image.loading = 'lazy';
    image.decoding = 'async';
    setImageSource(image, item.image);
    imageFrame.appendChild(image);

    const info = document.createElement('div');
    info.className = 'cart-item__info';
    const name = document.createElement('h2');
    name.textContent = item.name;
    const price = document.createElement('p');
    price.className = 'cart-item__price';
    price.textContent = `${currency.format(item.price)} ₽`;
    if (item.made_to_order === true || item.is_perishable === true) {
        const fulfillment = document.createElement('p');
        fulfillment.className = 'cart-item__fulfillment';
        fulfillment.textContent = item.is_perishable === true
            ? 'Скоропортящийся продукт · изготовим после заказа'
            : 'Изготовим после заказа';
        info.append(name, fulfillment, price);
    } else {
        info.append(name, price);
    }

    const quantity = document.createElement('div');
    quantity.className = 'cart-item__qty';
    const decrement = document.createElement('button');
    decrement.type = 'button';
    decrement.dataset.cartAction = 'decrease';
    decrement.dataset.itemId = item.id;
    decrement.setAttribute('aria-label', `Уменьшить количество: ${item.name}`);
    decrement.textContent = '−';
    const count = document.createElement('span');
    count.textContent = String(item.quantity);
    count.setAttribute('aria-label', 'Количество');
    const increment = document.createElement('button');
    increment.type = 'button';
    increment.dataset.cartAction = 'increase';
    increment.dataset.itemId = item.id;
    increment.setAttribute('aria-label', `Увеличить количество: ${item.name}`);
    increment.textContent = '+';
    increment.disabled = item.quantity >= 99;
    quantity.append(decrement, count, increment);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'cart-item__remove';
    remove.dataset.cartAction = 'remove';
    remove.dataset.itemId = item.id;
    remove.textContent = 'Убрать из корзины';
    remove.setAttribute('aria-label', `Убрать ${item.name} из корзины`);

    row.append(imageFrame, info, quantity, remove);
    return row;
}

function renderCart() {
    let cart;
    try {
        cart = readCart();
    } catch (error) {
        cartItems.replaceChildren();
        if (copyCartButton) copyCartButton.disabled = true;
        const message = document.createElement('p');
        message.className = 'cart-empty';
        message.textContent = error.message;
        cartItems.appendChild(message);
        checkoutButton.hidden = true;
        checkoutForm.hidden = true;
        return;
    }

    const empty = cart.length === 0;
    if (copyCartButton) copyCartButton.disabled = empty;
    cartItems.replaceChildren();
    checkoutButton.hidden = empty;
    if (empty) {
        updateFulfillmentNote('');
        const state = document.createElement('section');
        state.className = 'cart-empty';
        const title = document.createElement('h2');
        title.textContent = 'Корзина пока пуста';
        const message = document.createElement('p');
        message.textContent = 'Выберите любимые продукты в каталоге — и они появятся здесь.';
        const link = document.createElement('a');
        link.className = 'btn btn--primary';
        link.href = 'catalog.html';
        link.textContent = 'Перейти в каталог';
        state.append(title, message, link);
        cartItems.appendChild(state);
        checkoutForm.hidden = true;
    } else {
        cartItems.append(...cart.map(createCartItem));
    }
    updateCheckoutAvailability();

    const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    document.getElementById('sum-subtotal').textContent = `${currency.format(total)} ₽`;
    document.getElementById('sum-total').textContent = `${currency.format(total)} ₽`;
}

cartItems?.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-cart-action]');
    if (!button) return;
    const { cartAction, itemId } = button.dataset;
    let cart;
    try {
        cart = readCart();
    } catch (error) {
        showToast(error.message, 'error');
        return;
    }
    const item = cart.find(entry => entry.id === itemId);
    if (!item) return;

    if (cartAction === 'increase') item.quantity += 1;
    else if (cartAction === 'decrease') item.quantity -= 1;
    if (cartAction === 'remove' || item.quantity <= 0) cart = cart.filter(entry => entry.id !== itemId);
    try {
        await writeCart(cart);
        renderCart();
        await verifyCartFulfillment();
        loadOrderOptions();
    } catch (error) {
        console.error('Cart update failed:', error);
        showToast('Не удалось сохранить корзину.', 'error');
    }
});

checkoutButton?.addEventListener('click', async () => {
    if (!availablePaymentMethods.size) return showToast('Оформление заказов сейчас недоступно.', 'error');
    if (!cartFulfillmentVerified) return showToast('Сначала дождитесь проверки состава заказа.', 'error');
    let cart;
    try {
        cart = readCart();
    } catch (error) {
        return showToast(error.message, 'error');
    }
    if (!cart.length) return showToast('Сначала добавьте товары в корзину.', 'error');

    let session;
    let error;
    try {
        ({ data: { session }, error } = await supabase.auth.getSession());
    } catch (sessionError) {
        console.error('Checkout session lookup failed:', sessionError);
        return showToast('Не удалось проверить вход. Обновите страницу и попробуйте снова.', 'error');
    }
    if (error) return showToast('Не удалось проверить вход: ' + error.message, 'error');
    if (!session) {
        window.location.href = `login.html?redirect=${encodeURIComponent('cart.html')}`;
        return;
    }

    const emailInput = document.getElementById('order-email');
    emailInput.value = session.user.email || '';
    emailInput.title = session.user.email || '';
    if (!emailInput.value) return showToast('В аккаунте не указан адрес почты.', 'error');
    const nameInput = document.getElementById('order-name');
    if (!nameInput.value && session.user.user_metadata.full_name) {
        nameInput.value = session.user.user_metadata.full_name;
    }
    checkoutForm.hidden = false;
    checkoutButton.hidden = true;
    document.getElementById('order-name').focus();
});

checkoutForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!checkoutForm.reportValidity()) return;
    if (!cartFulfillmentVerified) return showToast('Не удалось проверить способ изготовления товаров. Обновите страницу.', 'error');
    const paymentMethod = checkoutForm.querySelector('input[name="payment_method"]:checked')?.value;
    if (!paymentMethod || !availablePaymentMethods.has(paymentMethod)) {
        return showToast('Выберите один из доступных способов оплаты.', 'error');
    }

    const submitButton = checkoutForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    submitButton.textContent = 'Отправляем…';
    paymentChoices.forEach(choice => { choice.disabled = true; });
    try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw new Error('Не удалось проверить вход. Обновите страницу и попробуйте снова.');
        if (!session) {
            window.location.href = `login.html?redirect=${encodeURIComponent('cart.html')}`;
            return;
        }

        const requestId = getCheckoutRequestId();
        const orderResponse = await fetch('https://drdarsun-site-main.layero.app/api/orders', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                customer_name: document.getElementById('order-name').value.trim(),
                customer_phone: document.getElementById('order-phone').value.trim(),
                delivery_address: document.getElementById('order-address').value.trim(),
                payment_method: paymentMethod,
                request_id: requestId,
                items: readCart().map(item => ({ id: item.id, quantity: item.quantity }))
            })
        });
        const result = await orderResponse.json().catch(() => null);
        if (!orderResponse.ok) {
            const orderError = new Error(result?.error || 'Не удалось отправить заказ. Попробуйте позже.');
            orderError.code = result?.code;
            throw orderError;
        }
        if (!result?.order?.id) throw new Error('Заказ не подтверждён сервером. Проверьте раздел заказов профиля.');

        const orderPaymentMethod = result.order.payment_method || paymentMethod;
        if (orderPaymentMethod !== 'cash') {
            if (result.payment_status === 'succeeded') {
                await writeCart([]);
                renderCart();
                loadOrderOptions();
                verifyCartFulfillment();
                await updateCartCount();
                clearCheckoutRequestId();
                window.location.replace(`payment-success.html?order_id=${encodeURIComponent(result.order.id)}`);
                return;
            }
            if (typeof result.confirmation_url === 'string' && result.confirmation_url.startsWith('https://')) {
                window.location.assign(result.confirmation_url);
                return;
            }
            throw new Error('Платёжная ссылка не получена. Заказ сохранён; проверьте его в профиле.');
        }
        await writeCart([]);
        renderCart();
        await updateCartCount();
        clearCheckoutRequestId();
        const confirmation = document.createElement('section');
        confirmation.className = 'order-confirmation';
        confirmation.setAttribute('role', 'status');
        const title = document.createElement('h2');
        title.textContent = 'Заказ оформлен';
        const message = document.createElement('p');
        message.textContent = `Заказ №${result.order.id} сохранён. Оплатите курьеру при получении.`;
        const link = document.createElement('a');
        link.className = 'btn btn--primary';
        link.href = 'profile.html';
        link.textContent = 'Перейти в профиль';
        confirmation.append(title, message, link);
        cartItems.replaceChildren(confirmation);
        checkoutButton.hidden = true;
        checkoutForm.hidden = true;
    } catch (error) {
        console.error('Order submission failed:', error);
        if (['PAYMENT_CREATION_FAILED', 'CHECKOUT_REQUEST_CONFLICT'].includes(error.code)) {
            clearCheckoutRequestId();
        }
        showToast(error.message || 'Не удалось отправить заказ. Попробуйте позже.', 'error');
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = 'Отправить заказ';
        paymentChoices.forEach(choice => {
            choice.disabled = !availablePaymentMethods.has(choice.value);
        });
    }
});

initializeCartSync().then(async () => {
    renderCart();
    await Promise.all([verifyCartFulfillment(), loadOrderOptions()]);
});

supabase.auth.getSession().then(({ data, error }) => {
    if (error) {
        showToast('Не удалось загрузить почту аккаунта: ' + error.message, 'error');
        return;
    }
    const emailInput = document.getElementById('order-email');
    if (emailInput && data.session?.user.email) {
        emailInput.value = data.session.user.email;
        emailInput.title = data.session.user.email;
    }
}).catch(error => {
    console.error('Checkout email lookup failed:', error);
    showToast('Не удалось загрузить почту аккаунта.', 'error');
});
