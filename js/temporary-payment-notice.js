const purchasePages = new Set([
    '/catalog.html',
    '/product.html',
    '/custom-order.html'
]);

if (purchasePages.has(window.location.pathname)) {
    let options = null;
    try {
        const response = await fetch('https://drdarsun-site-main.layero.app/api/order-options', {
            cache: 'no-store',
            signal: AbortSignal.timeout(10_000)
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result ||
            !['cash', 'card', 'sbp'].every(method => typeof result[method] === 'boolean')) {
            throw new Error(result?.error || 'Order availability is unavailable.');
        }
        options = result;
    } catch (error) {
        console.error('Payment notice could not load order options:', error);
    }

    if (!options || (!options.card && !options.sbp)) {
        const style = document.createElement('link');
        style.rel = 'stylesheet';
        style.href = `${new URL('../css/temporary-payment-notice.css', import.meta.url).href}?v=payment-ready-1`;
        document.head.appendChild(style);

        let isHidden = false;
        try {
            isHidden = localStorage.getItem('drdarsun-payment-notice-hidden') === 'true';
        } catch (error) {
            console.warn('Payment notice preference could not be loaded:', error);
        }

        const notice = document.createElement('aside');
        notice.className = 'payment-notice';
        notice.setAttribute('aria-label', 'Информация об оформлении заказов');

        const message = document.createElement('div');
        message.className = 'payment-notice__message';
        const title = document.createElement('strong');
        title.textContent = !options
            ? 'Не удалось проверить оформление'
            : options.cash ? 'Оплата курьеру при получении' : 'Приём заказов временно приостановлен';
        const description = document.createElement('p');
        description.textContent = !options
            ? 'Попробуйте позже или напишите нам — поможем с вопросом по заказу.'
            : options.cash
                ? 'Сейчас доступна оплата наличными при получении. Онлайн-оплата временно недоступна.'
                : 'Сейчас мы не принимаем заказы. Напишите нам, если нужна помощь с выбором.';
        const supportLink = document.createElement('a');
        supportLink.href = 'mailto:drdarsunhelper@gmail.com';
        supportLink.textContent = 'Связаться с нами';
        message.append(title, description, supportLink);

        const hideButton = document.createElement('button');
        hideButton.className = 'payment-notice__hide';
        hideButton.type = 'button';
        hideButton.setAttribute('aria-label', 'Свернуть уведомление');
        hideButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';

        const reopenButton = document.createElement('button');
        reopenButton.className = 'payment-notice__reopen';
        reopenButton.type = 'button';
        reopenButton.setAttribute('aria-label', 'Развернуть уведомление об оформлении заказов');
        reopenButton.textContent = options?.cash ? 'Доступность заказа' : 'Оформление';
        reopenButton.hidden = !isHidden;
        notice.hidden = isHidden;
        notice.append(message, hideButton);

        const header = document.querySelector('.header');
        if (header) {
            header.after(notice, reopenButton);
        } else {
            document.body.append(notice, reopenButton);
        }

        function setHidden(hidden) {
            notice.hidden = hidden;
            reopenButton.hidden = !hidden;
            try {
                localStorage.setItem('drdarsun-payment-notice-hidden', String(hidden));
            } catch (error) {
                console.warn('Payment notice preference could not be saved:', error);
            }
        }

        hideButton.addEventListener('click', () => setHidden(true));
        reopenButton.addEventListener('click', () => setHidden(false));
    }
}
