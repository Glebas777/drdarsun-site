import { supabase } from './supabase-client.js?v=site-auth-2';
import { getPaymentResultAction } from './payment-result-state.mjs';

const orderNumber = document.querySelector('[data-order-number]');
const paymentMessage = document.querySelector('[data-payment-message]');
const paymentTitle = document.querySelector('[data-payment-title]');
const paymentResult = document.querySelector('[data-payment-result]');
const paymentIcon = document.querySelector('[data-payment-icon]');
const searchParams = new URLSearchParams(window.location.search);
const requestedOrderId = searchParams.get('order_id') || '';
const isCustomBlendAdvance = searchParams.get('custom_blend') === '1';
const currentPage = window.location.pathname.split('/').pop();
const paymentIcons = {
    pending: '<svg viewBox="0 0 64 64"><circle cx="32" cy="33" r="21"/><path d="M32 20v14l9 6"/></svg>',
    success: '<svg viewBox="0 0 64 64"><path d="m17 33 10 10 21-23"/></svg>',
    fail: '<svg viewBox="0 0 64 64"><path d="m21 21 22 22m0-22L21 43"/></svg>'
};

function setResultState(state, title, message) {
    if (paymentResult) {
        paymentResult.classList.remove('payment-result--pending', 'payment-result--success', 'payment-result--fail');
        paymentResult.classList.add(`payment-result--${state}`);
    }
    if (paymentIcon) paymentIcon.innerHTML = paymentIcons[state];
    if (paymentTitle) paymentTitle.textContent = title;
    if (paymentMessage) paymentMessage.textContent = message;
    document.title = `${title} | Dr. DarSun`;
}

function clearCheckoutState({ clearCart = false } = {}) {
    if (clearCart) {
        try {
            localStorage.removeItem('cart');
        } catch (error) {
            console.error('Paid cart could not be cleared:', error);
        }
    }
    try {
        sessionStorage.removeItem('darsun_pending_checkout_request');
    } catch (error) {
        console.warn('Checkout idempotency key could not be cleared:', error);
    }
}

if (orderNumber && /^[A-Za-z0-9_-]{1,120}$/.test(requestedOrderId)) {
    orderNumber.textContent = `Номер заказа: ${requestedOrderId}`;
    orderNumber.hidden = false;
}

setResultState(
    'pending',
    isCustomBlendAdvance ? 'Проверяем аванс…' : 'Проверяем оплату…',
    'Запрашиваем подтверждение у платёжной системы. Не оплачивайте повторно, пока проверка не завершена.'
);

if (!/^[A-Za-z0-9_-]{1,120}$/.test(requestedOrderId)) {
    setResultState(
        'pending',
        'Не удалось найти заказ',
        'Номер заказа не передан. Проверьте раздел заказов в профиле или свяжитесь с поддержкой.'
    );
} else if (paymentMessage) {
    async function checkPaymentStatus() {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!session) return 'unauthenticated';
        const response = await fetch(
            `https://drdarsun-site-main.layero.app/api/payments/status/${encodeURIComponent(requestedOrderId)}`,
            {
                headers: { Authorization: `Bearer ${session.access_token}` },
                cache: 'no-store',
                signal: AbortSignal.timeout(6000)
            }
        );
        if (response.status === 401) return 'unauthenticated';
        if (response.status === 404) return null;
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || 'Не удалось проверить статус платежа.');
        return typeof result?.status === 'string' ? result.status : null;
    }

    (async () => {
        for (let attempt = 0; attempt < 6; attempt += 1) {
            try {
                const status = await checkPaymentStatus();
                if (status === 'unauthenticated') {
                    setResultState(
                        'pending',
                        'Войдите, чтобы проверить оплату',
                        'Мы не смогли подтвердить статус в этом аккаунте. Откройте профиль или войдите и проверьте заказ.'
                    );
                    return;
                }

                const action = getPaymentResultAction(status, currentPage);
                if (action === 'show-success' || action === 'redirect-success') {
                    if (!isCustomBlendAdvance) clearCheckoutState({ clearCart: true });
                    if (action === 'redirect-success') {
                        const blendQuery = isCustomBlendAdvance ? '&custom_blend=1' : '';
                        window.location.replace(`payment-success.html?order_id=${encodeURIComponent(requestedOrderId)}${blendQuery}`);
                        return;
                    }
                    setResultState(
                        'success',
                        isCustomBlendAdvance ? 'Аванс получен!' : 'Оплата прошла!',
                        isCustomBlendAdvance
                            ? 'Аванс за индивидуальную смесь подтверждён. Остаток к оплате появится в заказе после изготовления.'
                            : 'Оплата подтверждена. Заказ передан в обработку.'
                    );
                    return;
                }

                if (action === 'show-failure' || action === 'redirect-failure') {
                    clearCheckoutState();
                    if (action === 'redirect-failure') {
                        const blendQuery = isCustomBlendAdvance ? '&custom_blend=1' : '';
                        window.location.replace(`payment-fail.html?order_id=${encodeURIComponent(requestedOrderId)}${blendQuery}`);
                        return;
                    }
                    setResultState(
                        'fail',
                        isCustomBlendAdvance ? 'Аванс не оплачен' : 'Платёж не завершён',
                        isCustomBlendAdvance
                            ? 'Аванс за смесь не подтверждён. Вернитесь в профиль и проверьте, можно ли повторить оплату.'
                            : 'Платёж не подтверждён. Если сумма списалась, не оплачивайте повторно и свяжитесь с поддержкой.'
                    );
                    return;
                }
            } catch (error) {
                console.error('Payment status polling failed:', error);
                setResultState(
                    'pending',
                    'Проверка оплаты задерживается',
                    'Пока не удалось получить подтверждение. Не оплачивайте повторно; проверьте заказ в профиле или свяжитесь с поддержкой.'
                );
                return;
            }
            if (attempt < 5) await new Promise(resolve => setTimeout(resolve, 3000));
        }
        setResultState(
            'pending',
            'Платёж ещё обрабатывается',
            'Проверка может занять больше времени. Не оплачивайте заказ повторно; позднее проверьте статус в профиле.'
        );
    })();
}
