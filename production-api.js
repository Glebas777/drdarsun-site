const express = require('express');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createProductionApi({ env = process.env, fetch: fetchImpl = global.fetch } = {}) {
    const router = express.Router();

    async function authenticateFactory(req, res) {
        const accessToken = (req.get('Authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1];
        if (!accessToken || accessToken.length > 4096) {
            res.status(401).json({ error: 'Войдите под аккаунтом завода.' });
            return null;
        }

        const supabaseUrl = env.SUPABASE_URL?.replace(/\/$/, '');
        const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
        const apiKey = env.SUPABASE_ANON_KEY || serviceRoleKey;
        if (!supabaseUrl || !serviceRoleKey || !apiKey) {
            console.error('Factory API is unavailable: Supabase configuration is incomplete.');
            res.status(503).json({ error: 'Панель производства временно недоступна.' });
            return null;
        }

        try {
            const userResponse = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
                headers: { apikey: apiKey, Authorization: `Bearer ${accessToken}` },
                signal: AbortSignal.timeout(8000)
            });
            if (userResponse.status === 401 || userResponse.status === 403) {
                res.status(401).json({ error: 'Сессия истекла. Войдите заново.' });
                return null;
            }
            if (!userResponse.ok) {
                console.error('Factory user verification failed:', userResponse.status);
                res.status(502).json({ error: 'Не удалось проверить вход. Попробуйте позже.' });
                return null;
            }
            const user = await userResponse.json();
            if (!UUID_PATTERN.test(user?.id || '')) {
                res.status(401).json({ error: 'Не удалось подтвердить аккаунт.' });
                return null;
            }

            const membershipQuery = new URLSearchParams({
                select: 'factory_id,factories!inner(id,name,status)',
                user_id: `eq.${user.id}`,
                status: 'eq.active',
                'factories.status': 'eq.active'
            });
            const membershipResponse = await fetchImpl(`${supabaseUrl}/rest/v1/factory_users?${membershipQuery}`, {
                headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
                signal: AbortSignal.timeout(8000)
            });
            const memberships = await membershipResponse.json().catch(() => null);
            if (!membershipResponse.ok || !Array.isArray(memberships)) {
                console.error('Factory role lookup failed:', membershipResponse.status);
                res.status(502).json({ error: 'Не удалось проверить доступ завода.' });
                return null;
            }
            if (!memberships.length) {
                res.status(403).json({ error: 'Для аккаунта не включён доступ завода.' });
                return null;
            }

            res.setHeader('Cache-Control', 'no-store');
            return {
                userId: user.id,
                factoryId: memberships[0].factory_id,
                factoryName: memberships[0].factories.name,
                supabaseUrl,
                serviceRoleKey
            };
        } catch (error) {
            console.error('Factory authentication failed:', error?.message || 'Unknown error');
            res.status(502).json({ error: 'Не удалось проверить сессию завода.' });
            return null;
        }
    }

    router.get('/jobs', async (req, res) => {
        const context = await authenticateFactory(req, res);
        if (!context) return;
        const query = new URLSearchParams({
            select: 'id,order_id,items,status,note,created_at,updated_at',
            factory_id: `eq.${context.factoryId}`,
            status: 'not.in.(ready_for_dispatch,needs_attention)',
            order: 'created_at.asc',
            limit: '100'
        });
        try {
            const response = await fetchImpl(`${context.supabaseUrl}/rest/v1/production_jobs?${query}`, {
                headers: {
                    apikey: context.serviceRoleKey,
                    Authorization: `Bearer ${context.serviceRoleKey}`
                },
                signal: AbortSignal.timeout(8000)
            });
            const jobs = await response.json().catch(() => null);
            if (!response.ok || !Array.isArray(jobs)) {
                console.error('Factory job list failed:', response.status);
                return res.status(502).json({ error: 'Не удалось загрузить производственные задания.' });
            }
            res.json({ factory: context.factoryName, jobs });
        } catch (error) {
            console.error('Factory job list request failed:', error?.message || 'Unknown error');
            res.status(502).json({ error: 'Не удалось загрузить производственные задания.' });
        }
    });

    router.patch('/jobs/:id', async (req, res) => {
        const context = await authenticateFactory(req, res);
        if (!context) return;
        if (!UUID_PATTERN.test(req.params.id || '') ||
            !['accepted', 'in_production', 'quality_check', 'ready_for_dispatch'].includes(req.body?.status)) {
            return res.status(400).json({ error: 'Некорректное задание или статус.' });
        }
        try {
            const response = await fetchImpl(`${context.supabaseUrl}/rest/v1/rpc/update_factory_production_job`, {
                method: 'POST',
                headers: {
                    apikey: context.serviceRoleKey,
                    Authorization: `Bearer ${context.serviceRoleKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    p_job_id: req.params.id,
                    p_factory_id: context.factoryId,
                    p_user_id: context.userId,
                    p_next_status: req.body.status
                }),
                signal: AbortSignal.timeout(8000)
            });
            const result = await response.json().catch(() => null);
            const job = Array.isArray(result) ? result[0] : result;
            if (!response.ok || !job?.id) {
                if (response.status < 500) return res.status(409).json({ error: 'Статус задания уже изменён или переход недоступен.' });
                console.error('Factory job update failed:', response.status);
                return res.status(502).json({ error: 'Не удалось обновить статус задания.' });
            }
            res.setHeader('Cache-Control', 'no-store');
            res.json({ job });
        } catch (error) {
            console.error('Factory job update request failed:', error?.message || 'Unknown error');
            res.status(502).json({ error: 'Не удалось обновить статус задания.' });
        }
    });

    return router;
}

module.exports = createProductionApi;
