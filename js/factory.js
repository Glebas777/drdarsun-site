import { supabase } from './supabase-client.js?v=site-auth-2';

const jobsElement = document.getElementById('factory-jobs');
const statusElement = document.getElementById('factory-status');
const nameElement = document.getElementById('factory-name');
const refreshButton = document.getElementById('factory-refresh');
const logoutButton = document.getElementById('factory-logout');
const labels = {
    queued: 'В очереди',
    accepted: 'Принято',
    in_production: 'В производстве',
    quality_check: 'Контроль качества',
    ready_for_dispatch: 'Готово к передаче курьеру',
    needs_attention: 'Нужно уточнение'
};
const nextStatuses = {
    queued: ['accepted', 'Принять задание'],
    accepted: ['in_production', 'Начать производство'],
    in_production: ['quality_check', 'Передать на контроль качества'],
    quality_check: ['ready_for_dispatch', 'Отметить готовность']
};
let activeSession;

function makeText(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value;
    return element;
}

function renderJob(job) {
    const card = document.createElement('article');
    card.className = 'factory-job';
    const heading = document.createElement('div');
    heading.className = 'factory-job__heading';
    heading.append(
        makeText('h2', '', `Задание · заказ №${job.order_id}`),
        makeText('span', 'factory-job__badge', labels[job.status] || 'Статус уточняется')
    );
    const items = document.createElement('ul');
    items.className = 'factory-job__items';
    if (Array.isArray(job.items)) {
        job.items.forEach(item => {
            items.appendChild(makeText('li', '', `${item.name || item.product_id || 'Товар'} × ${item.quantity || 1}`));
        });
    }
    const footer = document.createElement('div');
    footer.className = 'factory-job__footer';
    const updatedAt = job.updated_at ? new Date(job.updated_at).toLocaleString('ru-RU') : '—';
    footer.appendChild(makeText('span', '', `Обновлено: ${updatedAt}`));
    const next = nextStatuses[job.status];
    if (next) {
        const button = makeText('button', 'btn btn--primary', next[1]);
        button.type = 'button';
        button.dataset.jobId = job.id;
        button.dataset.status = next[0];
        footer.appendChild(button);
    }
    card.append(heading, items, footer);
    return card;
}

async function loadJobs() {
    refreshButton.disabled = true;
    statusElement.textContent = 'Загружаем задания…';
    try {
        const response = await fetch('https://drdarsun-site-main.layero.app/api/production/jobs', {
            headers: { Authorization: `Bearer ${activeSession.access_token}` },
            cache: 'no-store',
            signal: AbortSignal.timeout(8000)
        });
        const result = await response.json().catch(() => null);
        if (response.status === 401) {
            await supabase.auth.signOut({ scope: 'local' });
            window.location.replace('factory-login.html');
            return;
        }
        if (!response.ok || !Array.isArray(result?.jobs)) {
            throw new Error(result?.error || 'Не удалось загрузить задания.');
        }
        nameElement.textContent = result.factory;
        jobsElement.replaceChildren();
        if (!result.jobs.length) jobsElement.appendChild(makeText('p', 'factory-empty', 'Активных заданий пока нет.'));
        else jobsElement.append(...result.jobs.map(renderJob));
        statusElement.textContent = `Активных заданий: ${result.jobs.length}`;
    } catch (error) {
        console.error('Factory jobs could not be loaded:', error);
        statusElement.textContent = error.message || 'Не удалось загрузить задания.';
    } finally {
        refreshButton.disabled = false;
    }
}

jobsElement.addEventListener('click', async event => {
    const button = event.target.closest('button[data-job-id]');
    if (!button) return;
    button.disabled = true;
    try {
        const response = await fetch(`https://drdarsun-site-main.layero.app/api/production/jobs/${encodeURIComponent(button.dataset.jobId)}`, {
            method: 'PATCH',
            headers: {
                Authorization: `Bearer ${activeSession.access_token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ status: button.dataset.status }),
            signal: AbortSignal.timeout(8000)
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || 'Не удалось обновить статус задания.');
        await loadJobs();
    } catch (error) {
        console.error('Factory job status update failed:', error);
        statusElement.textContent = error.message || 'Не удалось обновить статус задания.';
        button.disabled = false;
    }
});

refreshButton.addEventListener('click', loadJobs);
logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) {
        console.error('Factory sign-out failed:', error);
        statusElement.textContent = 'Не удалось завершить сессию. Попробуйте ещё раз.';
        logoutButton.disabled = false;
        return;
    }
    window.location.replace('factory-login.html');
});

const { data: { session }, error } = await supabase.auth.getSession();
if (error || !session) window.location.replace('factory-login.html');
else {
    activeSession = session;
    await loadJobs();
}
