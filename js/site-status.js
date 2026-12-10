const STATUS_URL = 'https://drdarsun-site-main.layero.app/api/site-status';
const MAINTENANCE_URL = 'maintenance.html';
const SITE_STATUS_CHECK_INTERVAL_MS = 60_000;
const siteStatusScriptUrl = document.currentScript?.src || window.location.href;

const footer = document.querySelector('.footer');
if (footer && !document.getElementById('visitor-counter-count')) {
    const counter = document.createElement('section');
    counter.className = 'visitor-counter';
    counter.setAttribute('aria-labelledby', 'visitor-counter-title');
    counter.innerHTML = `
        <div class="container visitor-counter__inner">
            <div class="visitor-counter__copy">
                <span class="visitor-counter__icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><path d="M16 20v-1.6a3.4 3.4 0 0 0-3.4-3.4H6.4A3.4 3.4 0 0 0 3 18.4V20"/><circle cx="9.5" cy="7" r="3.5"/><path d="M17 11a3.5 3.5 0 1 0-1.4-6.7M21 20v-1.6a3.4 3.4 0 0 0-2.5-3.3"/></svg>
                </span>
                <div>
                    <h2 id="visitor-counter-title">Посетители сегодня</h2>
                    <p data-visitor-counter-status aria-live="polite">Загружаем счётчик…</p>
                </div>
            </div>
            <div class="visitor-counter__reading">
                <span id="visitor-counter-count" class="visitor-counter__value" aria-live="polite" aria-atomic="true">—</span>
                <button class="visitor-counter__refresh" type="button" data-visitor-counter-refresh aria-label="Обновить счётчик" title="Обновить счётчик">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M19.2 12a7.2 7.2 0 1 1-2-5L20 12"/></svg>
                    <span>Обновить</span>
                </button>
            </div>
        </div>`;
    footer.before(counter);
}

import(new URL('visitor-counter.js?v=visitor-roll-6', siteStatusScriptUrl).href).catch(error => {
    console.error('Visitor counter could not be loaded:', error);
});

import(new URL('site-toasts.js?v=site-auth-2', document.currentScript.src).href).catch(error => {
    console.error('Site notifications could not be loaded:', error);
});

if (!document.querySelector('[data-global-music-player]')) {
    const playerScript = document.createElement('script');
    playerScript.src = new URL('music-player.js?v=music-premium-1', document.currentScript.src).href;
    playerScript.dataset.globalMusicPlayer = 'true';
    document.body.appendChild(playerScript);
}

if (!document.querySelector('[data-floating-controls]')) {
    const controlsScript = document.createElement('script');
    controlsScript.src = new URL('floating-controls.js?v=svg-controls-1', document.currentScript.src).href;
    controlsScript.dataset.floatingControls = 'true';
    document.body.appendChild(controlsScript);
}

let siteStatusCheck;
async function checkSiteStatus() {
    if (!['drdarsun.ru', 'www.drdarsun.ru'].includes(window.location.hostname)) return;
    if (siteStatusCheck) return siteStatusCheck;
    siteStatusCheck = (async () => {
    try {
        const response = await fetch(STATUS_URL, {
            cache: 'no-store',
            signal: AbortSignal.timeout(10_000)
        });
        if (!response.ok) return;
        const result = await response.json();
        const onMaintenancePage = window.location.pathname.endsWith('/maintenance.html');
        if (result.maintenance === true && !onMaintenancePage) {
            window.location.replace(MAINTENANCE_URL);
        } else if (result.maintenance !== true && onMaintenancePage) {
            window.location.replace('/');
        }
    } catch (error) {
        console.warn('Site maintenance status check failed:', error.message);
    }
    })().finally(() => {
        siteStatusCheck = null;
    });
    return siteStatusCheck;
}

checkSiteStatus();
window.setInterval(() => {
    if (!document.hidden) checkSiteStatus();
}, SITE_STATUS_CHECK_INTERVAL_MS);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkSiteStatus();
});
window.addEventListener('pageshow', event => {
    if (event.persisted) checkSiteStatus();
});
