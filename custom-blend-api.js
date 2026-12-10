const express = require('express');
const crypto = require('crypto');
const { normalizeIngredients, calculateAdvance, isValidPhone } = require('./custom-blend-validation');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRODUCT_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const ADVANCE_PERCENT = 30;

function isOilProduct(product) {
    const text = `${product.category || ''} ${product.name || ''}`.toLocaleLowerCase('ru-RU');
    return /масл|oil/.test(text) && !/урбеч|хумус|молок|напиток/.test(text);
}

function createCustomBlendApi({ env = process.env, fetch: fetchImpl = global.fetch, createPayment, getOrderOptions, notifyTelegramUser }) {
    const router = express.Router();

    function getDatabaseConfig() {
        const supabaseUrl = env.SUPABASE_URL?.replace(/\/$/, '');
        const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
        const apiKey = env.SUPABASE_ANON_KEY || serviceRoleKey;
        if (!supabaseUrl || !serviceRoleKey || !apiKey) {
            throw new Error('Custom blend database configuration is missing.');
        }
        return { supabaseUrl, serviceRoleKey, apiKey };
    }

    async function databaseRequest(path, init = {}) {
        const { supabaseUrl, serviceRoleKey } = getDatabaseConfig();
        const response = await fetchImpl(`${supabaseUrl}/rest/v1/${path}`, {
            ...init,
            signal: init.signal || AbortSignal.timeout(8000),
            headers: {
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`,
                'Content-Type': 'application/json',
                ...(init.headers || {})
            }
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) {
            const error = new Error('Custom blend database request failed.');
            error.status = response.status;
            error.code = result?.code;
            throw error;
        }
        return result;
    }

    async function authenticateUser(req, res, next) {
        const accessToken = (req.get('Authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1];
        if (!accessToken || accessToken.length > 4096) {
            return res.status(401).json({ error: 'Войдите в аккаунт, чтобы создать индивидуальный заказ.' });
        }
        try {
            const { supabaseUrl, apiKey } = getDatabaseConfig();
            const response = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
                headers: { apikey: apiKey, Authorization: `Bearer ${accessToken}` },
                signal: AbortSignal.timeout(8000)
            });
            if ([401, 403].includes(response.status)) {
                return res.status(401).json({ error: 'Сессия истекла. Войдите заново.' });
            }
            if (!response.ok) {
                console.error('Custom blend user verification failed:', response.status);
                return res.status(502).json({ error: 'Не удалось проверить вход. Попробуйте позже.' });
            }
            const user = await response.json();
            if (!UUID_PATTERN.test(user?.id || '') ||
                typeof user.email !== 'string' ||
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)) {
                return res.status(401).json({ error: 'Не удалось подтвердить аккаунт. Войдите заново.' });
            }
            req.customBlendUser = user;
            req.customBlendAccessToken = accessToken;
            next();
        } catch (error) {
            console.error('Custom blend user verification failed:', error.message);
            res.status(503).json({ error: 'Не удалось проверить сессию. Попробуйте позже.' });
        }
    }

    function withErrors(label, handler) {
        return async (req, res) => {
            try {
                await handler(req, res);
            } catch (error) {
                console.error(`${label}:`, error.message || error);
                if (!res.headersSent) res.status(503).json({ error: 'Сервис временно недоступен. Попробуйте позже.' });
            }
        };
    }

    async function loadProducts(ingredients) {
        const ids = ingredients.map(item => item.product_id);
        const query = new URLSearchParams({
            select: 'id,name,price,image_url,category,volume',
            id: `in.(${ids.join(',')})`
        });
        const products = await databaseRequest(`products?${query}`);
        if (!Array.isArray(products) || products.length !== ids.length) return null;
        if (products.some(product =>
            !PRODUCT_ID_PATTERN.test(String(product.id)) ||
            String(product.id).startsWith('demo-') ||
            !isOilProduct(product) ||
            typeof product.name !== 'string' ||
            !Number.isFinite(Number(product.price)) ||
            Number(product.price) <= 0
        )) return null;
        return products;
    }

    async function getRequest(userId, requestId) {
        const query = new URLSearchParams({
            select: 'id,request_id,user_id,customer_name,customer_email,customer_phone,delivery_address,total_volume_ml,ingredients,notes,status,quoted_total,advance_percent,advance_amount,advance_status,payment_attempt,payment_method,converted_order_id,confirmation_url,quote_expires_at,created_at',
            id: `eq.${requestId}`,
            user_id: `eq.${userId}`,
            limit: '1'
        });
        const rows = await databaseRequest(`custom_blend_requests?${query}`);
        return Array.isArray(rows) ? rows[0] || null : null;
    }

    router.get('/products', authenticateUser, withErrors('Custom blend catalog lookup failed', async (_req, res) => {
        const query = new URLSearchParams({
            select: 'id,name,price,image_url,category,volume',
            order: 'name.asc',
            limit: '200'
        });
        const products = await databaseRequest(`products?${query}`);
        if (!Array.isArray(products)) throw new Error('Custom blend catalog response is invalid.');
        res.setHeader('Cache-Control', 'private, no-store');
        res.json({
            products: products.filter(product =>
                PRODUCT_ID_PATTERN.test(String(product.id)) &&
                !String(product.id).startsWith('demo-') &&
                isOilProduct(product) &&
                typeof product.name === 'string' &&
                Number.isFinite(Number(product.price)) &&
                Number(product.price) > 0
            )
        });
    }));

    router.get('/requests', authenticateUser, withErrors('Custom blend request lookup failed', async (req, res) => {
        const query = new URLSearchParams({
            select: 'id,request_id,customer_name,customer_phone,delivery_address,total_volume_ml,ingredients,notes,status,quoted_total,advance_percent,advance_amount,advance_status,payment_attempt,payment_method,converted_order_id,confirmation_url,quote_expires_at,created_at',
            user_id: `eq.${req.customBlendUser.id}`,
            order: 'created_at.desc',
            limit: '30'
        });
        const requests = await databaseRequest(`custom_blend_requests?${query}`);
        if (!Array.isArray(requests)) throw new Error('Custom blend request response is invalid.');
        res.setHeader('Cache-Control', 'private, no-store');
        res.json({ requests });
    }));

    router.post('/requests', authenticateUser, withErrors('Custom blend request creation failed', async (req, res) => {
        const user = req.customBlendUser;
        res.setHeader('Cache-Control', 'private, no-store');
        const requestId = typeof req.body?.request_id === 'string' ? req.body.request_id : '';
        const name = typeof req.body?.customer_name === 'string' ? req.body.customer_name.trim() : '';
        const phone = typeof req.body?.customer_phone === 'string' ? req.body.customer_phone.trim() : '';
        const address = typeof req.body?.delivery_address === 'string' ? req.body.delivery_address.trim() : '';
        const volume = Number(req.body?.total_volume_ml);
        const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
        const ingredients = normalizeIngredients(req.body?.ingredients);
        if (!UUID_PATTERN.test(requestId)) return res.status(400).json({ error: 'Не удалось подготовить заявку. Обновите страницу.' });
        if (name.length < 2 || name.length > 100 || /[\u0000-\u001f]/.test(name)) {
            return res.status(400).json({ error: 'Укажите имя длиной от 2 до 100 символов.' });
        }
        if (!isValidPhone(phone)) return res.status(400).json({ error: 'Укажите корректный номер телефона для связи.' });
        if (address.length < 5 || address.length > 300 || /[\u0000-\u001f]/.test(address)) {
            return res.status(400).json({ error: 'Укажите адрес доставки длиной от 5 до 300 символов.' });
        }
        if (!Number.isInteger(volume) || volume < 100 || volume > 10000) {
            return res.status(400).json({ error: 'Объём должен быть целым числом от 100 до 10 000 мл.' });
        }
        if (notes.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(notes)) {
            return res.status(400).json({ error: 'Комментарий должен быть не длиннее 1000 символов.' });
        }
        if (!ingredients) {
            return res.status(400).json({ error: 'Выберите 2–4 разных масла; доли должны в сумме составлять ровно 100%.' });
        }

        const query = new URLSearchParams({
            select: 'id,status,created_at',
            user_id: `eq.${user.id}`,
            request_id: `eq.${requestId}`,
            limit: '1'
        });
        const existing = await databaseRequest(`custom_blend_requests?${query}`);
        if (existing?.[0]) return res.status(200).json({ request: existing[0], duplicate: true });

        const products = await loadProducts(ingredients);
        if (!products) return res.status(409).json({ error: 'Одно из выбранных масел больше недоступно. Обновите список и попробуйте снова.' });

        let insert;
        try {
            insert = await databaseRequest('custom_blend_requests?select=id,request_id,status,created_at', {
                method: 'POST',
                headers: { Prefer: 'return=representation' },
                body: JSON.stringify({
                    request_id: requestId,
                    user_id: user.id,
                    customer_name: name,
                    customer_email: user.email,
                    customer_phone: phone,
                    delivery_address: address,
                    total_volume_ml: volume,
                    ingredients,
                    notes,
                    status: 'pending_quote'
                })
            });
        } catch (error) {
            if (error.status !== 409) throw error;
            const duplicate = await databaseRequest(`custom_blend_requests?${query}`);
            if (duplicate?.[0]) return res.status(200).json({ request: duplicate[0], duplicate: true });
            throw error;
        }
        const request = insert?.[0];
        if (!request) throw new Error('Custom blend request was not saved.');

        const names = new Map(products.map(product => [String(product.id), product.name]));
        if (typeof env.ADMIN_BOT_TOKEN === 'string' && env.ADMIN_BOT_TOKEN &&
            typeof env.MY_CHAT_ID === 'string' && env.MY_CHAT_ID) {
            const text = [
                'Новая заявка на уникальную смесь',
                `Заявка: ${request.id}`,
                `Клиент: ${name}`,
                `Объём: ${volume} мл`,
                ...ingredients.map(item => `${names.get(item.product_id)} — ${item.percentage}%`),
                'Чтобы выставить цену, откройте админ-бота и отправьте /blends.'
            ].join('\n');
            await fetchImpl(`https://api.telegram.org/bot${env.ADMIN_BOT_TOKEN}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chat_id: env.MY_CHAT_ID, text }),
                signal: AbortSignal.timeout(5000)
            }).then(async response => {
                if (!response.ok) throw new Error(`Telegram admin notification failed (${response.status}).`);
            }).catch(error => console.warn('Custom blend admin notification was not delivered:', error.message));
        }
        res.status(201).json({ request });
    }));

    router.post('/requests/:id/accept', authenticateUser, withErrors('Custom blend quote acceptance failed', async (req, res) => {
        const user = req.customBlendUser;
        res.setHeader('Cache-Control', 'private, no-store');
        const requestId = req.params.id;
        const paymentMethod = req.body?.payment_method;
        if (!UUID_PATTERN.test(requestId)) return res.status(400).json({ error: 'Некорректный номер заявки.' });
        if (!['card', 'sbp'].includes(paymentMethod)) return res.status(400).json({ error: 'Выберите оплату картой или СБП.' });
        if (!getOrderOptions()[paymentMethod]) {
            return res.status(503).json({ error: 'Этот способ аванса сейчас недоступен. Попробуйте другой способ или позже.' });
        }
        const { supabaseUrl, serviceRoleKey } = getDatabaseConfig();
        let request = await getRequest(user.id, requestId);
        if (!request) return res.status(404).json({ error: 'Заявка не найдена.' });
        if (request.status === 'converted') {
            return res.status(409).json({ error: 'Аванс уже оплачен. Проверьте заказ в профиле.' });
        }
        if (request.status === 'advance_pending' && request.payment_method !== paymentMethod) {
            return res.status(409).json({ error: 'Для этой попытки оплаты уже выбран другой способ.' });
        }
        if (request.status === 'quoted') {
            const quoteExpiresAt = Date.parse(request.quote_expires_at || '');
            if (!Number.isFinite(quoteExpiresAt) || quoteExpiresAt <= Date.now()) {
                await databaseRequest(`custom_blend_requests?id=eq.${requestId}&user_id=eq.${user.id}&status=eq.quoted`, {
                    method: 'PATCH',
                    headers: { Prefer: 'return=minimal' },
                    body: JSON.stringify({ status: 'expired', updated_at: new Date().toISOString() })
                });
                return res.status(409).json({ error: 'Предложение уже истекло. Попросите администратора рассчитать его заново.' });
            }
            const advanceAmount = calculateAdvance(request.quoted_total, ADVANCE_PERCENT);
            if (!advanceAmount) return res.status(409).json({ error: 'В предложении указана некорректная сумма. Обратитесь в поддержку.' });
            const attempt = Number(request.payment_attempt || 0) + 1;
            const claim = await databaseRequest(
                `custom_blend_requests?id=eq.${requestId}&user_id=eq.${user.id}&status=eq.quoted&payment_attempt=eq.${Number(request.payment_attempt || 0)}&quote_expires_at=gt.${encodeURIComponent(new Date().toISOString())}`,
                {
                    method: 'PATCH',
                    headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({
                        status: 'advance_pending',
                        advance_percent: ADVANCE_PERCENT,
                        advance_amount: advanceAmount,
                        advance_status: 'pending',
                        payment_attempt: attempt,
                        payment_method: paymentMethod,
                        confirmation_url: null,
                        updated_at: new Date().toISOString()
                    })
                }
            );
            if (!claim?.[0]) return res.status(409).json({ error: 'Предложение уже обновлено или принято. Обновите страницу.' });
            request = claim[0];
        }

        if (request.status !== 'advance_pending') {
            return res.status(409).json({ error: 'Заявка пока не готова к оплате аванса.' });
        }

        const orderQuery = new URLSearchParams({
            select: 'id,user_id,total,status,payment_method,request_id,items,custom_blend_request_id',
            custom_blend_request_id: `eq.${request.id}`,
            custom_blend_attempt: `eq.${request.payment_attempt}`,
            limit: '1'
        });
        let orders = await databaseRequest(`orders?${orderQuery}`);
        let order = orders?.[0];
        if (!order) {
            const products = await loadProducts(request.ingredients);
            if (!products) return res.status(409).json({ error: 'Состав заявки изменился или продукт недоступен. Обратитесь в поддержку.' });
            const productNames = new Map(products.map(product => [String(product.id), product.name]));
            const requestKey = crypto.randomUUID();
            const items = request.ingredients.map(item => ({
                product_id: item.product_id,
                name: productNames.get(item.product_id),
                percentage: item.percentage,
                quantity: 1
            }));
            try {
                orders = await databaseRequest('orders?select=id,user_id,total,status,payment_method,request_id,items,custom_blend_request_id', {
                    method: 'POST',
                    headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({
                        user_id: user.id,
                        customer_name: request.customer_name,
                        customer_email: request.customer_email,
                        customer_phone: request.customer_phone,
                        delivery_address: request.delivery_address,
                        payment_method: paymentMethod,
                        request_id: requestKey,
                        custom_blend_request_id: request.id,
                        custom_blend_attempt: request.payment_attempt,
                        items,
                        total: request.advance_amount,
                        status: 'pending'
                    })
                });
                order = orders?.[0];
            } catch (error) {
                if (error.status !== 409) throw error;
                orders = await databaseRequest(`orders?${orderQuery}`);
                order = orders?.[0];
            }
        }
        if (!order || String(order.user_id) !== String(user.id) ||
            Math.round(Number(order.total) * 100) !== Math.round(Number(request.advance_amount) * 100) ||
            order.payment_method !== paymentMethod) {
            throw new Error('Custom blend advance order could not be reconciled.');
        }

        const paymentQuery = new URLSearchParams({
            select: 'order_id,amount,status,payment_id,confirmation_url',
            order_id: `eq.${order.id}`,
            user_id: `eq.${user.id}`,
            limit: '1'
        });
        let payments = await databaseRequest(`payments?${paymentQuery}`);
        let payment = payments?.[0];
        if (!payment) {
            try {
                payments = await databaseRequest('payments?select=order_id,amount,status,payment_id,confirmation_url', {
                    method: 'POST',
                    headers: { Prefer: 'return=representation' },
                    body: JSON.stringify({
                        user_id: user.id,
                        order_id: String(order.id),
                        amount: request.advance_amount,
                        status: 'pending'
                    })
                });
                payment = payments?.[0];
            } catch (error) {
                if (error.status !== 409) throw error;
                payments = await databaseRequest(`payments?${paymentQuery}`);
                payment = payments?.[0];
            }
        }
        if (!payment || Math.round(Number(payment.amount) * 100) !== Math.round(Number(request.advance_amount) * 100)) {
            throw new Error('Custom blend advance payment reservation could not be reconciled.');
        }
        if (payment.status === 'succeeded') {
            return res.status(200).json({ paid: true, order_id: String(order.id) });
        }
        if (payment.status === 'canceled') {
            return res.status(409).json({ error: 'Платёж отменён. Обновите заявку и повторно примите предложение.' });
        }

        let confirmationUrl = payment.confirmation_url;
        if (!confirmationUrl) {
            const created = await createPayment({
                order,
                user,
                paymentMethod,
                requestId: order.request_id,
                customBlendRequestId: request.id
            });
            confirmationUrl = created.confirmationUrl;
            await databaseRequest(`payments?order_id=eq.${encodeURIComponent(order.id)}&user_id=eq.${user.id}`, {
                method: 'PATCH',
                headers: { Prefer: 'return=minimal' },
                body: JSON.stringify({
                    payment_id: created.id,
                    confirmation_url: confirmationUrl,
                    updated_at: new Date().toISOString()
                })
            });
        }
        if (typeof confirmationUrl !== 'string' || !confirmationUrl.startsWith('https://')) {
            throw new Error('Custom blend payment provider returned an invalid confirmation URL.');
        }
        await databaseRequest(`custom_blend_requests?id=eq.${request.id}&user_id=eq.${user.id}&status=eq.advance_pending`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
                converted_order_id: String(order.id),
                confirmation_url: confirmationUrl,
                advance_status: 'pending',
                updated_at: new Date().toISOString()
            })
        });
        res.status(200).json({ confirmation_url: confirmationUrl, order_id: String(order.id), advance_amount: request.advance_amount });
    }));

    return router;
}

module.exports = createCustomBlendApi;
