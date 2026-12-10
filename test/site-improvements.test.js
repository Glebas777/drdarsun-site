const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('catalog search handles Russian intent queries, inflections, and small typos', async () => {
    const { matchesCatalogQuery } = await import('../js/catalog-search.mjs');
    const oil = {
        name: 'Подсолнечное масло',
        category: 'Масла',
        description: 'Холодное масло для салатных заправок'
    };

    assert.equal(matchesCatalogQuery(oil, 'подсолнечнае'), true);
    assert.equal(matchesCatalogQuery(oil, 'масло для салатов'), true);
    assert.equal(matchesCatalogQuery(oil, 'абсолютно другой товар'), false);
    assert.equal(matchesCatalogQuery(oil, ''), true);
});

test('catalog preferences round-trip locally and reject malformed stored options', async () => {
    const {
        readCatalogPreferences,
        readLastCatalogSearch,
        readRecentlyViewedProductIds,
        writeCatalogPreferences,
        writeLastCatalogSearch
    } = await import('../js/catalog-preferences.mjs');
    const values = new Map();
    const storage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value)
    };

    writeCatalogPreferences({
        query: 'масло',
        sort: 'price-asc',
        categories: ['Масла', 'Масла'],
        maxPrice: 1800,
        productType: 'oil'
    }, storage);
    assert.deepEqual(readCatalogPreferences(storage), {
        query: 'масло',
        sort: 'price-asc',
        categories: ['Масла'],
        maxPrice: 1800,
        productType: 'oil'
    });

    values.set('drdarsun-catalog-preferences', JSON.stringify({
        query: '<script>',
        sort: 'unexpected',
        categories: [42, 'Масла'],
        maxPrice: -1,
        productType: 'unexpected'
    }));
    assert.deepEqual(readCatalogPreferences(storage), {
        query: '<script>',
        sort: 'default',
        categories: ['Масла'],
        maxPrice: null,
        productType: 'all'
    });

    writeLastCatalogSearch('урбеч к завтраку', storage);
    assert.equal(readLastCatalogSearch(storage), 'урбеч к завтраку');
});

test('recently viewed history ignores malformed storage and accepts only bounded product IDs', async () => {
    const { readRecentlyViewedProductIds } = await import('../js/catalog-preferences.mjs');
    let stored = '{"unexpected":true}';
    const storage = { getItem: () => stored };

    assert.deepEqual(readRecentlyViewedProductIds(storage), []);

    stored = JSON.stringify(['oil-1', 42, null, {}, 'oil-1', ...Array.from({ length: 25 }, (_, index) => `oil-${index + 2}`)]);
    const ids = readRecentlyViewedProductIds(storage);
    assert.deepEqual(ids.slice(0, 2), ['oil-1', '42']);
    assert.equal(ids.length, 20);
});

test('guest favorites stay local, toggle cleanly, and survive account-independent reads', async () => {
    const { getGuestFavoriteIds, toggleGuestFavorite } = await import('../js/guest-favorites.mjs');
    const values = new Map();
    const storage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key)
    };

    assert.equal(toggleGuestFavorite('product-1', storage), true);
    assert.equal(toggleGuestFavorite('product-2', storage), true);
    assert.deepEqual([...getGuestFavoriteIds(storage)], ['product-1', 'product-2']);
    assert.equal(toggleGuestFavorite('product-1', storage), false);
    assert.deepEqual([...getGuestFavoriteIds(storage)], ['product-2']);
});

test('guest favorites can be added from catalog and product cards without forcing sign-in', () => {
    const catalogScript = fs.readFileSync(path.join(root, 'js/catalog.js'), 'utf8');
    const productScript = fs.readFileSync(path.join(root, 'js/product.js'), 'utf8');
    const favoritesScript = fs.readFileSync(path.join(root, 'js/favorites.js'), 'utf8');

    assert.match(catalogScript, /if \(!favoriteUserId \|\| hadGuestFavorite\) toggleGuestFavorite/);
    assert.match(productScript, /if \(!userId \|\| guestFavorites\.has\(productId\)\)/);
    assert.match(favoritesScript, /export async function mergeGuestFavorites/);
    assert.match(favoritesScript, /ignoreDuplicates: true/);
    assert.match(catalogScript, /Локальный список сохранён — попробуйте ещё раз/);
});

test('favorites can be copied, recent views render locally, and previous search is repeatable', () => {
    const catalog = fs.readFileSync(path.join(root, 'catalog.html'), 'utf8');
    const catalogScript = fs.readFileSync(path.join(root, 'js/catalog.js'), 'utf8');
    const profile = fs.readFileSync(path.join(root, 'profile.html'), 'utf8');
    const profileScript = fs.readFileSync(path.join(root, 'js/profile.js'), 'utf8');

    assert.match(profile, /id="copy-favorites-list"/);
    assert.match(profileScript, /navigator\.clipboard\?\.writeText/);
    assert.match(catalog, /id="catalog-recently-viewed"/);
    assert.match(catalogScript, /function renderRecentlyViewed/);
    assert.match(catalogScript, /readLastCatalogSearch/);
    assert.match(catalogScript, /getElementById\('catalog-repeat-search'\)/);
    assert.match(catalogScript, /recordCatalogSearch/);
});

test('cart list copy and catalog shortcuts stay local to the browser', () => {
    const cart = fs.readFileSync(path.join(root, 'cart.html'), 'utf8');
    const cartScript = fs.readFileSync(path.join(root, 'js/cart-page.js'), 'utf8');
    const catalog = fs.readFileSync(path.join(root, 'catalog.html'), 'utf8');
    const catalogScript = fs.readFileSync(path.join(root, 'js/catalog.js'), 'utf8');
    const copyCartHandler = cartScript.match(/async function copyCartList\(\) \{[\s\S]*?\n\}/)?.[0] || '';

    assert.match(cart, /id="cart-copy-list"/);
    assert.match(copyCartHandler, /navigator\.clipboard\?\.writeText/);
    assert.match(copyCartHandler, /Итого:/);
    assert.doesNotMatch(copyCartHandler, /\bfetch\s*\(/);
    assert.match(catalog, /data-catalog-preset="salad"/);
    assert.match(catalog, /data-catalog-preset="breakfast"/);
    assert.match(catalog, /data-catalog-preset="price-1000"/);
    assert.match(catalog, /id="catalog-continue-viewing"/);
    assert.match(catalogScript, /function updateQuickFilterStates/);
    assert.match(catalogScript, /referrer\.pathname\.endsWith\('\/product\.html'\)/);
});

test('catalog autocomplete and no-result corrections are built from available products', async () => {
    const {
        getCatalogQuerySuggestion,
        getCatalogSuggestions,
        matchesCatalogQuery
    } = await import('../js/catalog-search.mjs');
    const products = [
        { id: 'oil', name: 'Подсолнечное масло', category: 'Масла' },
        { id: 'paste', name: 'Миндальная паста', category: 'Урбеч' }
    ];

    assert.deepEqual(getCatalogSuggestions(products, 'миндаль'), [products[1]]);
    assert.deepEqual(getCatalogSuggestions(products, ''), []);

    const suggestion = getCatalogQuerySuggestion(products, 'падсолнечное');
    assert.equal(suggestion, 'Подсолнечное');
    assert.equal(products.some(product => matchesCatalogQuery(product, suggestion)), true);
    assert.equal(getCatalogQuerySuggestion(products, 'совсем неизвестно'), '');
});

test('catalog search dropdown supports accessible combobox/listbox navigation', () => {
    const catalog = fs.readFileSync(path.join(root, 'catalog.html'), 'utf8');
    const catalogScript = fs.readFileSync(path.join(root, 'js/catalog.js'), 'utf8');

    assert.match(catalog, /role="combobox" aria-autocomplete="list" aria-controls="catalog-search-suggestions"/);
    assert.match(catalog, /id="catalog-search-suggestions" role="listbox"/);
    assert.match(catalog, /id="guest-favorites-prompt"/);
    assert.match(catalogScript, /writeCatalogPreferences/);
    assert.match(catalogScript, /mergeGuestFavorites/);
    assert.match(catalogScript, /event\.key === 'ArrowDown'/);
    assert.match(catalogScript, /event\.key === 'ArrowUp'/);
    assert.match(catalogScript, /event\.key === 'Escape'/);
    assert.match(catalogScript, /aria-activedescendant/);
});

test('catalog UI compares at most three products and shows delivery caveats on product pages', () => {
    const catalogScript = fs.readFileSync(path.join(root, 'js/catalog.js'), 'utf8');
    const productPage = fs.readFileSync(path.join(root, 'product.html'), 'utf8');
    const productScript = fs.readFileSync(path.join(root, 'js/product.js'), 'utf8');

    assert.match(catalogScript, /maximumComparisonProducts = 3/);
    assert.match(catalogScript, /function renderProducts\(\) \{[\s\S]*?\n\}\n\nfunction renderComparison\(\)/);
    assert.match(catalogScript, /Срок хранения/);
    assert.match(productPage, /Фактические остатки на сайте не отображаются/);
    assert.match(productPage, /Новые заказы и оплата временно недоступны/);
    assert.match(productScript, /Number\.isSafeInteger\(shelfLifeMonths\) && shelfLifeMonths > 0/);
});

test('repeat-order flow rechecks live products before adding current prices to cart', () => {
    const profileScript = fs.readFileSync(path.join(root, 'js/profile.js'), 'utf8');
    const cartScript = fs.readFileSync(path.join(root, 'js/cart.js'), 'utf8');

    assert.match(profileScript, /from\('products'\)[\s\S]*?\.in\('id', productIds\)/);
    assert.match(profileScript, /Добавлены позиции из каталога/);
    assert.match(cartScript, /export async function addItemsToCart/);
    assert.match(cartScript, /Заказ не оформлен/);
});

test('cart sync uses authenticated account storage and refreshes item data from the catalog', () => {
    const cartScript = fs.readFileSync(path.join(root, 'js/cart.js'), 'utf8');
    const cartPage = fs.readFileSync(path.join(root, 'js/cart-page.js'), 'utf8');

    assert.match(cartScript, /export async function initializeCartSync/);
    assert.match(cartScript, /from\('user_carts'\)[\s\S]*?\.eq\('user_id', userId\)/);
    assert.match(cartScript, /from\('products'\)[\s\S]*?\.in\('id', productIds\)/);
    assert.match(cartScript, /export async function persistCartToAccount/);
    assert.match(cartPage, /await Promise\.all\(\[verifyCartFulfillment\(\), loadOrderOptions\(\)\]\)/);
});

test('product pages show verified product-specific ingredients and storage fields when provided', () => {
    const productPage = fs.readFileSync(path.join(root, 'product.html'), 'utf8');
    const productScript = fs.readFileSync(path.join(root, 'js/product.js'), 'utf8');
    const cartScript = fs.readFileSync(path.join(root, 'js/cart.js'), 'utf8');

    for (const id of ['spec-ingredients', 'spec-allergens', 'spec-storage', 'spec-storage-opened']) {
        assert.match(productPage, new RegExp(`id="${id}"`));
    }
    assert.match(productScript, /product\.ingredients/);
    assert.match(productScript, /product\.storage_after_opening/);
    assert.doesNotMatch(cartScript, /cartButton\.textContent/);
});

test('order history presents customer-readable progress rather than raw status codes', () => {
    const profileScript = fs.readFileSync(path.join(root, 'js/profile.js'), 'utf8');
    const baseStyles = fs.readFileSync(path.join(root, 'css/base.css'), 'utf8');

    assert.match(profileScript, /Ожидает подтверждения/);
    assert.match(profileScript, /Курьер назначен/);
    assert.match(profileScript, /createOrderProgress\(orderStatus\.stage, orderStatus\.cancelled\)/);
    assert.match(baseStyles, /:focus-visible[\s\S]*?outline: 3px solid var\(--accent-green\)/);
});

test('perishable products are labeled in the store and verified against live catalog data in the cart', () => {
    const catalogScript = fs.readFileSync(path.join(root, 'js/catalog.js'), 'utf8');
    const productScript = fs.readFileSync(path.join(root, 'js/product.js'), 'utf8');
    const cartScript = fs.readFileSync(path.join(root, 'js/cart-page.js'), 'utf8');
    const orderApi = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
    const adminApi = fs.readFileSync(path.join(root, 'telegram-integration.js'), 'utf8');

    assert.match(catalogScript, /Скоропортящийся · под заказ/);
    assert.match(productScript, /Скоропортящийся продукт: изготовим после оформления заказа/);
    assert.match(cartScript, /select\('id,is_perishable,made_to_order,shelf_life_months'\)/);
    assert.match(cartScript, /обычные товары из этой корзины отправим вместе с ними/i);
    assert.match(orderApi, /select: 'id,name,price,is_perishable,made_to_order,shelf_life_months'/);
    assert.match(orderApi, /getProductFulfillment\(product\)/);
    assert.match(adminApi, /order\.items\.filter\(isMadeToOrderItem\)/);
});

test('recipe kitchen, flavor map, and production story are wired to accessible controls', () => {
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const kitchen = fs.readFileSync(path.join(root, 'js/kitchen-mode.js'), 'utf8');
    const encyclopedia = fs.readFileSync(path.join(root, 'oil-catalog.html'), 'utf8');
    const flavorScript = fs.readFileSync(path.join(root, 'js/oil-catalog.js'), 'utf8');
    const production = fs.readFileSync(path.join(root, 'production.html'), 'utf8');
    const storyScript = fs.readFileSync(path.join(root, 'js/production-story.js'), 'utf8');

    assert.match(home, /role="dialog" aria-modal="true" aria-labelledby="kitchen-recipe-title"/);
    assert.match(kitchen, /Запустить таймер/);
    assert.match(kitchen, /renderIngredients/);
    assert.match(encyclopedia, /data-oil-flavor="green"/);
    assert.match(flavorScript, /aria-pressed/);
    assert.match(production, /data-production-route="urbech"/);
    assert.match(storyScript, /Этап/);
});

test('homepage keeps interactive stories, games, and step-by-step recipes active', () => {
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const activeHome = home.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gu, '');

    assert.match(activeHome, /data-kitchen-open="beet-salad"/);
    assert.match(activeHome, /data-kitchen-open="urbech-fruit"/);
    assert.match(activeHome, /data-kitchen-open="hummus-dip"/);
    assert.match(activeHome, /js\/kitchen-mode\.js/);
    assert.match(activeHome, /data-seed-cartoon/);
    assert.match(activeHome, /data-holiday-comic/);
    assert.match(activeHome, /catch-game-modal/);
    assert.match(activeHome, /home-holiday-picker/);
    assert.match(activeHome, /catch-seeds-game/);
    assert.match(activeHome, /seed-cartoon\.js/);
    assert.match(activeHome, /new-year-comic\.js/);
    assert.match(activeHome, /new-year-menu-picker\.js/);
});

test('avatar crop keeps the full photo covered and clamps drags to the crop boundary', async () => {
    const { calculateAvatarCrop } = await import('../js/avatar-crop.mjs');
    const portrait = calculateAvatarCrop(400, 800, 300, 1);
    assert.equal(portrait.width, 300);
    assert.equal(portrait.height, 600);
    assert.equal(portrait.left, 0);
    assert.equal(portrait.top, -150);

    const zoomedAndDragged = calculateAvatarCrop(800, 400, 300, 2, 1000, -1000);
    assert.equal(zoomedAndDragged.left, 0);
    assert.equal(zoomedAndDragged.top, -300);
    assert.throws(() => calculateAvatarCrop(0, 400, 300), RangeError);
});

test('assistant provides message actions, cancellable replies, and press-and-hold speech input', () => {
    const assistant = fs.readFileSync(path.join(root, 'js/site-assistant.js'), 'utf8');
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const catalog = fs.readFileSync(path.join(root, 'catalog.html'), 'utf8');
    const server = fs.readFileSync(path.join(root, 'index.js'), 'utf8');

    for (const action of ['copy', 'share', 'edit', 'continue']) {
        assert.match(assistant, new RegExp(`['"]${action}['"]`));
    }
    assert.match(assistant, /navigator\.clipboard/);
    assert.match(assistant, /navigator\.share/);
    assert.match(assistant, /request\.controller\.abort\(\)/);
    assert.match(assistant, /addEventListener\('pointerdown', startVoice\)/);
    assert.match(assistant, /addEventListener\('pointerup', stopVoice\)/);
    assert.match(assistant, /const maxAttempts = 4/);
    assert.match(assistant, /Math\.min\(8000, Math\.max\(1000, retryAfter \* 1000\)\)/);
    assert.match(assistant, /Math\.min\(8000, 2500 \* \(2 \*\* attempt\)\)/);
    assert.match(assistant, /response\.status >= 500/);
    assert.match(assistant, /Сервис помощника временно недоступен/);
    assert.match(assistant, /Сервис помощника не ответил/);
    assert.match(assistant, /await addTypedAssistantReply/);
    assert.match(assistant, /className = 'assistant-reply-cursor'/);
    assert.match(assistant, /createAssistantProductList/);
    assert.match(assistant, /addToCart/);
    assert.match(assistant, /sendProductComparison/);
    assert.match(assistant, /if \(!text \|\| busy \|\| text\.length > 1200\) return/);
    assert.match(home, /data-assistant-stop/);
    assert.match(catalog, /data-assistant-stop/);
    assert.match(server, /res\.on\('close', abortOnDisconnect\)/);
    assert.match(server, /buildAssistantProductCards\(productList, catalogContext\.details, message\)/);
    assert.match(server, /products: productCards/);
});

test('voice input previews a cleaned transcript and reports network failures with practical advice', () => {
    const assistant = fs.readFileSync(path.join(root, 'js/site-assistant.js'), 'utf8');
    const auth = fs.readFileSync(path.join(root, 'js/auth.js'), 'utf8');
    const confirmation = fs.readFileSync(path.join(root, 'auth/confirm.html'), 'utf8');
    const login = fs.readFileSync(path.join(root, 'login.html'), 'utf8');
    const registration = fs.readFileSync(path.join(root, 'register.html'), 'utf8');

    assert.match(assistant, /recognition\.interimResults = true/);
    assert.match(assistant, /recognition\.continuous = true/);
    assert.match(assistant, /new MediaRecorder/);
    assert.match(assistant, /siteAssistantApi}\/transcribe/);
    assert.match(assistant, /function renderVoiceDraft\(\)/);
    assert.match(assistant, /normalizeRecognizedSpeech/);
    assert.match(assistant, /voiceFinalSegmentKeys/);
    assert.match(assistant, /if \(busy \|\| voiceHeld \|\| recognitionActive\) return/);
    assert.match(assistant, /if \(!recognitionActive\) return/);
    assert.match(assistant, /failed to fetch\|networkerror\|load failed/i);
    assert.match(auth, /если включён VPN или прокси/);
    assert.match(auth, /connectionHelp\.open = true/);
    assert.match(confirmation, /networkError[\s\S]*connection-help/);
    assert.match(login, /auth-connection-help/);
    assert.match(registration, /auth-connection-help/);
});

test('auth background videos load sequentially and pause for hidden tabs or reduced motion', () => {
    const backgroundScript = fs.readFileSync(path.join(root, 'js/auth-background.js'), 'utf8');

    for (const pageName of ['login.html', 'register.html']) {
        const page = fs.readFileSync(path.join(root, pageName), 'utf8');
        assert.match(page, /data-video-src="assets\/videos\/кадр1\.mp4" preload="none"/);
        assert.doesNotMatch(page, /<video[^>]+\s(?:src|autoplay)=/);
        assert.match(page, /js\/auth-background\.js\?v=auth-background-1/);
        assert.doesNotMatch(page, /setInterval\(\(\) => \{\s*videos\[currentIndex\]/);
    }

    assert.match(backgroundScript, /video\.src = video\.dataset\.videoSrc/);
    assert.match(backgroundScript, /activeVideo\.removeAttribute\('src'\)/);
    assert.match(backgroundScript, /document\.addEventListener\('visibilitychange'/);
    assert.match(backgroundScript, /motionPreference\.matches/);
});

test('PWA, catalog voice and recommendations, profile export, and courier routes are wired', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
    const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
    const catalog = fs.readFileSync(path.join(root, 'catalog.html'), 'utf8');
    const catalogScript = fs.readFileSync(path.join(root, 'js/catalog.js'), 'utf8');
    const catalogPreferences = fs.readFileSync(path.join(root, 'js/catalog-preferences.mjs'), 'utf8');
    const profile = fs.readFileSync(path.join(root, 'profile.html'), 'utf8');
    const profileScript = fs.readFileSync(path.join(root, 'js/profile.js'), 'utf8');
    const courierScript = fs.readFileSync(path.join(root, 'js/courier.js'), 'utf8');

    assert.equal(manifest.display, 'standalone');
    assert.match(sw, /caches\.open/);
    assert.match(catalog, /catalog-search-voice/);
    assert.match(catalog, /catalog-recommendations/);
    assert.match(catalogScript, /SpeechRecognition/);
    assert.match(catalogScript, /readRecentlyViewedProductIds/);
    assert.match(catalogPreferences, /drdarsun-viewed-products/);
    assert.match(profile, /export-orders-csv/);
    assert.match(profileScript, /text\/csv/);
    assert.match(courierScript, /yandex\.ru\/maps/);
});

test('profile and password changes report network failures and prevent duplicate submissions', () => {
    const profile = fs.readFileSync(path.join(root, 'js/profile.js'), 'utf8');
    const auth = fs.readFileSync(path.join(root, 'js/auth.js'), 'utf8');

    assert.match(profile, /settings-form[\s\S]*?Не удалось обновить имя:[\s\S]*?submitButton\.disabled = false/);
    assert.match(profile, /password-form[\s\S]*?Не удалось изменить пароль:[\s\S]*?submitButton\.disabled = false/);
    assert.match(auth, /retryTransientAuthRequest/);
    assert.match(auth, /Number\(error\?\.status\) >= 500/);
    assert.match(auth, /Сервис входа временно недоступен/);
});

test('email-code login is reachable, does not create accounts, and handles MFA on registration pages', () => {
    const auth = fs.readFileSync(path.join(root, 'js/auth.js'), 'utf8');
    const login = fs.readFileSync(path.join(root, 'login.html'), 'utf8');

    assert.match(login, /id="login-with-code"/);
    assert.match(login, /id="otp-resend"/);
    assert.match(auth, /signInWithOtp\(\{[\s\S]*?shouldCreateUser: false/);
    assert.match(auth, /verifyOtp\(\{[\s\S]*?type: 'email'/);
    assert.match(auth, /if \(!mfaForm\)[\s\S]*?loginUrl\.searchParams\.set\('mfa', 'required'\)/);
});

test('VPN reputation checks are removed from API and authentication requests', () => {
    const server = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
    const statusLoader = fs.readFileSync(path.join(root, 'js/site-status.js'), 'utf8');
    const client = fs.readFileSync(path.join(root, 'js/supabase-client.js'), 'utf8');

    assert.doesNotMatch(server, /vpnAccessGuard|createAnonymousIpLookup|MAXMIND_ANONYMOUS_IP_DATABASE_PATH/);
    assert.match(server, /app\.get\('\/api\/access-status', \(_req, res\) => \{\s*res\.json\(\{ allowed: true \}\)/);
    assert.doesNotMatch(statusLoader, /connection-guard|monitoredHosts|recordConnectionFailure|window\.fetch\s*=/);
    assert.doesNotMatch(statusLoader, /access-guard\.js/);
    assert.doesNotMatch(client, /ACCESS_URL|assertSiteAccess|fetchAfterAccessCheck/);
    assert.equal(fs.existsSync(path.join(root, 'vpn-access.js')), false);
    assert.equal(fs.existsSync(path.join(root, 'js/access-guard.js')), false);
});

test('site pages do not load a VPN access gate', () => {
    const findHtmlFiles = directory => fs.readdirSync(directory, { withFileTypes: true })
        .flatMap(entry => {
            const entryPath = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                return ['node_modules', '.git', 'email-templates'].includes(entry.name)
                    ? []
                    : findHtmlFiles(entryPath);
            }
            return entry.isFile() && entry.name.endsWith('.html') ? [entryPath] : [];
        });

    const vpnGatedPages = findHtmlFiles(root)
        .filter(file => /access-guard\.js/.test(fs.readFileSync(file, 'utf8')))
        .map(file => path.relative(root, file));

    assert.deepEqual(vpnGatedPages, []);
});

test('Telegram state migration is additive and restricts bot state to the server role', () => {
    const migration = fs.readFileSync(path.join(root, 'database/telegram-bot-command-state.sql'), 'utf8');

    assert.match(migration, /create table if not exists public\.telegram_bot_states/);
    assert.match(migration, /create table if not exists public\.telegram_webhook_updates/);
    assert.match(migration, /create or replace function public\.claim_telegram_webhook_update/);
    assert.match(migration, /grant execute on function public\.claim_telegram_webhook_update\(text, bigint\) to service_role/);
    assert.match(migration, /revoke all on public\.telegram_bot_states, public\.telegram_webhook_updates\s+from public, anon, authenticated/);
    assert.doesNotMatch(migration, /\bdrop table\b|\btruncate\b|\bdelete from\b/i);
});

test('homepage represents all product families and restores its animated characters', () => {
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const hero = fs.readFileSync(path.join(root, 'js/home-hero.js'), 'utf8');
    const styles = fs.readFileSync(path.join(root, 'css/storefront.css'), 'utf8');
    const activeHome = home.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gu, '');

    assert.match(activeHome, /Вкус начинается с заботы\./);
    assert.match(activeHome, /Масла, урбеч, хумус, растительные напитки и другие продукты/);
    assert.match(activeHome, /data-oil-globe/);
    assert.match(activeHome, /hero-character--darsun/);
    assert.match(activeHome, /hero-character--sunflower/);
    assert.match(activeHome, /new-year-site-strip/);
    assert.match(activeHome, /seed-cartoon/);
    assert.match(activeHome, /holiday-comic/);
    assert.match(activeHome, /data-hero-headline/);
    assert.match(hero, /const headlines = \[/);
    assert.match(hero, /Новые вкусы каждый день\./);
    assert.match(hero, /prefers-reduced-motion/);
    assert.match(hero, /function drawContinent/);
    assert.match(hero, /function findVisibleHemisphereRuns/);
    assert.doesNotMatch(hero, /drawDroplet|droplets/);
    assert.match(hero, /requestAnimationFrame\(animate\)/);
    assert.match(hero, /frameInterval = width < 560 \? 1000 \/ 20 : 1000 \/ 24/);
    assert.match(hero, /width < 560 \? 1 : 1\.25/);
    assert.match(activeHome, /home-hero\.js\?v=winter-vibe-1/);
    assert.doesNotMatch(activeHome, /video-section-shell|id="hero-video"|data-video-seed/);
    assert.match(styles, /hero-globe canvas[\s\S]*?opacity: \.26/);
    assert.match(styles, /\.home-page \.hero-globe \{[\s\S]*?width: min\(70vw, 900px\)[\s\S]*?rotateX\(17deg\) rotateY\(-16deg\)/);
    assert.match(activeHome, /hero-globe hero-globe--background/);
    assert.match(hero, /const radius = Math\.min\(width, height\) \* 0\.42/);
    assert.match(hero, /Math\.ceil\(Math\.max\(Math\.abs\(nextLongitude - longitude\), Math\.abs\(nextLatitude - latitude\)\) \/ 5\)/);
    assert.match(hero, /IntersectionObserver/);
    assert.match(hero, /document\.hidden/);
});

test('mobile hero stacks its characters and checkout notices stay contextual and in flow', () => {
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const catalog = fs.readFileSync(path.join(root, 'catalog.html'), 'utf8');
    const noticeScript = fs.readFileSync(path.join(root, 'js/temporary-payment-notice.js'), 'utf8');
    const noticeStyles = fs.readFileSync(path.join(root, 'css/temporary-payment-notice.css'), 'utf8');
    const sharedStyles = fs.readFileSync(path.join(root, 'css/base.css'), 'utf8');
    const catalogStyles = fs.readFileSync(path.join(root, 'css/catalog-premium.css'), 'utf8');
    const styles = fs.readFileSync(path.join(root, 'css/storefront.css'), 'utf8');
    const activeHome = home.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gu, '');

    assert.match(activeHome, /storefront\.css\?v=winter-vibe-1/);
    assert.match(styles, /@media \(max-width: 850px\)[\s\S]*?\.home-page \.hero__inner \{\s*grid-template-columns: minmax\(0, 1fr\)/);
    assert.match(styles, /\.home-page \.hero__image \{\s*grid-row: 1;/);
    assert.match(styles, /\.home-page \.hero__content \{\s*grid-row: 2;/);
    assert.match(activeHome, /hero-scene|hero-character/);
    assert.match(styles, /@media \(max-width: 600px\)[\s\S]*?\.home-page \.hero-globe \{\s*top: 73%/);
    assert.match(styles, /\.home-page \.music-player \{\s*display: none;/);
    assert.match(sharedStyles, /body\.home-page\.has-music-player \{ padding-bottom: 0; \}/);
    assert.match(noticeScript, /const purchasePages = new Set/);
    assert.match(noticeScript, /if \(purchasePages\.has\(window\.location\.pathname\)\)/);
    assert.match(noticeScript, /header\.after\(notice, reopenButton\)/);
    assert.match(noticeStyles, /\.payment-notice \{\s*position: relative/);
    assert.match(noticeStyles, /@media \(max-width: 768px\)[\s\S]*?\.payment-notice \{[^}]*z-index: auto;/);
    assert.match(noticeStyles, /\.payment-notice__reopen \{\s*position: relative/);
    assert.doesNotMatch(noticeStyles, /\.payment-notice__reopen \{\s*position: fixed/);
    assert.match(sharedStyles, /\.filters-backdrop \{ position: fixed; z-index: 1000;/);
    assert.match(sharedStyles, /\.filters-sidebar \{ z-index: 1001; \}/);
    assert.match(catalogStyles, /@media \(max-width: 768px\)[\s\S]*?\.filters-open \.catalog-main > \.catalog-toolbar \{\s*position: relative;\s*z-index: 0;/);
    assert.match(catalog, /<div class="catalog-layout">[\s\S]*?<div class="filters-backdrop" id="filters-backdrop"><\/div>\s*<\/div>/);
    assert.doesNotMatch(noticeScript, /'\/index\.html'/);
});

test('mobile catalog category tabs stay swipeable without showing a scrollbar', () => {
    const styles = fs.readFileSync(path.join(root, 'css/catalog-premium.css'), 'utf8');

    assert.match(styles, /@media \(max-width: 768px\)[\s\S]*?\.catalog-type-tabs \{ scrollbar-width: none; \}/);
    assert.match(styles, /\.catalog-type-tabs::\-webkit-scrollbar \{ display: none; \}/);
});

test('catalog intro links stay legible on the dark brand background', () => {
    const styles = fs.readFileSync(path.join(root, 'css/storefront.css'), 'utf8');

    assert.match(styles, /\.catalog-page \.catalog-intro__guide \{[^}]*background: rgba\(255, 249, 232, \.1\);[^}]*color: #fff9e8;/);
    assert.match(styles, /\.catalog-page \.catalog-intro__guide:hover \{[^}]*background: #e2c76f;[^}]*color: #193522;/);
});

test('homepage globe and character animations are bounded and respect reduced motion', () => {
    const styles = fs.readFileSync(path.join(root, 'css/base.css'), 'utf8');
    const storefrontStyles = fs.readFileSync(path.join(root, 'css/storefront.css'), 'utf8');
    const hero = fs.readFileSync(path.join(root, 'js/home-hero.js'), 'utf8');
    const main = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');

    assert.match(hero, /frameInterval = width < 560 \? 1000 \/ 20 : 1000 \/ 24/);
    assert.match(hero, /if \(!isVisible \|\| document\.hidden \|\| reducedMotion\.matches\) return/);
    assert.match(hero, /cancelAnimationFrame\(animationFrame\)/);
    assert.match(storefrontStyles, /\.home-page \.hero-character \{[\s\S]*?animation: character-idle/);
    assert.match(storefrontStyles, /@keyframes character-idle/);
    assert.match(styles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.home-page \.hero-character \{ animation: none !important; \}/);
    assert.match(styles, /\.new-year-character \{ animation-duration: 3\.6s !important; animation-iteration-count: infinite !important;/);
    assert.match(styles, /\.new-year-site-strip:not\(\.is-in-view\)[\s\S]*?animation-play-state: paused/);
    assert.match(main, /holidayAnimationObserver[\s\S]*?classList\.toggle\('is-in-view', isIntersecting\)/);
    assert.match(storefrontStyles, /@keyframes home-snowfall/);
    assert.match(storefrontStyles, /@keyframes hero-caret/);
});

test('product gallery images stay inside the responsive product column', () => {
    const styles = fs.readFileSync(path.join(root, 'css/product.css'), 'utf8');

    assert.match(styles, /\.main-image \{[\s\S]*?width: 100%;[\s\S]*?min-width: 0;/);
    assert.match(styles, /\.main-image img \{[\s\S]*?max-width: 100%;/);
});
