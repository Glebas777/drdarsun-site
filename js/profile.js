import { supabase } from './supabase-client.js?v=site-auth-2';
import { PASSWORD_MIN_LENGTH, getPasswordCriteria, checkPasswordBreach } from './password-policy.mjs';
import { approveQrLogin, getQrLoginId, startQrScanner } from './qr-login.js';
import { getFavoriteProducts, toggleFavorite } from './favorites.js';
import { addItemsToCart, addToCart } from './cart.js?v=cart-sync-1';
import { initializeTelegramProfile } from './telegram-profile.js?v=telegram-account-auth-1';
import { calculateAvatarCrop } from './avatar-crop.mjs';

let resolveProfileDeviceSetup;
window.profileDeviceSetup = new Promise(resolve => {
    resolveProfileDeviceSetup = resolve;
});

// Функция для тостов
window.showToast = function(message, type = 'success', durationMs = 3000) {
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
    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 400);
    }, Math.max(1000, durationMs));
    return toast;
};

async function repeatOrder(order, button) {
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = 'Проверяем каталог…';
    try {
        const orderLines = Array.isArray(order.items)
            ? order.items.filter(item => item && (item.product_id ?? item.id) != null)
            : [];
        if (!orderLines.length) {
            showToast('В этом заказе нет позиций, которые можно проверить.', 'error');
            return;
        }

        const productIds = [...new Set(orderLines.map(item => String(item.product_id ?? item.id)))];
        const { data: currentProducts, error } = await supabase
            .from('products')
            .select('id,name,price,image_url')
            .in('id', productIds)
            .abortSignal(AbortSignal.timeout(8000));
        if (error) throw error;

        const productById = new Map((currentProducts || []).map(product => [String(product.id), product]));
        let unavailableCount = 0;
        const itemsToAdd = [];
        for (const line of orderLines) {
            const product = productById.get(String(line.product_id ?? line.id));
            const quantity = Number(line.quantity);
            const price = product?.price == null || product.price === '' ? Number.NaN : Number(product.price);
            if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 99 ||
                typeof product.name !== 'string' || !Number.isFinite(price) || price < 0) {
                unavailableCount += 1;
                continue;
            }
            itemsToAdd.push({
                id: product.id,
                name: product.name,
                price,
                image: product.image_url || '',
                quantity
            });
        }

        if (!itemsToAdd.length) {
            showToast('Ни одну позицию не удалось подтвердить по текущему каталогу.', 'error');
            return;
        }
        const added = await addItemsToCart(itemsToAdd);
        if (added && unavailableCount > 0) {
            showToast(`Добавлены позиции из каталога. ${unavailableCount} позицию пропустили: товар снят с публикации или не указана актуальная цена.`, 'error', 5000);
        }
    } catch (error) {
        console.error('Order could not be repeated:', error);
        showToast('Не удалось проверить актуальные товары. Попробуйте позже.', 'error');
    } finally {
        button.disabled = false;
        button.textContent = originalLabel;
    }
}

function getOrderStatus(status) {
    const labels = {
        pending: 'Ожидает подтверждения',
        paid: 'Оплачен',
        processing: 'Готовится',
        accepted: 'Курьер назначен',
        in_transit: 'В пути',
        delivered: 'Доставлен',
        cancelled: 'Отменён'
    };
    const stages = {
        pending: 0,
        paid: 0,
        processing: 1,
        accepted: 2,
        in_transit: 2,
        delivered: 3
    };
    const normalized = typeof status === 'string' ? status.trim().toLowerCase() : '';
    return {
        label: Object.hasOwn(labels, normalized) ? labels[normalized] : 'Статус уточняется',
        stage: Object.hasOwn(stages, normalized) ? stages[normalized] : null,
        cancelled: normalized === 'cancelled'
    };
}

function createOrderProgress(stage, cancelled) {
    const progress = document.createElement('ol');
    progress.className = `order-progress${cancelled ? ' order-progress--cancelled' : ''}`;
    progress.setAttribute('aria-label', 'Этапы выполнения заказа');
    if (cancelled) {
        const item = document.createElement('li');
        item.className = 'order-progress__cancelled';
        item.textContent = 'Заказ отменён';
        progress.appendChild(item);
        return progress;
    }

    ['Получен', 'Подготовка', 'Курьер', 'Доставлен'].forEach((label, index) => {
        const item = document.createElement('li');
        item.className = 'order-progress__step';
        if (stage !== null && index < stage) item.classList.add('is-complete');
        if (stage === index) {
            item.classList.add('is-current');
            item.setAttribute('aria-current', 'step');
        }
        const marker = document.createElement('span');
        marker.className = 'order-progress__marker';
        marker.setAttribute('aria-hidden', 'true');
        const text = document.createElement('span');
        text.textContent = label;
        item.append(marker, text);
        progress.appendChild(item);
    });
    return progress;
}

// Функция выбора готовой аватарки (вызывается из HTML)
window.selectAvatar = async function(src) {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
            showToast('Войдите в аккаунт, чтобы изменить аватар.', 'error');
            return;
        }

        const { error } = await supabase
            .from('wallets')
            .upsert({ user_id: session.user.id, avatar_url: src }, { onConflict: 'user_id' });
        if (error) throw error;

        document.getElementById('current-avatar').src = src;
        document.getElementById('avatar-modal').style.display = 'none';
        showToast('Аватарка обновлена!');
    } catch (error) {
        console.error('Profile avatar could not be saved:', error);
        showToast('Не удалось сохранить аватар. Попробуйте ещё раз.', 'error');
    }
};

async function ensureCurrentDevice(session) {
    let deviceKey = localStorage.getItem('device_key');
    const deviceUserId = localStorage.getItem('device_user_id');
    const pendingUserId = localStorage.getItem('pending_device_registration');

    const registerDevice = async () => {
        deviceKey = crypto.randomUUID();
        localStorage.setItem('device_key', deviceKey);
        localStorage.setItem('device_user_id', session.user.id);
        const { error } = await supabase.from('devices').upsert({
            user_id: session.user.id,
            device_key: deviceKey,
            device_name: navigator.userAgent,
            last_active: new Date().toISOString()
        }, { onConflict: 'device_key' }).abortSignal(AbortSignal.timeout(8000));
        if (error) {
            localStorage.removeItem('device_key');
            localStorage.removeItem('device_user_id');
            throw error;
        }
        localStorage.removeItem('pending_device_registration');
        return deviceKey;
    };

    if (!deviceKey || (deviceUserId && deviceUserId !== session.user.id)) {
        return registerDevice();
    }

    const { data, error } = await supabase
        .from('devices')
        .select('device_key')
        .eq('user_id', session.user.id)
        .eq('device_key', deviceKey)
        .maybeSingle()
        .abortSignal(AbortSignal.timeout(8000));
    if (error) throw error;
    if (!data) {
        if (pendingUserId === session.user.id) return registerDevice();
        return null;
    }
    if (!deviceUserId) localStorage.setItem('device_user_id', session.user.id);
    localStorage.removeItem('pending_device_registration');
    return deviceKey;
}

async function init() {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !session) {
        showToast('Сессия истекла. Войдите заново.', 'error');
        resolveProfileDeviceSetup();
        return window.location.href = 'login.html';
    }

    document.getElementById('user-name').textContent = session.user.user_metadata.full_name || 'Гость';
    document.getElementById('user-email').textContent = session.user.email;
    document.getElementById('settings-name').value = session.user.user_metadata.full_name || '';
    document.getElementById('settings-email').value = session.user.email || '';

    try {
        const deviceKey = await ensureCurrentDevice(session);
        if (!deviceKey) {
            localStorage.removeItem('device_key');
            localStorage.removeItem('device_user_id');
            await supabase.auth.signOut({ scope: 'local' });
            resolveProfileDeviceSetup();
            return window.location.href = 'index.html';
        }
    } catch (error) {
        console.error('Device session registration failed:', error);
        showToast('Не удалось проверить устройство. Профиль откроется, но управление сессиями может быть недоступно.', 'error');
    }
    resolveProfileDeviceSetup();

    initializeTelegramProfile(session).catch(error => {
        console.error('Telegram profile initialization failed:', error);
    });

    // 2. АВАТАРКА
    const avatarInput = document.getElementById('avatar-input');
    const currentAvatar = document.getElementById('current-avatar');
    const editorModal = document.getElementById('avatar-editor-modal');
    const editorImage = document.getElementById('editor-image');
    const cropArea = document.getElementById('crop-area');
    const editorSave = document.getElementById('editor-save');
    const editorCancel = document.getElementById('editor-cancel');
    const editorZoom = document.getElementById('avatar-zoom');
    const avatarPreview = document.getElementById('avatar-preview');
    const chooseAvatarBtn = document.getElementById('choose-avatar-btn');
    const avatarModal = document.getElementById('avatar-modal');

    if (currentAvatar) {
        try {
            const { data: w, error } = await supabase
                .from('wallets')
                .select('avatar_url')
                .eq('user_id', session.user.id)
                .maybeSingle()
                .abortSignal(AbortSignal.timeout(8000));
            if (error) throw error;
            if (w?.avatar_url) currentAvatar.src = w.avatar_url;
        } catch (error) {
            console.error('Profile avatar lookup failed:', error);
        }
    }

    let cropImage;
    let cropZoom = 1;
    let cropOffsetX = 0;
    let cropOffsetY = 0;
    let pointerId = null;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragOffsetX = 0;
    let dragOffsetY = 0;
    let savingAvatar = false;

    function renderAvatarCrop() {
        if (!cropImage || !cropArea || !editorImage) return;
        const viewportSize = cropArea.clientWidth;
        const crop = calculateAvatarCrop(
            cropImage.naturalWidth,
            cropImage.naturalHeight,
            viewportSize,
            cropZoom,
            cropOffsetX,
            cropOffsetY
        );
        editorImage.style.width = `${crop.width}px`;
        editorImage.style.height = `${crop.height}px`;
        editorImage.style.left = `${crop.left}px`;
        editorImage.style.top = `${crop.top}px`;
    }

    function closeAvatarEditor() {
        editorModal.style.display = 'none';
        avatarInput.value = '';
        cropImage = null;
        cropOffsetX = 0;
        cropOffsetY = 0;
        avatarPreview?.focus();
    }

    if (avatarInput) {
        avatarInput.addEventListener('change', event => {
            const file = event.target.files?.[0];
            if (!file) return;
            if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                showToast('Выберите изображение JPG, PNG или WebP.', 'error');
                avatarInput.value = '';
                return;
            }
            if (file.size > 10 * 1024 * 1024) {
                showToast('Файл слишком большой. Максимум 10 МБ.', 'error');
                avatarInput.value = '';
                return;
            }
            const reader = new FileReader();
            reader.onload = (event) => {
                if (typeof event.target?.result !== 'string') {
                    showToast('Не удалось прочитать файл. Попробуйте другое фото.', 'error');
                    avatarInput.value = '';
                    return;
                }
                const image = new Image();
                image.onload = () => {
                    if (image.naturalWidth * image.naturalHeight > 20_000_000) {
                        showToast('Изображение слишком большое. Выберите фото меньшего разрешения.', 'error');
                        avatarInput.value = '';
                        return;
                    }
                    cropImage = image;
                    cropZoom = 1;
                    cropOffsetX = 0;
                    cropOffsetY = 0;
                    editorZoom.value = '1';
                    editorImage.src = event.target.result;
                    editorModal.style.display = 'flex';
                    renderAvatarCrop();
                    editorSave.focus();
                };
                image.onerror = () => {
                    showToast('Не удалось открыть это изображение.', 'error');
                    avatarInput.value = '';
                };
                image.src = event.target.result;
            };
            reader.onerror = () => {
                showToast('Не удалось прочитать файл. Попробуйте другое фото.', 'error');
                avatarInput.value = '';
            };
            reader.readAsDataURL(file);
        });
    }

    if (chooseAvatarBtn) {
        chooseAvatarBtn.addEventListener('click', () => {
            avatarModal.style.display = 'flex';
        });
    }

    if (cropArea) {
        cropArea.style.touchAction = 'none';
        cropArea.addEventListener('pointerdown', event => {
            if (!cropImage || event.button > 0) return;
            pointerId = event.pointerId;
            dragStartX = event.clientX;
            dragStartY = event.clientY;
            dragOffsetX = cropOffsetX;
            dragOffsetY = cropOffsetY;
            cropArea.setPointerCapture(pointerId);
            cropArea.style.cursor = 'grabbing';
            event.preventDefault();
        });
        cropArea.addEventListener('pointermove', event => {
            if (pointerId !== event.pointerId || !cropImage) return;
            cropOffsetX = dragOffsetX + event.clientX - dragStartX;
            cropOffsetY = dragOffsetY + event.clientY - dragStartY;
            renderAvatarCrop();
        });
        const finishDragging = event => {
            if (pointerId !== event.pointerId) return;
            pointerId = null;
            cropArea.style.cursor = 'grab';
        };
        cropArea.addEventListener('pointerup', finishDragging);
        cropArea.addEventListener('pointercancel', finishDragging);
        cropArea.addEventListener('lostpointercapture', finishDragging);
    }

    if (editorZoom) {
        editorZoom.addEventListener('input', () => {
            cropZoom = Number(editorZoom.value);
            renderAvatarCrop();
        });
    }

    if (editorSave) {
        editorSave.addEventListener('click', async () => {
            if (!cropImage || savingAvatar) return;
            savingAvatar = true;
            editorSave.disabled = true;
            editorCancel.disabled = true;
            editorSave.textContent = 'Сохраняем…';
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 300;
                canvas.height = 300;
                const context = canvas.getContext('2d');
                if (!context) throw new Error('Canvas is unavailable.');
                context.fillStyle = '#101510';
                context.fillRect(0, 0, canvas.width, canvas.height);

                const viewportSize = cropArea.clientWidth;
                const crop = calculateAvatarCrop(
                    cropImage.naturalWidth,
                    cropImage.naturalHeight,
                    viewportSize,
                    cropZoom,
                    cropOffsetX,
                    cropOffsetY
                );
                const canvasScale = canvas.width / viewportSize;
                context.drawImage(
                    cropImage,
                    crop.left * canvasScale,
                    crop.top * canvasScale,
                    crop.width * canvasScale,
                    crop.height * canvasScale
                );
                const base64 = canvas.toDataURL('image/jpeg', 0.82);
                const { error } = await supabase
                    .from('wallets')
                    .upsert({ user_id: session.user.id, avatar_url: base64 }, { onConflict: 'user_id' });
                if (error) throw error;
                currentAvatar.src = base64;
                showToast('Аватарка обновлена!');
                closeAvatarEditor();
            } catch (error) {
                console.error('Profile avatar edit failed:', error);
                showToast('Не удалось сохранить аватар. Попробуйте ещё раз.', 'error');
            } finally {
                savingAvatar = false;
                editorSave.disabled = false;
                editorCancel.disabled = false;
                editorSave.textContent = 'Сохранить';
            }
        });
    }

    if (editorCancel) {
        editorCancel.addEventListener('click', closeAvatarEditor);
    }
    editorModal?.addEventListener('click', event => {
        if (event.target === editorModal && !savingAvatar) closeAvatarEditor();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && editorModal?.style.display === 'flex' && !savingAvatar) {
            closeAvatarEditor();
        }
    });

    // 5. ЗАКАЗЫ
    const ordersList = document.getElementById('orders-list');
    const exportOrdersButton = document.getElementById('export-orders-csv');
    if (exportOrdersButton) exportOrdersButton.disabled = true;
    if (ordersList) {
        try {
            const { data: orders, error } = await supabase
                .from('orders')
                .select('*')
                .eq('user_id', session.user.id)
                .order('created_at', { ascending: false })
                .abortSignal(AbortSignal.timeout(8000));
            if (error) throw error;
            if (!orders?.length) {
                ordersList.innerHTML = '<div class="empty-state">У вас пока нет заказов.</div>';
            } else {
                if (exportOrdersButton) {
                    exportOrdersButton.disabled = false;
                    exportOrdersButton.onclick = () => {
                        const escapeCsv = value => {
                            let text = value == null ? '' : String(value);
                            if (/^[=+\-@]/.test(text)) text = `'${text}`;
                            return `"${text.replaceAll('"', '""')}"`;
                        };
                        const rows = [['Номер заказа', 'Дата', 'Статус', 'Сумма', 'Позиций']];
                        orders.forEach(order => {
                            const items = Array.isArray(order.items) ? order.items : [];
                            rows.push([
                                String(order.id || ''),
                                order.created_at ? new Date(order.created_at).toLocaleString('ru-RU') : '',
                                getOrderStatus(order.status).label,
                                order.total == null ? '' : String(order.total),
                                String(items.length)
                            ]);
                        });
                        const csv = '\uFEFF' + rows.map(row => row.map(escapeCsv).join(',')).join('\r\n');
                        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = `drdarsun-orders-${new Date().toISOString().slice(0, 10)}.csv`;
                        document.body.appendChild(link);
                        link.click();
                        link.remove();
                        URL.revokeObjectURL(url);
                        showToast('Отчёт по заказам экспортирован.');
                    };
                }
                ordersList.replaceChildren();
                for (const order of orders) {
                    const card = document.createElement('article');
                    card.className = 'order-card';
                    const header = document.createElement('div');
                    header.className = 'order-header';
                    const title = document.createElement('strong');
                    title.textContent = `Заказ #${String(order.id || '').split('-')[0] || '—'}`;
                    const status = document.createElement('span');
                    status.className = 'order-status';
                    const orderStatus = getOrderStatus(order.status);
                    status.textContent = orderStatus.label;
                    header.append(title, status);
                    card.append(header, createOrderProgress(orderStatus.stage, orderStatus.cancelled));

                    const orderLines = Array.isArray(order.items) ? order.items : [];
                    const totalQuantity = orderLines.reduce((sum, item) => {
                        const quantity = Number(item?.quantity);
                        return Number.isSafeInteger(quantity) && quantity > 0 ? sum + quantity : sum;
                    }, 0);
                    const summary = document.createElement('p');
                    summary.className = 'order-card__summary';
                    summary.textContent = `Позиций: ${orderLines.length}; всего единиц: ${totalQuantity}.`;
                    const total = document.createElement('p');
                    total.className = 'order-card__total';
                    const totalAmount = Number(order.total);
                    total.textContent = `Итого в прошлом заказе: ${
                        order.total != null && order.total !== '' && Number.isFinite(totalAmount)
                            ? `${new Intl.NumberFormat('ru-RU').format(totalAmount)} ₽`
                            : 'не указано'
                    }`;

                    card.append(summary, total);
                    if (orderLines.some(item => item && (item.product_id ?? item.id) != null)) {
                        const actions = document.createElement('div');
                        actions.className = 'order-card__actions';
                        const repeatButton = document.createElement('button');
                        repeatButton.className = 'order-card__repeat';
                        repeatButton.type = 'button';
                        repeatButton.textContent = 'Повторить позиции в корзину';
                        repeatButton.addEventListener('click', () => repeatOrder(order, repeatButton));
                        const cartLink = document.createElement('a');
                        cartLink.href = 'cart.html';
                        cartLink.textContent = 'Перейти в корзину';
                        actions.append(repeatButton, cartLink);
                        card.appendChild(actions);
                    }
                    ordersList.appendChild(card);
                }
            }
        } catch (error) {
            console.error('Orders load failed:', error);
            ordersList.innerHTML = '<div class="empty-state">Не удалось загрузить заказы. Попробуйте обновить раздел позже.</div>';
        }
    }

    const customBlendList = document.getElementById('custom-blend-requests');
    if (customBlendList) {
        const statusLabels = {
            pending_quote: 'На расчёте',
            quoted: 'Предложение готово',
            advance_pending: 'Ожидается аванс',
            converted: 'Аванс оплачен',
            rejected: 'Отклонена',
            expired: 'Предложение истекло'
        };
        const money = value => new Intl.NumberFormat('ru-RU', {
            style: 'currency',
            currency: 'RUB',
            maximumFractionDigits: 2
        }).format(Number(value));
        try {
            const response = await fetch('/api/custom-blends/requests', {
                headers: { Authorization: `Bearer ${session.access_token}` },
                signal: AbortSignal.timeout(10000)
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload.error || 'Не удалось загрузить заявки.');
            const requests = Array.isArray(payload.requests) ? payload.requests : [];
            customBlendList.replaceChildren();
            if (!requests.length) {
                const empty = document.createElement('p');
                empty.className = 'empty-state';
                empty.textContent = 'Индивидуальных заявок пока нет.';
                customBlendList.append(empty);
            } else {
                const productsResponse = await fetch('/api/custom-blends/products', {
                    headers: { Authorization: `Bearer ${session.access_token}` },
                    signal: AbortSignal.timeout(10000)
                });
                const productPayload = await productsResponse.json().catch(() => ({}));
                if (!productsResponse.ok) throw new Error(productPayload.error || 'Не удалось загрузить состав заявок.');
                const productNames = new Map((productPayload.products || []).map(product => [String(product.id), product.name]));
                for (const request of requests) {
                    const card = document.createElement('article');
                    card.className = 'custom-blend-request';
                    const header = document.createElement('div');
                    header.className = 'custom-blend-request__header';
                    const title = document.createElement('strong');
                    title.textContent = `Смесь #${String(request.id).split('-')[0]}`;
                    const statusLabel = document.createElement('span');
                    statusLabel.className = 'custom-blend-request__status';
                    const quoteExpiry = Date.parse(request.quote_expires_at || '');
                    const quoteExpired = request.status === 'quoted' &&
                        (!Number.isFinite(quoteExpiry) || quoteExpiry <= Date.now());
                    statusLabel.textContent = quoteExpired
                        ? 'Предложение истекло'
                        : statusLabels[request.status] || 'Статус обновляется';
                    header.append(title, statusLabel);
                    const details = document.createElement('p');
                    details.className = 'custom-blend-request__details';
                    const ingredients = Array.isArray(request.ingredients)
                        ? request.ingredients.map(item => `${productNames.get(String(item.product_id)) || 'Масло из состава'} — ${item.percentage}%`).join(', ')
                        : 'Состав недоступен';
                    details.textContent = `${ingredients}. Объём: ${request.total_volume_ml || '—'} мл.`;
                    card.append(header, details);
                    if (Number(request.quoted_total) > 0) {
                        const quote = document.createElement('p');
                        quote.className = 'custom-blend-request__details';
                        quote.style.marginTop = '8px';
                        quote.textContent = `Стоимость: ${money(request.quoted_total)}. Аванс 30%: ${money(request.advance_amount || Number(request.quoted_total) * 0.3)}.`;
                        card.append(quote);
                    }
                    if (request.status === 'quoted' && !quoteExpired) {
                        const actions = document.createElement('div');
                        actions.className = 'custom-blend-request__actions';
                        for (const method of ['card', 'sbp']) {
                            const button = document.createElement('button');
                            button.type = 'button';
                            button.textContent = method === 'card' ? 'Принять и оплатить картой' : 'Принять и оплатить СБП';
                            button.addEventListener('click', async () => {
                                button.disabled = true;
                                button.textContent = 'Готовим оплату…';
                                try {
                                    const paymentResponse = await fetch(`/api/custom-blends/requests/${encodeURIComponent(request.id)}/accept`, {
                                        method: 'POST',
                                        headers: {
                                            Authorization: `Bearer ${session.access_token}`,
                                            'Content-Type': 'application/json'
                                        },
                                        body: JSON.stringify({ payment_method: method }),
                                        signal: AbortSignal.timeout(15000)
                                    });
                                    const payment = await paymentResponse.json().catch(() => ({}));
                                    if (!paymentResponse.ok) throw new Error(payment.error || 'Не удалось подготовить аванс.');
                                    if (payment.paid) {
                                        window.location.reload();
                                        return;
                                    }
                                    const paymentUrl = new URL(payment.confirmation_url);
                                    if (paymentUrl.protocol !== 'https:' ||
                                        !(paymentUrl.hostname === 'yookassa.ru' || paymentUrl.hostname.endsWith('.yookassa.ru'))) {
                                        throw new Error('Платёжная ссылка не прошла проверку безопасности.');
                                    }
                                    window.location.assign(paymentUrl.href);
                                } catch (error) {
                                    console.error('Custom blend advance payment failed:', error);
                                    button.disabled = false;
                                    button.textContent = method === 'card' ? 'Принять и оплатить картой' : 'Принять и оплатить СБП';
                                    showToast(error.message || 'Не удалось подготовить платёж. Попробуйте позже.', 'error');
                                }
                            });
                            actions.append(button);
                        }
                        card.append(actions);
                    } else if (request.status === 'advance_pending' && request.confirmation_url) {
                        try {
                            const paymentUrl = new URL(request.confirmation_url);
                            if (paymentUrl.protocol === 'https:' &&
                                (paymentUrl.hostname === 'yookassa.ru' || paymentUrl.hostname.endsWith('.yookassa.ru') ||
                                    paymentUrl.hostname === 'yoomoney.ru' || paymentUrl.hostname.endsWith('.yoomoney.ru'))) {
                                const paymentLink = document.createElement('a');
                                paymentLink.className = 'btn btn--primary';
                                paymentLink.href = paymentUrl.href;
                                paymentLink.textContent = 'Продолжить оплату аванса';
                                paymentLink.rel = 'noopener noreferrer';
                                paymentLink.target = '_blank';
                                paymentLink.style.marginTop = '12px';
                                card.append(paymentLink);
                            }
                        } catch (error) {
                            console.error('Custom blend payment link is invalid:', error);
                        }
                    } else if (request.status === 'converted' && request.converted_order_id) {
                        const paid = document.createElement('p');
                        paid.className = 'custom-blend-request__details';
                        paid.style.marginTop = '8px';
                        paid.textContent = 'Аванс получен. Остаток будет оплачен при завершении заказа.';
                        card.append(paid);
                    }
                    customBlendList.append(card);
                }
            }
        } catch (error) {
            console.error('Custom blend requests load failed:', error);
            customBlendList.textContent = 'Не удалось загрузить индивидуальные заявки. Обновите раздел позже.';
        }
    }

    const favoritesList = document.getElementById('favorites-list');
    const copyFavoritesButton = document.getElementById('copy-favorites-list');
    let loadedFavoriteProducts = [];
    copyFavoritesButton?.addEventListener('click', async () => {
        const lines = loadedFavoriteProducts
            .filter(product => typeof product.name === 'string' && product.name.trim())
            .map(product => {
                const price = product.price == null || product.price === '' ? Number.NaN : Number(product.price);
                const formattedPrice = Number.isFinite(price) && price >= 0
                    ? `${new Intl.NumberFormat('ru-RU').format(price)} ₽`
                    : 'цена уточняется';
                return `• ${product.name.trim()} — ${formattedPrice}`;
            });
        if (!lines.length) {
            showToast('В избранном пока нет товаров для списка.', 'error');
            return;
        }
        const text = `Список покупок Dr. DarSun\n${lines.join('\n')}`;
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
            showToast('Список покупок скопирован.');
        } catch (error) {
            console.error('Favorites list could not be copied:', error);
            showToast('Не удалось скопировать список. Проверьте разрешение на буфер обмена.', 'error');
        }
    });
    async function loadFavorites() {
        if (!favoritesList) return;
        try {
            const products = await getFavoriteProducts(session.user.id);
            loadedFavoriteProducts = products;
            if (copyFavoritesButton) copyFavoritesButton.disabled = products.length === 0;
            favoritesList.replaceChildren();
            if (!products.length) {
                const empty = document.createElement('p');
                empty.className = 'empty-state favorites-empty';
                empty.textContent = 'Пока ничего не сохранено. Нажмите на сердечко у понравившегося товара.';
                favoritesList.appendChild(empty);
                return;
            }

            products.forEach(product => {
                const card = document.createElement('article');
                card.className = 'favorite-card';
                const link = document.createElement('a');
                link.className = 'favorite-card__image';
                link.href = `product.html?id=${encodeURIComponent(product.id)}`;
                const image = document.createElement('img');
                image.src = product.image_url || 'assets/images/logo.png';
                image.alt = product.name || 'Товар Dr. DarSun';
                image.loading = 'lazy';
                link.appendChild(image);

                const details = document.createElement('div');
                details.className = 'favorite-card__details';
                const category = document.createElement('span');
                category.className = 'favorite-card__category';
                category.textContent = product.category || 'Dr. DarSun';
                const title = document.createElement('a');
                title.className = 'favorite-card__title';
                title.href = link.href;
                title.textContent = product.name || 'Товар';
                const price = document.createElement('strong');
                price.className = 'favorite-card__price';
                price.textContent = `${new Intl.NumberFormat('ru-RU').format(Number(product.price) || 0)} ₽`;
                const actions = document.createElement('div');
                actions.className = 'favorite-card__actions';
                const addButton = document.createElement('button');
                addButton.className = 'btn btn--primary';
                addButton.type = 'button';
                addButton.textContent = 'В корзину';
                addButton.addEventListener('click', () => addToCart({
                    id: product.id,
                    name: product.name,
                    price: Number(product.price),
                    image: product.image_url
                }));
                const removeButton = document.createElement('button');
                removeButton.className = 'btn favorite-card__remove';
                removeButton.type = 'button';
                removeButton.textContent = 'Убрать';
                removeButton.addEventListener('click', async () => {
                    removeButton.disabled = true;
                    try {
                        await toggleFavorite(session.user.id, product.id);
                        await loadFavorites();
                    } catch (error) {
                        removeButton.disabled = false;
                        showToast('Не удалось изменить избранное: ' + error.message, 'error');
                    }
                });
                actions.append(addButton, removeButton);
                details.append(category, title, price, actions);
                card.append(link, details);
                favoritesList.appendChild(card);
            });
        } catch (error) {
            console.error('Favorites load failed:', error);
            loadedFavoriteProducts = [];
            if (copyFavoritesButton) copyFavoritesButton.disabled = true;
            favoritesList.replaceChildren();
            const message = document.createElement('p');
            message.className = 'empty-state';
            message.textContent = 'Не удалось загрузить избранное. Проверьте подключение и повторите попытку.';
            favoritesList.appendChild(message);
        }
    }

    await loadFavorites();

    // 6. ВКЛАДКИ
    document.querySelectorAll('.profile-nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.profile-nav-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.profile-tab').forEach(t => t.classList.remove('active'));
            btn.classList.add('active');
            const tabId = btn.getAttribute('data-tab');
            document.getElementById('tab-' + tabId)?.classList.add('active');
        });
    });
    const requestedTab = window.location.hash === '#settings'
        ? 'settings'
        : window.location.hash === '#security'
            ? 'security'
            : null;
    if (requestedTab) {
        document.querySelector(`.profile-nav-btn[data-tab="${requestedTab}"]`)?.click();
    }

    // --- УСТРОЙСТВА ---
    const devicesList = document.getElementById('devices-list');
    const refreshDevicesBtn = document.getElementById('refresh-devices-btn');

    async function loadDevices() {
        if (!devicesList) return;
        let deviceKey = localStorage.getItem('device_key');
        if (!deviceKey) {
            devicesList.textContent = 'Не удалось определить текущее устройство.';
            return;
        }

        let devices;
        let error;
        try {
            ({ data: devices, error } = await supabase
                .from('devices')
                .select('device_key,device_name,last_active')
                .eq('user_id', session.user.id)
                .order('last_active', { ascending: false })
                .abortSignal(AbortSignal.timeout(8000)));
        } catch (requestError) {
            console.error('Device list load failed:', requestError);
            devicesList.textContent = 'Не удалось загрузить список устройств. Попробуйте позже.';
            return;
        }

        devicesList.replaceChildren();
        if (error || !devices || devices.length === 0) {
            const emptyState = document.createElement('p');
            emptyState.className = 'empty-state';
            emptyState.textContent = error ? 'Не удалось загрузить список устройств.' : 'Нет активных устройств.';
            if (error) console.error('Device list load failed:', error);
            devicesList.appendChild(emptyState);
        } else {
            devices.forEach(device => {
                const item = document.createElement('button');
                item.type = 'button';
                item.className = 'device-item';

                const details = document.createElement('span');
                details.className = 'device-item__details';
                const name = document.createElement('strong');
                name.textContent = device.device_name || 'Неизвестное устройство';
                const lastActive = document.createElement('span');
                lastActive.className = 'device-item__date';
                lastActive.textContent = new Date(device.last_active).toLocaleString('ru-RU');
                details.append(name, lastActive);
                item.appendChild(details);

                if (device.device_key === deviceKey) {
                    const current = document.createElement('span');
                    current.className = 'device-item__current';
                    current.textContent = 'Это устройство';
                    item.appendChild(current);
                }

                item.addEventListener('click', () => {
                    document.getElementById('modal-device-name').textContent = device.device_name || 'Неизвестное устройство';
                    document.getElementById('modal-device-date').textContent = new Date(device.last_active).toLocaleString('ru-RU');
                    document.getElementById('device-modal').style.display = 'flex';
                    document.getElementById('modal-end-btn').textContent = device.device_key === deviceKey
                        ? 'Выйти с этого устройства'
                        : 'Завершить сессию';
                    document.getElementById('modal-end-btn').onclick = async () => {
                        const { data: removedDevices, error: removeError } = await supabase
                            .from('devices')
                            .delete()
                            .eq('user_id', session.user.id)
                            .eq('device_key', device.device_key)
                            .select('device_key');
                        if (removeError) {
                            showToast('Не удалось завершить сессию: ' + removeError.message, 'error');
                            return;
                        }
                        if (!removedDevices?.length) {
                            showToast('Эта сессия уже завершена.', 'error');
                            document.getElementById('device-modal').style.display = 'none';
                            return loadDevices();
                        }
                        document.getElementById('device-modal').style.display = 'none';
                        if (device.device_key === deviceKey) {
                            await supabase.auth.signOut({ scope: 'local' });
                            window.location.href = 'index.html';
                        } else {
                            showToast('Сессия завершена. Устройство выйдет из аккаунта в течение нескольких секунд.');
                            await loadDevices();
                        }
                    };
                });
                devicesList.appendChild(item);
            });
        }
        document.getElementById('modal-close-btn').onclick = () => {
            document.getElementById('device-modal').style.display = 'none';
        };

        // Добавляем кнопки ВНУТРИ функции, после рендера (они не пропадут)
        const controls = document.createElement('div');
        controls.className = 'session-controls';

        const logoutOtherBtn = document.createElement('button');
        logoutOtherBtn.className = 'btn';
        logoutOtherBtn.type = 'button';
        logoutOtherBtn.classList.add('session-control-btn');
        logoutOtherBtn.textContent = 'Завершить все сессии, кроме этой';
logoutOtherBtn.onclick = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    // 1. Удаляем все устройства, кроме текущего, из БД
    const currentKey = localStorage.getItem('device_key');
    const { error: deleteError } = await supabase
        .from('devices')
        .delete()
        .eq('user_id', session.user.id)
        .neq('device_key', currentKey);
    if (deleteError) {
        showToast('Не удалось завершить другие сессии: ' + deleteError.message, 'error');
        return;
    }

    // 2. Просим Layero отозвать все другие сессии
    let response;
    try {
        response = await fetch('https://drdarsun-site-main.layero.app/api/logout-others', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${session.access_token}` }
        });
    } catch (e) {
        console.warn('Layero logout-others error:', e);
    }

    showToast(
        response?.ok
            ? 'Все другие сессии завершены.'
            : 'Устройства отключаются. Не удалось подтвердить отзыв токенов — проверьте соединение.',
        response?.ok ? 'success' : 'error'
    );
    await loadDevices();
};

        const logoutAllBtn = document.createElement('button');
        logoutAllBtn.className = 'btn';
        logoutAllBtn.type = 'button';
        logoutAllBtn.classList.add('session-control-btn', 'session-control-btn--danger');
        logoutAllBtn.textContent = 'Завершить все сессии (включая эту)';
logoutAllBtn.onclick = async () => {
    if (!confirm('Вы уверены? Все устройства будут выкинуты.')) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    // 1. Удаляем все устройства
    const { error: deleteError } = await supabase.from('devices').delete().eq('user_id', session.user.id);
    if (deleteError) {
        showToast('Не удалось завершить сессии: ' + deleteError.message, 'error');
        return;
    }

    // 2. Просим Layero отозвать ВСЕ сессии
    let response;
    try {
        response = await fetch('https://drdarsun-site-main.layero.app/api/logout-all', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${session.access_token}` }
        });
    } catch (e) {
        console.warn('Layero logout-all error:', e);
    }

    if (!response?.ok) {
        showToast('Сессии отключены на устройствах. Не удалось подтвердить отзыв токенов.', 'error');
    }
    await supabase.auth.signOut({ scope: 'local' });
    window.location.href = 'index.html';
};

        controls.appendChild(logoutOtherBtn);
        controls.appendChild(logoutAllBtn);
        devicesList.appendChild(controls);
    }

    refreshDevicesBtn?.addEventListener('click', loadDevices);

    document.querySelectorAll('.profile-nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.getAttribute('data-tab') === 'security') {
                loadDevices();
            }
        });
    });

    await loadDevices();

const toggle2fa = document.getElementById('2fa-toggle');
const status2fa = document.getElementById('2fa-status');
const recoveryCodesStatus = document.getElementById('recovery-codes-status');
const recoveryCodesCreate = document.getElementById('recovery-codes-create');
const recoveryCodesRetry = document.getElementById('recovery-codes-save-retry');
const recoveryCodesRequest = document.getElementById('recovery-codes-request');
const recoveryCodesForm = document.getElementById('recovery-codes-email-form');
const recoveryCodesInput = document.getElementById('recovery-codes-email-code');
const recoveryCodesVisibility = document.getElementById('recovery-codes-visibility');
const recoveryCodesList = document.getElementById('recovery-codes-list');
const RECOVERY_CODES_API = 'https://drdarsun-site-main.layero.app/api/recovery-codes';
let pendingRecoveryCodes = null;
let displayedRecoveryCodes = null;
let recoveryCodesVisible = false;

async function recoveryCodesApi(path, method = 'GET', body) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Войдите в аккаунт и повторите попытку.');
    const response = await fetch(`${RECOVERY_CODES_API}${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json'
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error || 'Не удалось выполнить операцию с резервными кодами.');
    return result;
}

function renderRecoveryCodes(codes, reveal = false) {
    if (!recoveryCodesList) return;
    recoveryCodesList.replaceChildren();
    for (const item of codes || []) {
        const code = typeof item.code === 'string' ? item.code : '';
        const masked = typeof item.masked === 'string'
            ? item.masked
            : code
                ? `${code.slice(0, 2)}${'•'.repeat(Math.max(4, code.length - 2))}`
                : '';
        const line = document.createElement('li');
        line.textContent = `${reveal && code ? code : masked}${item.used ? ' · использован' : ''}`;
        recoveryCodesList.appendChild(line);
    }
}

async function refreshRecoveryCodes(twoFactorEnabled = toggle2fa?.checked) {
    if (!recoveryCodesStatus) return;
    try {
        const result = await recoveryCodesApi('/status');
        recoveryCodesStatus.textContent = result.hasCodes
            ? `Созданы ${new Date(result.createdAt).toLocaleDateString('ru-RU')}. Осталось активных кодов: ${result.remaining}.`
            : twoFactorEnabled
                ? 'Резервные коды ещё не созданы.'
                : 'Сначала включите 2FA.';
        recoveryCodesCreate.hidden = !twoFactorEnabled || Boolean(result.hasCodes);
        recoveryCodesRequest.hidden = !result.hasCodes;
        if (!result.hasCodes) {
            displayedRecoveryCodes = null;
            recoveryCodesList.replaceChildren();
            recoveryCodesVisibility.hidden = true;
        } else if (!displayedRecoveryCodes) {
            renderRecoveryCodes(result.codes);
        }
    } catch (error) {
        recoveryCodesStatus.textContent = error.message || 'Не удалось проверить резервные коды.';
        recoveryCodesCreate.hidden = true;
        recoveryCodesRequest.hidden = true;
    }
}

async function createAndSaveRecoveryCodes() {
    recoveryCodesCreate.disabled = true;
    recoveryCodesRetry.disabled = true;
    try {
        if (!pendingRecoveryCodes) {
            let { data, error } = await supabase.auth.mfa.recoveryCodes.generate({
                friendlyName: 'Dr. DarSun backup codes'
            });
            if (error?.code === 'mfa_verified_factor_exists') {
                if (!confirm('Найден существующий набор резервных кодов без зашифрованного архива. Создание нового набора сделает старые коды недействительными. Продолжить?')) {
                    throw new Error('Создание нового набора отменено.');
                }
                ({ data, error } = await supabase.auth.mfa.recoveryCodes.regenerate());
            }
            if (error) throw error;
            if (!Array.isArray(data?.codes) || !data.codes.length) throw new Error('Сервис 2FA не вернул резервные коды.');
            pendingRecoveryCodes = data.codes;
        }
        await recoveryCodesApi('/register', 'POST', { codes: pendingRecoveryCodes });
        pendingRecoveryCodes = null;
        recoveryCodesRetry.hidden = true;
        displayedRecoveryCodes = null;
        recoveryCodesVisible = false;
        recoveryCodesStatus.textContent = 'Резервные коды созданы и сохранены в зашифрованном виде.';
        showToast('Резервные коды созданы.');
        await refreshRecoveryCodes(true);
    } catch (error) {
        const saved = await recoveryCodesApi('/status').catch(() => null);
        if (saved?.hasCodes) {
            pendingRecoveryCodes = null;
            recoveryCodesRetry.hidden = true;
            displayedRecoveryCodes = null;
            await refreshRecoveryCodes(true);
            return;
        }
        recoveryCodesStatus.textContent = 'Не удалось сохранить коды. Оставьте страницу открытой и нажмите «Повторить сохранение».';
        recoveryCodesRetry.hidden = !pendingRecoveryCodes;
        showToast(error.message || 'Не удалось создать резервные коды.', 'error');
    } finally {
        recoveryCodesCreate.disabled = false;
        recoveryCodesRetry.disabled = false;
    }
}

recoveryCodesCreate?.addEventListener('click', createAndSaveRecoveryCodes);
recoveryCodesRetry?.addEventListener('click', createAndSaveRecoveryCodes);
recoveryCodesRequest?.addEventListener('click', async () => {
    recoveryCodesRequest.disabled = true;
    try {
        await recoveryCodesApi('/request', 'POST', {});
        recoveryCodesForm.hidden = false;
        recoveryCodesInput.focus();
        recoveryCodesStatus.textContent = 'Код отправлен на почту, указанную в аккаунте. Он действует 10 минут.';
    } catch (error) {
        recoveryCodesStatus.textContent = error.message;
    } finally {
        recoveryCodesRequest.disabled = false;
    }
});
recoveryCodesForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = recoveryCodesForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
        const result = await recoveryCodesApi('/reveal', 'POST', { code: recoveryCodesInput.value.trim() });
        displayedRecoveryCodes = result.codes;
        recoveryCodesVisible = false;
        renderRecoveryCodes(displayedRecoveryCodes);
        recoveryCodesVisibility.hidden = false;
        recoveryCodesVisibility.textContent = 'Показать коды';
        recoveryCodesStatus.textContent = 'Подтверждена почта. Полные коды скрыты; при необходимости нажмите «Показать коды».';
        recoveryCodesInput.value = '';
        recoveryCodesForm.hidden = true;
    } catch (error) {
        recoveryCodesStatus.textContent = error.message;
    } finally {
        submit.disabled = false;
    }
});
recoveryCodesVisibility?.addEventListener('click', () => {
    if (!displayedRecoveryCodes) return;
    recoveryCodesVisible = !recoveryCodesVisible;
    renderRecoveryCodes(displayedRecoveryCodes, recoveryCodesVisible);
    recoveryCodesVisibility.textContent = recoveryCodesVisible ? 'Скрыть коды' : 'Показать коды';
});

if (toggle2fa) {
    let mfaBusy = false;
    let mfaSetupOpen = false;

    async function readTotpFactors() {
        const { data, error } = await supabase.auth.mfa.listFactors();
        if (error) throw error;
        return data?.totp || [];
    }

    async function syncTwoFactorStatus() {
        const factors = await readTotpFactors();
        const verifiedFactors = factors.filter(factor => factor.status === 'verified');
        const pendingFactors = factors.filter(factor => factor.status !== 'verified');
        toggle2fa.checked = verifiedFactors.length > 0;
        status2fa.textContent = verifiedFactors.length
            ? 'Включена'
            : pendingFactors.length
                ? 'Есть незавершённая настройка — при включении она будет очищена.'
                : 'Отключена';
        await refreshRecoveryCodes(verifiedFactors.length > 0);
        return { factors, verifiedFactors, pendingFactors };
    }

    try {
        await syncTwoFactorStatus();
    } catch (error) {
        status2fa.textContent = 'Не удалось проверить статус двухфакторной защиты.';
        showToast('Ошибка проверки 2FA: ' + error.message, 'error');
    }

    toggle2fa.addEventListener('change', async () => {
        if (mfaBusy || mfaSetupOpen) return;
        mfaBusy = true;
        toggle2fa.disabled = true;
        const enable = toggle2fa.checked;

        try {
            let { verifiedFactors, pendingFactors } = await syncTwoFactorStatus();
            if (enable && verifiedFactors.length) {
                showToast('Двухфакторная защита уже включена.');
                return;
            }

            if (!enable && !confirm('Отключить двухфакторную защиту? Резервные коды станут недействительными и их зашифрованный архив будет удалён.')) {
                toggle2fa.checked = true;
                return;
            }

            if (!enable) {
                if (verifiedFactors.length) {
                    const { data: assurance, error: assuranceError } =
                        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
                    if (assuranceError) throw assuranceError;
                    if (assurance?.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
                        const factor = verifiedFactors[0];
                        const code = window.prompt('Введите текущий шестизначный код из приложения, чтобы отключить 2FA:');
                        if (code === null) {
                            toggle2fa.checked = true;
                            return;
                        }
                        if (!/^\d{6}$/.test(code.trim())) {
                            throw new Error('Для отключения 2FA нужен корректный шестизначный код.');
                        }
                        const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
                            factorId: factor.id,
                            code: code.trim()
                        });
                        if (verifyError) throw verifyError;
                    }
                }

                const { data: recoveryStatus, error: recoveryStatusError } = await supabase.auth.mfa.recoveryCodes.getStatus();
                if (recoveryStatusError && !['mfa_factor_not_found', 'mfa_recovery_codes_enroll_not_enabled'].includes(recoveryStatusError.code)) {
                    throw recoveryStatusError;
                }
                if (recoveryStatus?.total) {
                    const { error } = await supabase.auth.mfa.recoveryCodes.unenroll();
                    if (error) throw error;
                }
                for (const factor of [...verifiedFactors, ...pendingFactors]) {
                    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
                    if (error) throw error;
                }
                await recoveryCodesApi('/', 'DELETE');
                await syncTwoFactorStatus();
                showToast('Двухфакторная защита отключена.');
                return;
            }

            for (const factor of pendingFactors) {
                const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
                if (error) throw error;
            }

            const { data, error } = await supabase.auth.mfa.enroll({
                factorType: 'totp',
                friendlyName: 'Dr. DarSun 2FA'
            });
            if (error) {
                const currentFactors = await syncTwoFactorStatus();
                if (currentFactors.verifiedFactors.length) {
                    showToast('Двухфакторная защита уже включена.');
                    return;
                }
                throw error;
            }

            const dialog = document.createElement('div');
            dialog.className = 'security-modal';
            const panel = document.createElement('section');
            panel.className = 'security-modal__panel';
            const title = document.createElement('h3');
            title.textContent = 'Настройка 2FA';
            const help = document.createElement('p');
            help.textContent = 'Отсканируйте QR-код приложением-аутентификатором, затем введите шестизначный код.';
            const qrCode = document.createElement('img');
            qrCode.className = 'security-modal__qr';
            qrCode.src = data.totp.qr_code;
            qrCode.alt = 'QR-код настройки двухфакторной защиты';
            const code = document.createElement('input');
            code.className = 'security-modal__code';
            code.type = 'text';
            code.inputMode = 'numeric';
            code.autocomplete = 'one-time-code';
            code.pattern = '[0-9]{6}';
            code.maxLength = 6;
            code.placeholder = '000000';
            code.setAttribute('aria-label', 'Шестизначный код из приложения');
            const verify = document.createElement('button');
            verify.type = 'button';
            verify.className = 'btn btn--primary';
            verify.textContent = 'Подтвердить и включить';
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'btn session-control-btn';
            cancel.textContent = 'Отмена';
            panel.append(title, help, qrCode, code, verify, cancel);
            dialog.appendChild(panel);
            document.body.appendChild(dialog);
            mfaSetupOpen = true;
            code.focus();

            let dialogBusy = false;
            const cancelSetup = async () => {
                if (dialogBusy) return;
                dialogBusy = true;
                cancel.disabled = true;
                verify.disabled = true;
                let cancelError;
                try {
                    ({ error: cancelError } = await supabase.auth.mfa.unenroll({ factorId: data.id }));
                } catch (error) {
                    cancelError = error;
                }
                dialog.remove();
                mfaSetupOpen = false;
                toggle2fa.disabled = false;
                if (cancelError) {
                    try {
                        await syncTwoFactorStatus();
                    } catch (statusError) {
                        console.error('2FA status refresh failed:', statusError);
                    }
                    showToast('Не удалось удалить незавершённую настройку: ' + cancelError.message, 'error');
                    return;
                }
                toggle2fa.checked = false;
                await syncTwoFactorStatus();
            };

            cancel.addEventListener('click', cancelSetup);
            verify.addEventListener('click', async () => {
                if (dialogBusy) return;
                const token = code.value.trim();
                if (!/^\d{6}$/.test(token)) {
                    showToast('Введите шестизначный код из приложения.', 'error');
                    code.focus();
                    return;
                }

                dialogBusy = true;
                verify.disabled = true;
                cancel.disabled = true;
                let verifyError;
                try {
                    ({ error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
                        factorId: data.id,
                        code: token
                    }));
                } catch (error) {
                    verifyError = error;
                }
                if (verifyError) {
                    dialogBusy = false;
                    verify.disabled = false;
                    cancel.disabled = false;
                    showToast('Код не подошёл. Проверьте время на телефоне и попробуйте ещё раз.', 'error');
                    code.focus();
                    return;
                }
                try {
                    await createAndSaveRecoveryCodes();
                } catch (recoveryError) {
                    console.error('Recovery code setup failed:', recoveryError);
                }
                dialog.remove();
                mfaSetupOpen = false;
                toggle2fa.disabled = false;
                await syncTwoFactorStatus();
                showToast('Двухфакторная защита включена.');
            });
        } catch (error) {
            try {
                await syncTwoFactorStatus();
            } catch (statusError) {
                console.error('2FA status refresh failed:', statusError);
                toggle2fa.checked = !enable;
                status2fa.textContent = 'Не удалось проверить статус двухфакторной защиты.';
            }
            showToast('Ошибка 2FA: ' + error.message, 'error');
        } finally {
            mfaBusy = false;
            toggle2fa.disabled = mfaSetupOpen;
        }
    });
}

const passkeyButton = document.getElementById('enable-passkey-btn');
const passkeysList = document.getElementById('passkeys-list');
const passkeysStatus = document.getElementById('passkeys-status');

async function loadPasskeys() {
    if (!passkeysList || !passkeysStatus) return;
    let data;
    let error;
    try {
        ({ data, error } = await supabase.auth.passkey.list());
    } catch (error) {
        passkeysStatus.textContent = 'Не удалось загрузить список Passkey.';
        console.error('Passkey list failed:', error);
        return;
    }
    if (error) {
        passkeysStatus.textContent = 'Не удалось загрузить список Passkey.';
        console.error('Passkey list failed:', error);
        return;
    }

    passkeysList.replaceChildren();
    if (!data?.length) {
        passkeysStatus.textContent = 'Пока нет сохранённых ключей на этом аккаунте.';
        return;
    }

    passkeysStatus.textContent = `Сохранено ключей: ${data.length}.`;
    data.forEach((passkey, index) => {
        const row = document.createElement('div');
        row.className = 'passkey-item';
        const details = document.createElement('div');
        details.className = 'passkey-item__details';
        const name = document.createElement('strong');
        name.textContent = passkey.friendly_name || `Passkey ${index + 1}`;
        const created = document.createElement('span');
        created.textContent = `Добавлен: ${new Date(passkey.created_at).toLocaleDateString('ru-RU')}`;
        details.append(name, created);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn passkey-item__remove';
        remove.textContent = 'Удалить';
        remove.addEventListener('click', async () => {
            if (!confirm(`Удалить ключ «${passkey.friendly_name || `Passkey ${index + 1}`}»?`)) return;
            remove.disabled = true;
            const { error: deleteError } = await supabase.auth.passkey.delete({ passkeyId: passkey.id });
            if (deleteError) {
                remove.disabled = false;
                showToast('Не удалось удалить Passkey: ' + deleteError.message, 'error');
                return;
            }
            showToast('Passkey удалён.');
            await loadPasskeys();
        });
        row.append(details, remove);
        passkeysList.appendChild(row);
    });
}

if (passkeyButton && passkeysList) {
    if (!window.isSecureContext || !window.PublicKeyCredential || !supabase.auth.passkey) {
        passkeyButton.disabled = true;
        passkeysStatus.textContent = 'Passkey недоступен: откройте сайт по HTTPS в браузере с поддержкой WebAuthn.';
    } else {
        passkeyButton.addEventListener('click', async () => {
            passkeyButton.disabled = true;
            passkeyButton.textContent = 'Подтвердите действие на устройстве…';
            try {
                const { data, error } = await supabase.auth.registerPasskey();
                if (error) throw error;
                if (!data) throw new Error('Сервер не подтвердил регистрацию ключа.');
                showToast('Passkey добавлен. Теперь можно входить по Face ID, отпечатку или PIN-коду.');
                await loadPasskeys();
            } catch (error) {
                if (error.name !== 'NotAllowedError' && error.code !== 'ERROR_CEREMONY_ABORTED') {
                    showToast('Не удалось добавить Passkey: ' + error.message, 'error');
                }
            } finally {
                passkeyButton.disabled = false;
                passkeyButton.textContent = 'Добавить Passkey';
            }
        });
        await loadPasskeys();
    }
}


    // 10. НАСТРОЙКИ
    document.getElementById('settings-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const submitButton = form.querySelector('button[type="submit"]');
        const newName = document.getElementById('settings-name').value.trim();
        if (!newName) return showToast('Введите имя для профиля.', 'error');

        submitButton.disabled = true;
        try {
            const { error } = await supabase.auth.updateUser({ data: { full_name: newName } });
            if (error) throw error;
            showToast('Имя обновлено!');
            document.getElementById('user-name').textContent = newName;
        } catch (error) {
            showToast('Не удалось обновить имя: ' + (error.message || 'попробуйте позже.'), 'error');
        } finally {
            submitButton.disabled = false;
        }
    });

    document.getElementById('email-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const newEmail = document.getElementById('settings-email').value.trim().toLowerCase();
        if (!newEmail || newEmail === session.user.email?.toLowerCase()) {
            return showToast('Укажите новый адрес почты.', 'error');
        }
        const submitButton = e.currentTarget.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        try {
            const emailRedirectTo = new URL('/auth/confirm.html', window.location.origin).href;
            const { error } = await supabase.auth.updateUser(
                { email: newEmail },
                { emailRedirectTo }
            );
            if (error) throw error;
            showToast('Письмо для подтверждения отправлено. Откройте ссылку из письма, чтобы завершить смену почты.');
        } catch (error) {
            showToast('Не удалось изменить почту: ' + (error.message || 'попробуйте позже.'), 'error');
        } finally {
            submitButton.disabled = false;
        }
    });

const newPasswordInput = document.getElementById('new-password');
let passwordLeakCheckValue = '';
let passwordLeakCheckResult = null;
let passwordLeakCheckTimer;

function updatePasswordHint(id, valid, label) {
   const hint = document.getElementById(id);
   if (!hint) return;
   hint.textContent = `${valid ? '✅' : '❌'} ${label}`;
   hint.dataset.valid = String(valid);
}

function updatePasswordCriteria(password) {
    const criteria = getPasswordCriteria(password);
    updatePasswordHint('hint-length', criteria.length, `Минимум ${PASSWORD_MIN_LENGTH} символов`);
    updatePasswordHint('hint-upper', criteria.uppercase, 'Заглавная буква');
    updatePasswordHint('hint-lower', criteria.lowercase, 'Строчная буква');
    updatePasswordHint('hint-digit', criteria.digit, 'Цифра');
    updatePasswordHint('hint-symbol', criteria.symbol, 'Специальный символ');
}

async function checkPasswordLeak(password) {
   const hint = document.getElementById('hint-pwned');
   if (!password) {
       passwordLeakCheckValue = password;
       passwordLeakCheckResult = null;
       if (hint) hint.textContent = '❌ Проверка на утечки';
       return null;
   }

   if (hint) hint.textContent = '⏳ Проверяем пароль на утечки…';
   passwordLeakCheckValue = password;
   passwordLeakCheckResult = null;
   try {
       const leaked = await checkPasswordBreach(password);
       if (password === newPasswordInput?.value) {
           passwordLeakCheckResult = leaked;
           if (hint) hint.textContent = leaked
               ? '⚠️ Этот пароль найден в утечках — выберите другой'
               : '✅ Проверка на утечки пройдена';
       }
       return leaked;
   } catch (error) {
       console.warn('Password breach lookup failed:', error);
       if (password === newPasswordInput?.value && hint) {
           hint.textContent = '⚠️ Не удалось проверить утечки';
       }
       return null;
   }
}

newPasswordInput?.addEventListener('input', () => {
   const password = newPasswordInput.value;
   updatePasswordCriteria(password);
   clearTimeout(passwordLeakCheckTimer);
   if (!getPasswordCriteria(password).length) {
       passwordLeakCheckValue = '';
       passwordLeakCheckResult = null;
       document.getElementById('hint-pwned').textContent = '❌ Проверка на утечки';
       return;
   }
   document.getElementById('hint-pwned').textContent = '⏳ Проверка на утечки…';
   passwordLeakCheckTimer = setTimeout(() => checkPasswordLeak(password), 500);
});

document.getElementById('password-form')?.addEventListener('submit', async (e) => {
   e.preventDefault();
   const form = e.currentTarget;
   const submitButton = form.querySelector('button[type="submit"]');
   const newPassword = newPasswordInput.value;
   if (!Object.values(getPasswordCriteria(newPassword)).every(Boolean)) {
       return showToast(`Пароль должен содержать минимум ${PASSWORD_MIN_LENGTH} символов, заглавную и строчную буквы, цифру и специальный символ.`, 'error');
   }

   submitButton.disabled = true;
   try {
       clearTimeout(passwordLeakCheckTimer);
       if (passwordLeakCheckValue !== newPassword || passwordLeakCheckResult === null) {
           await checkPasswordLeak(newPassword);
       }
       if (passwordLeakCheckResult === true) {
           return showToast('Этот пароль найден в утечках. Выберите другой.', 'error');
       }
       if (passwordLeakCheckResult === null) {
           return showToast('Не удалось проверить пароль на утечки. Попробуйте ещё раз позже.', 'error');
       }

       const { data: aal, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
       if (aalError) throw aalError;

       if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
           const modal = document.getElementById('mfa-confirm-modal');
           const codeInput = document.getElementById('mfa-confirm-code');
           const mfaSubmitButton = document.getElementById('mfa-confirm-submit');
           modal.style.display = 'flex';
           codeInput.value = '';
           codeInput.focus();

           mfaSubmitButton.onclick = async () => {
               const code = codeInput.value.trim();
               if (!/^\d{6}$/.test(code)) return showToast('Введите шестизначный код из приложения.', 'error');
               mfaSubmitButton.disabled = true;
               try {
                   const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
                   if (factorsError) throw factorsError;
                   const totpFactor = factors?.totp?.find(factor => factor.status === 'verified');
                   if (!totpFactor) throw new Error('Включённый фактор 2FA не найден. Проверьте его настройки.');

                   const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
                       factorId: totpFactor.id,
                       code
                   });
                   if (verifyError) throw verifyError;

                   const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
                   if (updateError) throw updateError;
                   showToast('Пароль изменён!');
                   form.reset();
                   modal.style.display = 'none';
               } catch (error) {
                   showToast('Не удалось подтвердить 2FA или изменить пароль: ' + (error.message || 'попробуйте позже.'), 'error');
               } finally {
                   mfaSubmitButton.disabled = false;
               }
           };

           document.getElementById('mfa-confirm-cancel').onclick = () => {
               modal.style.display = 'none';
               codeInput.value = '';
           };
           return;
       }

       const { error } = await supabase.auth.updateUser({ password: newPassword });
       if (error) throw error;
       showToast('Пароль изменён!');
       form.reset();
   } catch (error) {
       showToast('Не удалось изменить пароль: ' + (error.message || 'попробуйте позже.'), 'error');
   } finally {
       submitButton.disabled = false;
   }
});

    // 11. УДАЛЕНИЕ
    document.getElementById('delete-account-btn')?.addEventListener('click', async () => {
        if (!confirm('Удалить аккаунт? Это необратимо.')) return;
        if (!confirm('Точно? Все данные будут удалены.')) return;

        const deleteButton = document.getElementById('delete-account-btn');
        deleteButton.disabled = true;
        try {
            const { data: { session }, error: sessionError } = await supabase.auth.getSession();
            if (sessionError) throw sessionError;
            if (!session?.access_token) throw new Error('Сессия истекла. Войдите заново.');

            const response = await fetch('https://drdarsun-site-main.layero.app/api/delete-account', {
                method: 'POST',
                headers: { Authorization: `Bearer ${session.access_token}` },
                cache: 'no-store',
                signal: AbortSignal.timeout(15000)
            });
            const result = await response.json().catch(() => null);
            if (!response.ok) throw new Error(result?.error || 'Не удалось удалить аккаунт.');

            await supabase.auth.signOut({ scope: 'local' });
            window.location.href = 'index.html';
        } catch (error) {
            console.error('Account deletion failed:', error);
            const message = error instanceof TypeError || error.name === 'TimeoutError'
                ? 'Не удалось связаться с сервером удаления. Проверьте соединение и попробуйте ещё раз.'
                : error.message || 'Не удалось удалить аккаунт. Попробуйте позже.';
            showToast(message, 'error');
        } finally {
            deleteButton.disabled = false;
        }
    });
}

// --- QR В БЕЗОПАСНОСТИ ---
const scanQrBtn = document.getElementById('scan-qr-btn');
const qrScanResult = document.getElementById('qr-scan-result');
let stopProfileQrScanner;

scanQrBtn?.addEventListener('click', async () => {
    if (stopProfileQrScanner) {
        await stopProfileQrScanner();
        stopProfileQrScanner = null;
        scanQrBtn.textContent = 'Сканировать QR и подтвердить вход';
        qrScanResult.textContent = 'Сканирование остановлено.';
        return;
    }

    scanQrBtn.disabled = true;
    qrScanResult.textContent = 'Запрос доступа к камере...';
    try {
        stopProfileQrScanner = await startQrScanner('qr-scan-result', async (decodedText) => {
            stopProfileQrScanner = null;
            scanQrBtn.textContent = 'Сканировать QR и подтвердить вход';
            qrScanResult.textContent = 'Проверяем запрос на вход...';
            const id = getQrLoginId(decodedText);
            await approveQrLogin(id);
            qrScanResult.textContent = 'Вход подтверждён. Вернитесь к устройству, на котором показан QR-код.';
        }, (error) => {
            stopProfileQrScanner = null;
            scanQrBtn.textContent = 'Сканировать QR и подтвердить вход';
            qrScanResult.textContent = error.message || 'Не удалось подтвердить QR-код.';
        });
        scanQrBtn.textContent = 'Остановить сканирование';
    } catch (err) {
        qrScanResult.textContent = `Ошибка камеры: ${err.message || err}`;
        scanQrBtn.textContent = 'Сканировать QR и подтвердить вход';
    } finally {
        scanQrBtn.disabled = false;
    }
});

// --- ПРОСТОЙ ВЫХОД (не завершение сессии, а выход) ---
const logoutButton = document.getElementById('logout-btn');
logoutButton?.addEventListener('click', async () => {
    if (!confirm('Выйти из аккаунта?')) return;

    logoutButton.disabled = true;
    logoutButton.textContent = 'Выходим…';
    let deviceCleanupError;
    try {
        const deviceKey = localStorage.getItem('device_key');
        if (deviceKey) {
            const { error } = await supabase
                .from('devices')
                .delete()
                .eq('user_id', session.user.id)
                .eq('device_key', deviceKey)
                .abortSignal(AbortSignal.timeout(2000));
            if (error) deviceCleanupError = error;
        }
    } catch (error) {
        deviceCleanupError = error;
    }

    try {
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) throw error;
    } catch (error) {
        console.error('Local sign out failed:', error);
        logoutButton.disabled = false;
        logoutButton.textContent = 'Выйти из аккаунта';
        showToast('Не удалось завершить сеанс. Обновите страницу и попробуйте ещё раз.', 'error');
        return;
    }

    if (deviceCleanupError) {
        console.warn('Current device record could not be removed during sign out:', deviceCleanupError);
    }
    try {
        localStorage.removeItem('device_key');
        localStorage.removeItem('device_user_id');
        localStorage.removeItem('pending_device_registration');
    } catch (error) {
        console.warn('Local device data could not be cleared during sign out:', error);
    }

    window.location.replace('index.html');
});

// --- УВЕДОМЛЕНИЯ ---
const notifyEmail = document.getElementById('notify-email');
const enableNotifyBtn = document.getElementById('enable-notify-btn');
const disableNotifyBtn = document.getElementById('disable-notify');
if (notifyEmail) {
    supabase.auth.getSession().then(async ({ data: { session }, error }) => {
        if (error) throw error;
    if (!session) {
        notifyEmail.textContent = 'Не удалось определить email аккаунта.';
        return;
    }
        notifyEmail.textContent = session.user.email;
        const { data, error: settingsError } = await supabase
            .from('notification_settings')
            .select('email_enabled')
            .eq('user_id', session.user.id)
        .maybeSingle()
        .abortSignal(AbortSignal.timeout(8000));
        if (settingsError) throw settingsError;
        if (data?.email_enabled) {
            enableNotifyBtn.textContent = 'Уведомления включены';
            disableNotifyBtn.disabled = false;
        }
    }).catch(error => {
        console.error('Email notification preference lookup failed:', error);
        notifyEmail.textContent = 'Не удалось загрузить настройку.';
        showToast('Не удалось загрузить настройку email-уведомлений.', 'error');
    });
}

enableNotifyBtn?.addEventListener('click', async () => {
    enableNotifyBtn.disabled = true;
    try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session) throw new Error('Войдите в аккаунт и попробуйте снова.');
        const { error: saveError } = await supabase.from('notification_settings').upsert({
            user_id: session.user.id,
            email_enabled: true
        }, { onConflict: 'user_id' });
        if (saveError) throw saveError;

        const { error: sendError } = await supabase.functions.invoke('send-notification', {
            body: {
                to: session.user.email,
                subject: 'Уведомления Dr. DarSun включены',
                html: '<h2>Вы подписались на уведомления</h2><p>Вы можете отключить их в настройках профиля.</p>'
            }
        });
        if (sendError) {
            await supabase.from('notification_settings').upsert({
                user_id: session.user.id,
                email_enabled: false
            }, { onConflict: 'user_id' });
            throw sendError;
        }
        enableNotifyBtn.textContent = 'Уведомления включены';
        showToast('Уведомления включены! Проверьте почту.');
    } catch (error) {
        console.error('Email notifications could not be enabled:', error);
        showToast('Не удалось включить уведомления: ' + error.message, 'error');
    } finally {
        enableNotifyBtn.disabled = false;
    }
});

disableNotifyBtn?.addEventListener('click', async () => {
    disableNotifyBtn.disabled = true;
    try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session) throw new Error('Войдите в аккаунт и попробуйте снова.');
        const { error } = await supabase.from('notification_settings').upsert({
            user_id: session.user.id,
            email_enabled: false
        }, { onConflict: 'user_id' });
        if (error) throw error;
        enableNotifyBtn.textContent = 'Включить уведомления';
        showToast('Email-уведомления отключены.');
    } catch (error) {
        console.error('Email notifications could not be disabled:', error);
        showToast('Не удалось отключить уведомления: ' + error.message, 'error');
    } finally {
        disableNotifyBtn.disabled = false;
    }
});

init().catch(error => {
    console.error('Profile initialization failed:', error);
    resolveProfileDeviceSetup();
    showToast('Не удалось загрузить профиль. Обновите страницу или войдите заново.', 'error');
});