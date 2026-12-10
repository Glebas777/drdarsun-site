const STORAGE_KEY = 'drdarsun-catalog-preferences';
const LAST_SEARCH_KEY = 'drdarsun-last-catalog-search';
const RECENTLY_VIEWED_KEY = 'drdarsun-viewed-products';
const PRODUCT_TYPES = new Set(['all', 'oil', 'urbech', 'hummus', 'milk', 'other']);
const SORT_OPTIONS = new Set(['default', 'price-asc', 'price-desc', 'name-asc']);

export function readRecentlyViewedProductIds(storage) {
    try {
        const raw = (storage || globalThis.localStorage)?.getItem(RECENTLY_VIEWED_KEY);
        if (!raw) return [];
        const value = JSON.parse(raw);
        if (!Array.isArray(value)) {
            console.warn('Recently viewed products are not a list; ignoring stored history.');
            return [];
        }

        return [...new Set(value
            .filter(id => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)))
            .map(String)
            .filter(Boolean))].slice(0, 20);
    } catch (error) {
        console.warn('Recently viewed products could not be read:', error);
        return [];
    }
}

export function readCatalogPreferences(storage) {
    try {
        const raw = (storage || globalThis.localStorage)?.getItem(STORAGE_KEY);
        if (!raw) return null;
        const value = JSON.parse(raw);
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

        return {
            query: typeof value.query === 'string' ? value.query.slice(0, 1200) : '',
            sort: SORT_OPTIONS.has(value.sort) ? value.sort : 'default',
            categories: Array.isArray(value.categories)
                ? [...new Set(value.categories.filter(item => typeof item === 'string').map(item => item.slice(0, 80)))].slice(0, 100)
                : [],
            maxPrice: Number.isFinite(value.maxPrice) && value.maxPrice >= 0 ? value.maxPrice : null,
            productType: PRODUCT_TYPES.has(value.productType) ? value.productType : 'all'
        };
    } catch (error) {
        console.warn('Saved catalog preferences could not be read:', error);
        return null;
    }
}

export function writeCatalogPreferences(preferences, storage) {
    try {
        (storage || globalThis.localStorage)?.setItem(STORAGE_KEY, JSON.stringify({
            query: String(preferences.query || '').slice(0, 1200),
            sort: SORT_OPTIONS.has(preferences.sort) ? preferences.sort : 'default',
            categories: Array.isArray(preferences.categories)
                ? [...new Set(preferences.categories.filter(item => typeof item === 'string').map(item => item.slice(0, 80)))].slice(0, 100)
                : [],
            maxPrice: Number.isFinite(preferences.maxPrice) && preferences.maxPrice >= 0 ? preferences.maxPrice : null,
            productType: PRODUCT_TYPES.has(preferences.productType) ? preferences.productType : 'all'
        }));
    } catch (error) {
        console.warn('Catalog preferences could not be saved:', error);
    }
}

export function readLastCatalogSearch(storage) {
    try {
        return String((storage || globalThis.localStorage)?.getItem(LAST_SEARCH_KEY) || '').slice(0, 1200);
    } catch (error) {
        console.warn('Last catalog search could not be read:', error);
        return '';
    }
}

export function writeLastCatalogSearch(query, storage) {
    const normalized = String(query || '').trim().slice(0, 1200);
    if (!normalized) return;
    try {
        (storage || globalThis.localStorage)?.setItem(LAST_SEARCH_KEY, normalized);
    } catch (error) {
        console.warn('Last catalog search could not be saved:', error);
    }
}
