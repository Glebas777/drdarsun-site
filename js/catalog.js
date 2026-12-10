import { supabase } from './supabase-client.js?v=site-auth-2';
import { addToCart, getFulfillmentFlags, updateCartCount } from './cart.js?v=cart-sync-1';
import { getFavoriteIds, mergeGuestFavorites, toggleFavorite } from './favorites.js';
import { getGuestFavoriteIds, toggleGuestFavorite } from './guest-favorites.mjs';
import { SAMPLE_PRODUCTS } from './catalog-demo-products.js';
import {
    readCatalogPreferences,
    readLastCatalogSearch,
    readRecentlyViewedProductIds,
    writeCatalogPreferences,
    writeLastCatalogSearch
} from './catalog-preferences.mjs';
import {
    getCatalogQuerySuggestion,
    getCatalogSuggestions,
    matchesCatalogQuery
} from './catalog-search.mjs';

const grid = document.getElementById('product-grid');
const filtersSidebar = document.getElementById('filters-sidebar');
const filtersMobileBtn = document.getElementById('filters-mobile-btn');
const filtersClose = document.getElementById('filters-close');
const filtersBackdrop = document.getElementById('filters-backdrop');
const filterReset = document.getElementById('filter-reset');
const categoryFilters = document.getElementById('category-filters');
const priceRange = document.getElementById('price-range');
const priceValue = document.getElementById('price-value');
const sortSelect = document.getElementById('sort-select');
const searchInput = document.getElementById('catalog-search');
const searchSuggestions = document.getElementById('catalog-search-suggestions');
const searchVoice = document.getElementById('catalog-search-voice');
const repeatSearchButton = document.getElementById('catalog-repeat-search');
const guestFavoritePrompt = document.getElementById('guest-favorites-prompt');
const guestFavoritePromptText = document.getElementById('guest-favorites-prompt-text');
const guestFavoriteImportButton = document.getElementById('guest-favorites-import');
const resultCount = document.getElementById('catalog-result-count');
const demoNotice = document.getElementById('catalog-demo-notice');
const recommendations = document.getElementById('catalog-recommendations');
const recommendationsList = document.getElementById('catalog-recommendations-list');
const recentlyViewed = document.getElementById('catalog-recently-viewed');
const recentlyViewedList = document.getElementById('catalog-recently-viewed-list');
const continueViewing = document.getElementById('catalog-continue-viewing');
const comparisonPanel = document.getElementById('catalog-comparison');
const comparisonTable = document.getElementById('catalog-comparison-table');
const comparisonCount = document.getElementById('catalog-comparison-count');
const productTypeButtons = [...document.querySelectorAll('[data-product-type]')];
const quickFilterButtons = [...document.querySelectorAll('[data-catalog-preset]')];
const favoriteIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg>';

let allProducts = [];
let filteredProducts = [];
let favoriteUserId = null;
let favoriteIds = new Set();
let accountFavoriteIds = new Set();
const comparisonProducts = new Map();
const maximumComparisonProducts = 3;
let activeSearchSuggestion = -1;
const allowedProductTypes = new Set(['all', 'oil', 'urbech', 'hummus', 'milk', 'other']);
const savedCatalogPreferences = readCatalogPreferences();
let lastCatalogSearch = readLastCatalogSearch();
const routeProductType = new URLSearchParams(window.location.search).get('type');
const hasRouteProductType = allowedProductTypes.has(routeProductType);
let selectedProductType = hasRouteProductType
    ? routeProductType
    : savedCatalogPreferences?.productType || 'all';

function setFiltersOpen(open) {
    filtersSidebar?.classList.toggle('active', open);
    filtersBackdrop?.classList.toggle('active', open);
    document.body.classList.toggle('filters-open', open);
    filtersMobileBtn?.setAttribute('aria-expanded', String(open));
}

filtersMobileBtn?.addEventListener('click', () => setFiltersOpen(true));
filtersClose?.addEventListener('click', () => setFiltersOpen(false));
filtersBackdrop?.addEventListener('click', () => setFiltersOpen(false));
filterReset?.addEventListener('click', resetFilters);
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setFiltersOpen(false);
});

function getSelectedCategories() {
    const selected = Array.from(document.querySelectorAll('.filter-category:checked')).map(input => input.value);
    return selected.includes('all') ? [] : selected;
}

function saveCatalogState() {
    writeCatalogPreferences({
        query: searchInput?.value || '',
        sort: sortSelect?.value || 'default',
        categories: getSelectedCategories(),
        maxPrice: Number(priceRange?.value),
        productType: selectedProductType
    });
}

function updateProductTypeInUrl() {
    const params = new URLSearchParams(window.location.search);
    if (selectedProductType === 'all') params.delete('type');
    else params.set('type', selectedProductType);
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
}

function clearCategorySelection() {
    document.querySelectorAll('.filter-category').forEach(input => {
        input.checked = input.value === 'all';
    });
}

function updateQuickFilterStates() {
    const query = searchInput?.value.trim().toLocaleLowerCase('ru-RU') || '';
    const categoryIsAll = getSelectedCategories().length === 0;
    quickFilterButtons.forEach(button => {
        const preset = button.dataset.catalogPreset;
        const pressed = categoryIsAll && selectedProductType === 'all' && (
            preset === 'salad' && query === 'для салата' ||
            preset === 'breakfast' && query === 'для завтрака' ||
            preset === 'price-1000' && !query && Number(priceRange?.value) <= 1000
        );
        button.setAttribute('aria-pressed', String(pressed));
    });
}

function recordCatalogSearch(query) {
    const normalized = String(query || '').trim();
    if (!normalized) return;
    writeLastCatalogSearch(normalized);
    lastCatalogSearch = normalized;
    if (repeatSearchButton) repeatSearchButton.hidden = true;
}

function getProductType(product) {
    const text = `${product.category || ''} ${product.name || ''}`.toLocaleLowerCase('ru-RU');
    if (/(хумус|hummus|нутовая паста)/i.test(text)) return 'hummus';
    if (/(урбеч|urbech|паста из семян)/i.test(text)) return 'urbech';
    if (/(растительн.{0,10}молок|plant.?milk|растительный напиток)/i.test(text)) return 'milk';
    if (/(масл|oil)/i.test(text)) return 'oil';
    return 'other';
}

function applyFilters() {
    const selectedCategories = getSelectedCategories();
    const maxPrice = Number(priceRange?.value ?? Number.MAX_SAFE_INTEGER);
    const query = searchInput?.value.trim().toLocaleLowerCase('ru-RU') ?? '';
    const sort = sortSelect?.value ?? 'default';

    filteredProducts = allProducts.filter((product) => {
        const category = String(product.category ?? '').trim();
        const matchesCategory = selectedCategories.length === 0 || selectedCategories.includes(category);
        const matchesType = selectedProductType === 'all' || getProductType(product) === selectedProductType;
        const matchesPrice = Number(product.price) <= maxPrice;
        return matchesCategory && matchesType && matchesPrice && matchesCatalogQuery(product, query);
    });

    if (sort === 'price-asc') filteredProducts.sort((a, b) => Number(a.price) - Number(b.price));
    if (sort === 'price-desc') filteredProducts.sort((a, b) => Number(b.price) - Number(a.price));
    if (sort === 'name-asc') filteredProducts.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru'));
    renderProducts();
    renderSearchSuggestions();
    saveCatalogState();
    if (repeatSearchButton) repeatSearchButton.hidden = !lastCatalogSearch ||
        lastCatalogSearch.toLocaleLowerCase('ru-RU') === (searchInput?.value.trim() || '').toLocaleLowerCase('ru-RU');
    updateQuickFilterStates();
}

repeatSearchButton?.addEventListener('click', () => {
    if (!searchInput || !lastCatalogSearch) return;
    searchInput.value = lastCatalogSearch;
    applyFilters();
    searchInput.focus();
});

quickFilterButtons.forEach(button => {
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
        const preset = button.dataset.catalogPreset;
        if (searchInput) {
            searchInput.value = preset === 'salad'
                ? 'для салата'
                : preset === 'breakfast'
                    ? 'для завтрака'
                    : '';
        }
        clearCategorySelection();
        selectedProductType = 'all';
        productTypeButtons.forEach(option => {
            option.setAttribute('aria-pressed', String(option.dataset.productType === 'all'));
        });
        updateProductTypeInUrl();
        if (priceRange) {
            priceRange.value = preset === 'price-1000'
                ? String(Math.min(Number(priceRange.max), Math.max(Number(priceRange.min), 1000)))
                : priceRange.max;
        }
        if (priceValue && priceRange) {
            priceValue.textContent = `${new Intl.NumberFormat('ru-RU').format(Number(priceRange.value))} ₽`;
        }
        if (preset === 'salad' || preset === 'breakfast') recordCatalogSearch(searchInput?.value);
        applyFilters();
        searchInput?.focus();
    });
});

function closeSearchSuggestions() {
    if (!searchSuggestions || !searchInput) return;
    searchSuggestions.hidden = true;
    searchSuggestions.replaceChildren();
    searchInput.setAttribute('aria-expanded', 'false');
    searchInput.removeAttribute('aria-activedescendant');
    activeSearchSuggestion = -1;
}

function chooseSearchSuggestion(product) {
    if (!searchInput || !product?.name) return;
    searchInput.value = product.name;
    recordCatalogSearch(product.name);
    closeSearchSuggestions();
    applyFilters();
    searchInput.focus();
}

function renderSearchSuggestions() {
    if (!searchInput || !searchSuggestions) return;
    const query = searchInput.value.trim();
    const selectedCategories = getSelectedCategories();
    const maxPrice = Number(priceRange?.value ?? Number.MAX_SAFE_INTEGER);
    const suggestionProducts = allProducts.filter(product =>
        (selectedCategories.length === 0 || selectedCategories.includes(String(product.category ?? '').trim())) &&
        (selectedProductType === 'all' || getProductType(product) === selectedProductType) &&
        Number(product.price) <= maxPrice
    );
    const suggestions = getCatalogSuggestions(suggestionProducts, query);
    searchSuggestions.replaceChildren();
    activeSearchSuggestion = -1;

    if (!suggestions.length) {
        closeSearchSuggestions();
        return;
    }

    suggestions.forEach((product, index) => {
        const option = document.createElement('button');
        option.id = `catalog-search-suggestion-${index}`;
        option.className = 'catalog-search-suggestion';
        option.type = 'button';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.textContent = product.name || 'Товар';
        option.addEventListener('click', () => chooseSearchSuggestion(product));
        searchSuggestions.appendChild(option);
    });

    searchSuggestions.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
}

function setActiveSearchSuggestion(index) {
    if (!searchSuggestions || !searchInput) return;
    const options = [...searchSuggestions.querySelectorAll('[role="option"]')];
    if (!options.length) return;
    activeSearchSuggestion = (index + options.length) % options.length;
    options.forEach((option, optionIndex) => {
        const isActive = optionIndex === activeSearchSuggestion;
        option.setAttribute('aria-selected', String(isActive));
        if (isActive) {
            searchInput.setAttribute('aria-activedescendant', option.id);
            option.scrollIntoView({ block: 'nearest' });
        }
    });
}

function createProductCard(product, index) {
    const card = document.createElement('article');
    card.className = product.isDemo ? 'product-card product-card--demo' : 'product-card';
    card.tabIndex = 0;
    card.setAttribute('role', 'link');
    card.setAttribute('aria-label', product.isDemo ? `Открыть пример товара: ${product.name}` : `Открыть товар: ${product.name}`);
    card.style.setProperty('--card-index', String(index));

    const media = document.createElement('div');
    media.className = 'product-card__img';
    if (product.tag || product.isDemo) {
        const tag = document.createElement('span');
        tag.className = 'product-tag';
        tag.textContent = product.isDemo ? 'ПРИМЕР' : product.tag;
        media.appendChild(tag);
    }

    const favoriteButton = document.createElement('button');
    favoriteButton.className = 'favorite-toggle';
    favoriteButton.type = 'button';
    favoriteButton.disabled = Boolean(product.isDemo);
    if (product.isDemo) favoriteButton.title = 'Примеры нельзя добавить в избранное';
    favoriteButton.setAttribute('aria-label', product.isDemo
        ? 'Избранное недоступно для примеров'
        : favoriteIds.has(String(product.id)) ? 'Убрать из избранного' : 'Добавить в избранное');
    favoriteButton.setAttribute('aria-pressed', String(favoriteIds.has(String(product.id))));
    favoriteButton.classList.toggle('is-favorite', favoriteIds.has(String(product.id)));
    favoriteButton.innerHTML = favoriteIcon;
    favoriteButton.addEventListener('click', async (event) => {
        event.stopPropagation();
        favoriteButton.disabled = true;
        try {
            const productId = String(product.id);
            const hadGuestFavorite = getGuestFavoriteIds().has(productId);
            if (!favoriteUserId || hadGuestFavorite) toggleGuestFavorite(productId);
            if (favoriteUserId && !hadGuestFavorite) {
                const isAccountFavorite = await toggleFavorite(favoriteUserId, productId);
                if (isAccountFavorite) accountFavoriteIds.add(productId);
                else accountFavoriteIds.delete(productId);
            } else if (favoriteUserId && accountFavoriteIds.has(productId)) {
                await toggleFavorite(favoriteUserId, productId);
                accountFavoriteIds.delete(productId);
            }
            favoriteIds = new Set([...accountFavoriteIds, ...getGuestFavoriteIds()]);
            const isFavorite = favoriteIds.has(productId);
            favoriteButton.classList.toggle('is-favorite', isFavorite);
            favoriteButton.setAttribute('aria-pressed', String(isFavorite));
            favoriteButton.setAttribute('aria-label', isFavorite ? 'Убрать из избранного' : 'Добавить в избранное');
            favoriteButton.innerHTML = favoriteIcon;
            renderGuestFavoritePrompt();
            if (!favoriteUserId && isFavorite) {
                window.showToast?.('Сохранено в избранном на этом устройстве. После входа можно перенести в аккаунт.');
            }
        } catch (error) {
            console.error('Favorite toggle failed:', error);
            window.showToast?.('Не удалось сохранить избранное. Проверьте подключение и хранилище браузера.', 'error');
        } finally {
            favoriteButton.disabled = false;
        }
    });
    media.appendChild(favoriteButton);

    if (product.image_url) {
        const image = document.createElement('img');
        image.src = product.image_url;
        image.alt = product.name || 'Изображение товара';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.addEventListener('error', () => {
            image.className = 'product-card__placeholder';
            image.alt = '';
            image.src = 'assets/images/product-bottle-placeholder.png';
        }, { once: true });
        media.appendChild(image);
    } else {
        media.classList.add('product-card__img--empty');
        const visual = document.createElement('img');
        visual.className = 'product-card__placeholder';
        visual.src = 'assets/images/product-bottle-placeholder.png';
        visual.alt = '';
        visual.loading = 'lazy';
        media.appendChild(visual);
    }

    const info = document.createElement('div');
    info.className = 'product-card__info';

    const category = document.createElement('span');
    category.className = 'product-card__category';
    category.textContent = product.category || 'Dr. DarSun';

    const fulfillment = getFulfillmentFlags(product);
    const madeToOrder = fulfillment.made_to_order;
    if (madeToOrder) {
        const fulfillment = document.createElement('span');
        fulfillment.className = 'product-fulfillment-badge';
        fulfillment.textContent = product.is_perishable === true || Number(product.shelf_life_months) === 1
            ? 'Скоропортящийся · под заказ'
            : 'Изготовим под заказ';
        info.appendChild(fulfillment);
    }

    const title = document.createElement('h2');
    title.textContent = product.name || 'Товар';

    const description = document.createElement('p');
    description.className = 'product-card__description';
    description.textContent = product.description || '';

    const footer = document.createElement('div');
    footer.className = 'product-card__footer';

    const price = document.createElement('strong');
    const numericPrice = product.price == null || product.price === '' ? Number.NaN : Number(product.price);
    price.className = 'product-card__price';
    price.textContent = Number.isFinite(numericPrice) && numericPrice >= 0
        ? `${new Intl.NumberFormat('ru-RU').format(numericPrice)} ₽`
        : 'Цена уточняется';

    const addButton = document.createElement('button');
    addButton.className = 'add-to-cart-btn';
    addButton.type = 'button';
    addButton.textContent = product.isDemo ? 'Пример' : madeToOrder ? 'Добавить под заказ' : 'В корзину';
    addButton.disabled = !Number.isFinite(numericPrice) || numericPrice < 0;
    if (product.isDemo) {
        addButton.disabled = true;
        addButton.title = 'Это пример карточки, заказ недоступен';
    } else if (addButton.disabled) {
        addButton.title = 'Цена товара не указана';
    }
    addButton.addEventListener('click', async (event) => {
        event.stopPropagation();
        await addToCart({
            id: product.id,
            name: product.name,
            price: numericPrice,
            image: product.image_url,
            ...fulfillment
        });
    });

    const compareButton = document.createElement('button');
    const productId = String(product.id);
    const isCompared = comparisonProducts.has(productId);
    compareButton.className = 'product-card__compare';
    compareButton.type = 'button';
    compareButton.setAttribute('aria-pressed', String(isCompared));
    compareButton.textContent = isCompared ? 'Убрать из сравнения' : 'Сравнить';
    compareButton.disabled = Boolean(product.isDemo) ||
        (!isCompared && comparisonProducts.size >= maximumComparisonProducts);
    if (product.isDemo) compareButton.title = 'Демонстрационные товары нельзя сравнивать';
    else if (compareButton.disabled) compareButton.title = 'Можно сравнить не более трёх товаров';
    compareButton.addEventListener('click', (event) => {
        event.stopPropagation();
        if (comparisonProducts.has(productId)) {
            comparisonProducts.delete(productId);
        } else if (comparisonProducts.size < maximumComparisonProducts) {
            comparisonProducts.set(productId, product);
        }
        renderComparison();
        renderProducts();
    });

    footer.append(price, addButton);
    info.append(category, title);
    if (product.description) info.appendChild(description);
    const metadata = [product.volume, product.packaging_type, product.pressing_type]
        .filter(value => typeof value === 'string' && value.trim());
    if (metadata.length) {
        const meta = document.createElement('div');
        meta.className = 'product-card__meta';
        for (const value of metadata) {
            const item = document.createElement('span');
            item.textContent = value.trim();
            meta.appendChild(item);
        }
        info.appendChild(meta);
    }
    info.appendChild(compareButton);
    info.appendChild(footer);
    card.append(media, info);

    const openProduct = () => {
        const parameter = product.isDemo ? `demo=${encodeURIComponent(product.id)}` : `id=${encodeURIComponent(product.id)}`;
        window.location.href = `product.html?${parameter}`;
    };
    card.addEventListener('click', openProduct);
    card.addEventListener('keydown', (event) => {
        if (event.target === card && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            openProduct();
        }
    });

    return card;
}

function renderProducts() {
    if (!grid) return;
    grid.replaceChildren();
    grid.setAttribute('aria-busy', 'false');

    if (resultCount) {
        resultCount.textContent = `${filteredProducts.length} ${getProductWord(filteredProducts.length)}`;
    }

    if (allProducts.length === 0) {
        grid.setAttribute('aria-busy', 'false');
        const empty = document.createElement('section');
        empty.className = 'catalog-empty';
        empty.innerHTML = `
            <span class="catalog-empty__mark" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="M24 5c-5.3 7-12 15.1-12 23a12 12 0 0 0 24 0c0-7.9-6.7-16-12-23Z"/><path d="M18 29c.5 3.2 2.4 5 5.5 5.6"/></svg></span>
            <p class="eyebrow">МАГАЗИН DR. DARSUN</p>
            <h2>Каталог пополняется</h2>
            <p>Сейчас товаров нет. Когда они появятся в каталоге, здесь будет их полный ассортимент.</p>
            <a class="btn btn--primary" href="about.html">Узнать о нас</a>
        `;
        grid.appendChild(empty);
        return;
    }

    if (filteredProducts.length === 0) {
        grid.setAttribute('aria-busy', 'false');
        const empty = document.createElement('section');
        empty.className = 'catalog-no-results';
        const mark = document.createElement('span');
        mark.className = 'catalog-no-results__mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5M8.5 10.8h4.6"/></svg>';
        const title = document.createElement('h2');
        title.textContent = 'Ничего не найдено';
        const message = document.createElement('p');
        const query = searchInput?.value.trim() || '';
        const hasQueryMatches = query && allProducts.some(product => matchesCatalogQuery(product, query));
        message.textContent = hasQueryMatches
            ? 'Подходящие товары есть, но не проходят выбранные фильтры. Измените фильтры или сбросьте их.'
            : 'Измените запрос или сбросьте фильтры, чтобы увидеть товары.';
        const querySuggestion = !hasQueryMatches && query
            ? getCatalogQuerySuggestion(allProducts, query)
            : '';
        let suggestion = null;
        if (querySuggestion) {
            suggestion = document.createElement('p');
            suggestion.className = 'catalog-no-results__suggestion';
            suggestion.append(document.createTextNode('Возможно, вы имели в виду: '));
            const suggestionButton = document.createElement('button');
            suggestionButton.type = 'button';
            suggestionButton.textContent = querySuggestion;
            suggestionButton.addEventListener('click', () => {
                if (!searchInput) return;
                searchInput.value = querySuggestion;
                applyFilters();
                searchInput.focus();
            });
            suggestion.appendChild(suggestionButton);
        }
        const reset = document.createElement('button');
        reset.className = 'btn btn--primary';
        reset.type = 'button';
        reset.textContent = 'Сбросить фильтры';
        reset.addEventListener('click', resetFilters);
        empty.append(mark, title, message);
        if (suggestion) empty.appendChild(suggestion);
        empty.appendChild(reset);
        grid.appendChild(empty);
        return;
    }

    const cards = filteredProducts.map(createProductCard);
    grid.append(...cards);
    grid.setAttribute('aria-busy', 'false');
}

function renderComparison() {
    if (!comparisonPanel || !comparisonTable) return;
    const products = [...comparisonProducts.values()];
    comparisonPanel.hidden = products.length === 0;
    if (comparisonCount) comparisonCount.textContent = `${products.length} из ${maximumComparisonProducts}`;
    comparisonTable.replaceChildren();
    if (!products.length) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'catalog-comparison__scroll';
    const table = document.createElement('table');
    table.className = 'catalog-comparison__table';
    const caption = document.createElement('caption');
    caption.className = 'sr-only';
    caption.textContent = 'Сравнение выбранных товаров';
    table.appendChild(caption);

    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    const propertyHeading = document.createElement('th');
    propertyHeading.scope = 'col';
    propertyHeading.textContent = 'Характеристика';
    headRow.appendChild(propertyHeading);
    products.forEach(product => {
        const heading = document.createElement('th');
        heading.scope = 'col';
        const name = document.createElement('span');
        name.textContent = product.name || 'Товар';
        const remove = document.createElement('button');
        remove.className = 'catalog-comparison__remove';
        remove.type = 'button';
        remove.textContent = 'Убрать';
        remove.setAttribute('aria-label', `Убрать ${product.name || 'товар'} из сравнения`);
        remove.addEventListener('click', () => {
            comparisonProducts.delete(String(product.id));
            renderComparison();
            renderProducts();
        });
        heading.append(name, remove);
        headRow.appendChild(heading);
    });
    head.appendChild(headRow);
    table.appendChild(head);

    const body = document.createElement('tbody');
    const fields = [
        ['Цена', product => {
            const price = product.price == null || product.price === '' ? Number.NaN : Number(product.price);
            return Number.isFinite(price) && price >= 0
                ? `${new Intl.NumberFormat('ru-RU').format(price)} ₽`
                : 'Цена уточняется';
        }],
        ['Объём', product => product.volume || 'Не указан'],
        ['Тип отжима', product => product.pressing_type || 'Не указан'],
        ['Упаковка', product => product.packaging_type || 'Не указана'],
        ['Срок хранения', product => {
            const months = Number(product.shelf_life_months);
            return Number.isSafeInteger(months) && months > 0 ? `${months} мес.` : 'Не указан';
        }]
    ];
    fields.forEach(([label, getValue]) => {
        const row = document.createElement('tr');
        const heading = document.createElement('th');
        heading.scope = 'row';
        heading.textContent = label;
        row.appendChild(heading);
        products.forEach(product => {
            const cell = document.createElement('td');
            cell.textContent = getValue(product);
            row.appendChild(cell);
        });
        body.appendChild(row);
    });
    table.appendChild(body);
    wrapper.appendChild(table);
    comparisonTable.appendChild(wrapper);
}

function getProductWord(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return 'товар';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'товара';
    return 'товаров';
}

function resetFilters() {
    if (searchInput) searchInput.value = '';
    if (sortSelect) sortSelect.value = 'default';
    document.querySelectorAll('.filter-category').forEach(input => {
        input.checked = input.value === 'all';
    });
    if (priceRange) priceRange.value = priceRange.max;
    if (priceValue) priceValue.textContent = `${new Intl.NumberFormat('ru-RU').format(Number(priceRange?.value || 0))} ₽`;
    selectedProductType = 'all';
    productTypeButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.productType === 'all')));
    applyFilters();
}

productTypeButtons.forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.productType === selectedProductType));
    button.addEventListener('click', () => {
        selectedProductType = button.dataset.productType || 'all';
        productTypeButtons.forEach(option => {
            option.setAttribute('aria-pressed', String(option === button));
        });
        applyFilters();
    });
});

document.getElementById('catalog-comparison-clear')?.addEventListener('click', () => {
    comparisonProducts.clear();
    renderComparison();
    renderProducts();
});

function renderCategories(products) {
    if (!categoryFilters) return;
    const categories = [...new Set(products.map(product => String(product.category ?? '').trim()).filter(Boolean))];
    const categoryCounts = new Map(categories.map(category => [
        category,
        products.filter(product => String(product.category ?? '').trim() === category).length
    ]));
    categoryFilters.replaceChildren();

    const allLabel = document.createElement('label');
    const allInput = document.createElement('input');
    allInput.type = 'checkbox';
    allInput.className = 'filter-category';
    allInput.value = 'all';
    allInput.checked = true;
    const allCount = document.createElement('span');
    allCount.className = 'filter-category-count';
    allCount.textContent = String(products.length);
    allLabel.append(allInput, document.createTextNode('Все товары'), allCount);
    categoryFilters.appendChild(allLabel);

    categories.forEach((category) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        const count = document.createElement('span');
        input.type = 'checkbox';
        input.className = 'filter-category';
        input.value = category;
        count.className = 'filter-category-count';
        count.textContent = String(categoryCounts.get(category));
        label.append(input, document.createTextNode(category), count);
        categoryFilters.appendChild(label);
    });

    if (categoryFilters.dataset.listenerAttached !== 'true') {
        categoryFilters.dataset.listenerAttached = 'true';
        categoryFilters.addEventListener('change', (event) => {
            const changedInput = event.target;
            if (!(changedInput instanceof HTMLInputElement)) return;
            const allInput = categoryFilters.querySelector('[value="all"]');
            if (changedInput.value === 'all' && changedInput.checked) {
                categoryFilters.querySelectorAll('.filter-category:not([value="all"])').forEach(input => {
                    input.checked = false;
                });
            } else if (changedInput.value !== 'all' && changedInput.checked) {
                allInput.checked = false;
            } else if (!categoryFilters.querySelector('.filter-category:checked')) {
                allInput.checked = true;
            }
            applyFilters();
        });
    }
}

priceRange?.addEventListener('input', () => {
    if (priceValue) {
        priceValue.textContent = `${new Intl.NumberFormat('ru-RU').format(Number(priceRange.value))} ₽`;
    }
    applyFilters();
});
sortSelect?.addEventListener('change', applyFilters);
searchInput?.addEventListener('input', applyFilters);
searchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && !searchSuggestions?.hidden) {
        event.preventDefault();
        setActiveSearchSuggestion(activeSearchSuggestion + 1);
    } else if (event.key === 'ArrowUp' && !searchSuggestions?.hidden) {
        event.preventDefault();
        setActiveSearchSuggestion(activeSearchSuggestion < 0
            ? searchSuggestions.querySelectorAll('[role="option"]').length - 1
            : activeSearchSuggestion - 1);
    } else if (event.key === 'Enter' && activeSearchSuggestion >= 0 && !searchSuggestions?.hidden) {
        event.preventDefault();
        const options = searchSuggestions.querySelectorAll('[role="option"]');
        options[activeSearchSuggestion]?.click();
    } else if (event.key === 'Enter' && searchInput.value.trim()) {
        recordCatalogSearch(searchInput.value);
        applyFilters();
    } else if (event.key === 'Escape' && !searchSuggestions?.hidden) {
        event.preventDefault();
        closeSearchSuggestions();
    }
});
document.addEventListener('pointerdown', (event) => {
    if (!searchSuggestions?.contains(event.target) && event.target !== searchInput) {
        closeSearchSuggestions();
    }
});

if (searchVoice) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        searchVoice.hidden = true;
    } else {
        const recognition = new SpeechRecognition();
        recognition.lang = 'ru-RU';
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;
        searchVoice.addEventListener('click', () => {
            try {
                recognition.start();
                searchVoice.classList.add('is-recording');
                searchVoice.setAttribute('aria-pressed', 'true');
            } catch (error) {
                console.warn('Catalog voice search could not start:', error);
            }
        });
        recognition.onresult = event => {
            const transcript = event.results?.[0]?.[0]?.transcript?.trim();
            if (transcript && searchInput) {
                searchInput.value = transcript;
                recordCatalogSearch(transcript);
                applyFilters();
            }
        };
        recognition.onerror = event => {
            searchVoice.classList.remove('is-recording');
            searchVoice.setAttribute('aria-pressed', 'false');
            if (event.error !== 'no-speech' && event.error !== 'aborted') {
                window.showToast?.('Не удалось распознать запрос. Попробуйте ещё раз.', 'error');
            }
        };
        recognition.onend = () => {
            searchVoice.classList.remove('is-recording');
            searchVoice.setAttribute('aria-pressed', 'false');
        };
    }
}

function renderRecommendations(products) {
    if (!recommendations || !recommendationsList) return;
    const viewedSet = new Set(readRecentlyViewedProductIds());
    const recentTypes = new Set(products
        .filter(product => viewedSet.has(String(product.id)))
        .map(getProductType));
    const recommendationsFound = products
        .filter(product => !product.isDemo)
        .filter(product => viewedSet.size === 0 || recentTypes.has(getProductType(product)))
        .filter(product => !viewedSet.has(String(product.id)))
        .sort((a, b) => Number(b.price) - Number(a.price))
        .slice(0, 3);
    recommendations.hidden = recommendationsFound.length === 0;
    recommendationsList.replaceChildren();
    recommendationsFound.forEach(product => {
        const link = document.createElement('a');
        link.className = 'catalog-recommendation';
        link.href = `product.html?id=${encodeURIComponent(product.id)}`;
        const image = document.createElement('img');
        image.src = product.image_url || 'assets/images/product-bottle-placeholder.png';
        image.alt = '';
        image.loading = 'lazy';
        const copy = document.createElement('span');
        const title = document.createElement('strong');
        title.textContent = product.name || 'Товар';
        const price = Number(product.price);
        const priceText = document.createElement('small');
        priceText.textContent = Number.isFinite(price) ? `${new Intl.NumberFormat('ru-RU').format(price)} ₽` : 'Цена уточняется';
        copy.append(title, priceText);
        link.append(image, copy);
        recommendationsList.appendChild(link);
    });
}

function renderRecentlyViewed(products) {
    if (!recentlyViewed || !recentlyViewedList) return;
    const viewedIds = readRecentlyViewedProductIds();
    const productsById = new Map(products
        .filter(product => !product.isDemo)
        .map(product => [String(product.id), product]));
    const viewedProducts = viewedIds
        .map(id => productsById.get(id))
        .filter(Boolean)
        .slice(0, 6);
    recentlyViewed.hidden = viewedProducts.length === 0;
    recentlyViewedList.replaceChildren();
    if (continueViewing) {
        let returnedFromProduct = false;
        try {
            const referrer = new URL(document.referrer);
            returnedFromProduct = referrer.origin === window.location.origin &&
                referrer.pathname.endsWith('/product.html');
        } catch (error) {
            returnedFromProduct = false;
        }
        continueViewing.replaceChildren();
        continueViewing.hidden = !returnedFromProduct || viewedProducts.length === 0;
        if (!continueViewing.hidden) {
            continueViewing.append(document.createTextNode('Недавно смотрели: '));
            const link = document.createElement('a');
            link.href = `product.html?id=${encodeURIComponent(viewedProducts[0].id)}`;
            link.textContent = `Вернуться к «${viewedProducts[0].name || 'товару'}»`;
            continueViewing.appendChild(link);
        }
    }
    viewedProducts.forEach(product => {
        const link = document.createElement('a');
        link.className = 'catalog-recommendation';
        link.href = `product.html?id=${encodeURIComponent(product.id)}`;
        const image = document.createElement('img');
        image.src = product.image_url || 'assets/images/product-bottle-placeholder.png';
        image.alt = '';
        image.loading = 'lazy';
        const copy = document.createElement('span');
        const title = document.createElement('strong');
        title.textContent = product.name || 'Товар';
        const price = Number(product.price);
        const priceText = document.createElement('small');
        priceText.textContent = Number.isFinite(price)
            ? `${new Intl.NumberFormat('ru-RU').format(price)} ₽`
            : 'Цена уточняется';
        copy.append(title, priceText);
        link.append(image, copy);
        recentlyViewedList.appendChild(link);
    });
}

async function loadProducts() {
    if (!grid) return;
    grid.setAttribute('aria-busy', 'true');
    grid.innerHTML = '<div class="catalog-loading" aria-label="Загрузка каталога"><span></span><span></span><span></span></div>';

    let data;
    let error;
    try {
        ({ data, error } = await supabase.from('products').select('*').limit(300));
    } catch (loadError) {
        error = loadError;
    }

    const realProducts = (data || []).filter(product => product && product.id != null);
    let demosRetired = realProducts.length > 0;
    try {
        const { data: catalogState, error: stateError } = await supabase
            .from('catalog_demo_state')
            .select('retired')
            .eq('id', 1)
            .maybeSingle();
        if (stateError) {
            console.warn('Demo catalog retirement state is unavailable:', stateError.message);
        } else {
            demosRetired = catalogState?.retired === true || demosRetired;
        }
    } catch (stateError) {
        console.warn('Demo catalog retirement state is unavailable:', stateError);
    }
    const usingDemoProducts = !demosRetired && (Boolean(error) || realProducts.length === 0);
    allProducts = demosRetired ? realProducts : [...realProducts, ...SAMPLE_PRODUCTS];
    if (demoNotice) {
        demoNotice.hidden = demosRetired;
        demoNotice.textContent = demosRetired
            ? ''
            : error
                ? `Не удалось загрузить реальные товары. Ниже показаны ${SAMPLE_PRODUCTS.length} демонстрационных карточек; они не продаются.`
                : usingDemoProducts
                    ? `Реальные товары пока не опубликованы. Ниже показаны ${SAMPLE_PRODUCTS.length} демонстрационных карточек; они не продаются.`
                    : `Внизу каталога — ${SAMPLE_PRODUCTS.length} демонстрационных карточек. Они показывают оформление и недоступны для заказа.`;
    }
    if (error) console.error('Catalog load error:', error);

    favoriteUserId = null;
    favoriteIds = new Set();
    accountFavoriteIds = new Set();
    try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) {
            console.error('Favorite session lookup failed:', sessionError);
        } else if (!usingDemoProducts && sessionData.session) {
            favoriteUserId = sessionData.session.user.id;
            try {
                accountFavoriteIds = await getFavoriteIds(favoriteUserId);
            } catch (error) {
                console.error('Favorite list load failed:', error);
            }
        }
    } catch (error) {
        console.error('Favorite session lookup failed:', error);
    }
    try {
        favoriteIds = new Set([...accountFavoriteIds, ...getGuestFavoriteIds()]);
    } catch (error) {
        favoriteIds = new Set(accountFavoriteIds);
        console.error('Guest favorites could not be loaded:', error);
        window.showToast?.('Не удалось прочитать локальное избранное. Проверьте настройки хранилища браузера.', 'error');
    }
    renderGuestFavoritePrompt();
    applySavedCatalogPreferences(allProducts);
    const maxPrice = Math.max(1000, ...allProducts.map(product => Number(product.price)).filter(Number.isFinite));
    if (priceRange) {
        priceRange.max = String(Math.ceil(maxPrice / 100) * 100);
        const savedMaxPrice = savedCatalogPreferences?.maxPrice;
        priceRange.value = String(savedMaxPrice == null
            ? Number(priceRange.max)
            : Math.min(Number(priceRange.max), Math.max(Number(priceRange.min), savedMaxPrice)));
    }
    if (priceValue) {
        priceValue.textContent = `${new Intl.NumberFormat('ru-RU').format(Number(priceRange?.value || 0))} ₽`;
    }
    renderCategories(allProducts);
    restoreSelectedCategories(allProducts);
    renderRecommendations(realProducts);
    renderRecentlyViewed(realProducts);
    applyFilters();
}

function applySavedCatalogPreferences(products) {
    if (!savedCatalogPreferences) return;
    if (searchInput) searchInput.value = savedCatalogPreferences.query;
    if (sortSelect) sortSelect.value = savedCatalogPreferences.sort;
    if (!hasRouteProductType) {
        selectedProductType = savedCatalogPreferences.productType;
        productTypeButtons.forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.productType === selectedProductType));
        });
    }
    if (priceRange && savedCatalogPreferences.maxPrice == null) {
        priceRange.value = priceRange.max;
    }
    if (priceValue && priceRange) {
        priceValue.textContent = `${new Intl.NumberFormat('ru-RU').format(Number(priceRange.value))} ₽`;
    }
    const availableCategories = new Set(products.map(product => String(product.category ?? '').trim()));
    savedCatalogPreferences.categories = savedCatalogPreferences.categories
        .filter(category => availableCategories.has(category));
}

function restoreSelectedCategories() {
    const selected = new Set(savedCatalogPreferences?.categories || []);
    document.querySelectorAll('.filter-category').forEach(input => {
        input.checked = input.value === 'all' ? selected.size === 0 : selected.has(input.value);
    });
}

function renderGuestFavoritePrompt() {
    if (!guestFavoritePrompt || !guestFavoritePromptText || !guestFavoriteImportButton) return;
    let guestIds;
    try {
        guestIds = getGuestFavoriteIds();
    } catch (error) {
        console.error('Guest favorites prompt could not be rendered:', error);
        guestFavoritePrompt.hidden = true;
        return;
    }
    guestFavoritePrompt.hidden = guestIds.size === 0;
    guestFavoritePromptText.textContent = favoriteUserId
        ? `${guestIds.size} товар${guestIds.size === 1 ? '' : guestIds.size < 5 ? 'а' : 'ов'} сохранено на этом устройстве. Перенести в аккаунт?`
        : `${guestIds.size} товар${guestIds.size === 1 ? '' : guestIds.size < 5 ? 'а' : 'ов'} сохранено только в этом браузере. Войдите, чтобы перенести их в аккаунт.`;
    guestFavoriteImportButton.textContent = favoriteUserId ? 'Перенести в аккаунт' : 'Войти и перенести';
    guestFavoriteImportButton.disabled = false;
}

guestFavoriteImportButton?.addEventListener('click', async () => {
    if (!favoriteUserId) {
        const redirect = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        window.location.href = `login.html?redirect=${encodeURIComponent(redirect)}`;
        return;
    }

    guestFavoriteImportButton.disabled = true;
    try {
        const imported = await mergeGuestFavorites(favoriteUserId);
        accountFavoriteIds = await getFavoriteIds(favoriteUserId);
        favoriteIds = new Set([...accountFavoriteIds, ...getGuestFavoriteIds()]);
        renderGuestFavoritePrompt();
        renderProducts();
        window.showToast?.(imported
            ? `В избранное аккаунта перенесено: ${imported}.`
            : 'Локальное избранное уже есть в аккаунте.');
    } catch (error) {
        console.error('Guest favorites could not be merged:', error);
        guestFavoriteImportButton.disabled = false;
        window.showToast?.('Не удалось перенести избранное. Локальный список сохранён — попробуйте ещё раз.', 'error');
    }
});

// Demo products remain visible only until the first real product is published.
loadProducts();
updateCartCount();
