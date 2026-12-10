const STORAGE_KEY = 'drdarsun-guest-favorites';
const MAX_FAVORITES = 300;

function getStorage(storage) {
    const resolved = storage || globalThis.localStorage;
    if (!resolved) throw new Error('Локальное хранилище недоступно.');
    return resolved;
}

function normalizeIds(value) {
    if (!Array.isArray(value)) return new Set();
    return new Set(value
        .filter(item => typeof item === 'string' || typeof item === 'number')
        .map(item => String(item).trim())
        .filter(item => item && item.length <= 100)
        .slice(0, MAX_FAVORITES));
}

export function getGuestFavoriteIds(storage) {
    const resolvedStorage = getStorage(storage);
    let raw;
    try {
        raw = resolvedStorage.getItem(STORAGE_KEY);
    } catch (error) {
        throw new Error('Не удалось прочитать избранное на этом устройстве.', { cause: error });
    }
    if (!raw) return new Set();

    try {
        return normalizeIds(JSON.parse(raw));
    } catch (error) {
        console.warn('Saved guest favorites are invalid and will be cleared:', error);
        clearGuestFavorites(resolvedStorage);
        return new Set();
    }
}

export function toggleGuestFavorite(productId, storage) {
    const id = String(productId ?? '').trim();
    if (!id || id.length > 100) throw new TypeError('Некорректный идентификатор товара.');
    const resolvedStorage = getStorage(storage);
    const ids = getGuestFavoriteIds(resolvedStorage);
    const isFavorite = !ids.has(id);
    if (isFavorite) {
        if (ids.size >= MAX_FAVORITES) throw new Error('Локальный список избранного заполнен.');
        ids.add(id);
    } else {
        ids.delete(id);
    }
    try {
        resolvedStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
    } catch (error) {
        throw new Error('Не удалось сохранить избранное на этом устройстве.', { cause: error });
    }
    return isFavorite;
}

export function clearGuestFavorites(storage) {
    const resolvedStorage = getStorage(storage);
    try {
        resolvedStorage.removeItem(STORAGE_KEY);
    } catch (error) {
        throw new Error('Не удалось очистить локальное избранное.', { cause: error });
    }
}
