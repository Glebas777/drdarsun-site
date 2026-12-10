import { supabase } from './supabase-client.js?v=site-auth-2';

const CART_STORAGE_KEY = 'cart';
let cartSyncReady;
let cartSyncUserId = null;
let cartSyncIssueReported = false;

function readLocalCart() {
    let stored;
    try {
        stored = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || '[]');
    } catch (error) {
        throw new Error('Не удалось прочитать локальную корзину.', { cause: error });
    }
    if (!Array.isArray(stored)) throw new Error('Формат локальной корзины повреждён.');
    return stored.filter(item =>
        item && item.id != null && typeof item.name === 'string' &&
        Number.isFinite(Number(item.price)) && Number(item.price) >= 0 &&
        Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0 && Number(item.quantity) <= 99
    ).map(item => ({ ...item, id: String(item.id), price: Number(item.price), quantity: Number(item.quantity) }));
}

function reportCartSyncIssue(error) {
    console.error('Account cart synchronization failed:', error);
    if (cartSyncIssueReported) return;
    cartSyncIssueReported = true;
    const notice = document.getElementById('cart-sync-status');
    if (notice) {
        notice.textContent = 'Корзина сохранена на этом устройстве; синхронизация с аккаунтом временно недоступна.';
        notice.hidden = false;
    } else if (typeof window.showToast === 'function') {
        window.showToast('Синхронизация корзины недоступна. Товары сохранены на этом устройстве.', 'error', 5000);
    }
}

function remoteCartItems(cart) {
    return cart.map(item => ({ product_id: String(item.id), quantity: Number(item.quantity) }));
}

async function writeRemoteCart(userId, cart) {
    const { error } = await supabase
        .from('user_carts')
        .upsert({
            user_id: userId,
            items: remoteCartItems(cart),
            updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' })
        .abortSignal(AbortSignal.timeout(8000));
    if (error) throw error;
}

export async function initializeCartSync() {
    if (cartSyncReady) return cartSyncReady;
    cartSyncReady = (async () => {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        const userId = data.session?.user?.id;
        if (!userId) return true;
        cartSyncUserId = userId;

        const { data: savedCart, error } = await supabase
            .from('user_carts')
            .select('items')
            .eq('user_id', userId)
            .maybeSingle()
            .abortSignal(AbortSignal.timeout(8000));
        if (error) throw error;

        const localCart = readLocalCart();
        const savedItems = savedCart?.items ?? [];
        if (!Array.isArray(savedItems)) throw new Error('The saved account cart has an invalid format.');
        const quantities = new Map(localCart.map(item => [String(item.id), item.quantity]));
        for (const item of savedItems) {
            const productId = typeof item?.product_id === 'string' ? item.product_id.trim() : '';
            const quantity = Number(item?.quantity);
            if (!productId || productId.length > 120 || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
                throw new Error('The saved account cart contains an invalid item.');
            }
            quantities.set(productId, Math.max(quantities.get(productId) || 0, quantity));
        }

        const productIds = [...quantities.keys()];
        let products = [];
        if (productIds.length) {
            const result = await supabase
                .from('products')
                .select('id,name,price,image_url,is_perishable,made_to_order,shelf_life_months')
                .in('id', productIds)
                .abortSignal(AbortSignal.timeout(8000));
            if (result.error) throw result.error;
            products = result.data || [];
        }
        const productById = new Map(products.map(product => [String(product.id), product]));
        const currentCart = [];
        for (const [id, quantity] of quantities) {
            const product = productById.get(id);
            const price = product?.price == null || product.price === '' ? Number.NaN : Number(product.price);
            if (!product || typeof product.name !== 'string' || !Number.isFinite(price) || price < 0) continue;
            currentCart.push({
                id,
                name: product.name,
                price,
                image: typeof product.image_url === 'string' ? product.image_url : '',
                ...getFulfillmentFlags(product),
                quantity
            });
        }

        const unavailableCount = productIds.length - currentCart.length;
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(currentCart));
        await writeRemoteCart(userId, currentCart);
        const notice = document.getElementById('cart-sync-status');
        if (unavailableCount > 0) {
            const message = `Из корзины удалено позиций: ${new Intl.NumberFormat('ru-RU').format(unavailableCount)}. Товары больше не доступны в каталоге.`;
            if (notice) {
                notice.textContent = message;
                notice.hidden = false;
            } else if (typeof window.showToast === 'function') {
                window.showToast(message, 'error', 5000);
            }
        } else if (notice) {
            notice.hidden = true;
        }
        return true;
    })().catch(error => {
        cartSyncUserId = null;
        reportCartSyncIssue(error);
        return false;
    });
    return cartSyncReady;
}

export async function persistCartToAccount(cart) {
    const ready = await initializeCartSync();
    if (!ready || !cartSyncUserId) return ready;
    try {
        await writeRemoteCart(cartSyncUserId, cart);
        return true;
    } catch (error) {
        reportCartSyncIssue(error);
        return false;
    }
}

function notify(message, type = 'success') {
    if (typeof window.showToast === 'function') {
        window.showToast(message, type);
    } else {
        window.alert(message);
    }
}

export function getFulfillmentFlags(product) {
    const shelfLifeMonths = Number(product?.shelf_life_months);
    const isPerishable = product?.is_perishable === true ||
        (Number.isFinite(shelfLifeMonths) && shelfLifeMonths > 0 && shelfLifeMonths <= 1);
    return {
        is_perishable: isPerishable,
        made_to_order: isPerishable || product?.made_to_order === true
    };
}

export async function addToCart(product) {
    const price = Number(product.price);
    if (product.id == null || !Number.isFinite(price) || price < 0 || typeof product.name !== 'string') {
        notify('Не удалось добавить товар: данные товара некорректны.', 'error');
        return;
    }

    try {
        await initializeCartSync();
        const stored = JSON.parse(localStorage.getItem('cart') || '[]');
        if (!Array.isArray(stored)) throw new Error('Invalid cart format');
        const cart = stored.filter(item =>
            item && item.id != null && typeof item.name === 'string' &&
            Number.isFinite(Number(item.price)) && Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0
        );
        const existing = cart.find(item => String(item.id) === String(product.id));
        if (existing && Number(existing.quantity) >= 99) {
            notify('В заказ можно добавить не более 99 единиц одного товара.', 'error');
            return;
        }
        const fulfillment = getFulfillmentFlags(product);
        if (existing) {
            existing.quantity = Number(existing.quantity) + 1;
            Object.assign(existing, fulfillment);
        }
        else cart.push({
            id: String(product.id),
            name: product.name,
            price,
            image: typeof product.image === 'string' ? product.image : '',
            ...fulfillment,
            quantity: 1
        });
        localStorage.setItem('cart', JSON.stringify(cart));
        await updateCartCount();
        const synced = await persistCartToAccount(cart);
        notify(synced
            ? 'Товар добавлен в корзину.'
            : 'Товар добавлен на этом устройстве; синхронизация аккаунта недоступна.',
        synced ? 'success' : 'error');
    } catch (error) {
        console.error('Cart item could not be saved:', error);
        notify('Не удалось сохранить корзину. Проверьте свободное место в браузере.', 'error');
    }
}

export async function addItemsToCart(products) {
    if (!Array.isArray(products) || products.length === 0) {
        notify('В заказе нет доступных товаров для добавления.', 'error');
        return false;
    }

    try {
        await initializeCartSync();
        const stored = JSON.parse(localStorage.getItem('cart') || '[]');
        if (!Array.isArray(stored)) throw new Error('Invalid cart format');
        const cart = stored.filter(item =>
            item && item.id != null && typeof item.name === 'string' &&
            Number.isFinite(Number(item.price)) && Number.isInteger(Number(item.quantity)) &&
            Number(item.quantity) > 0 && Number(item.quantity) <= 99
        );

        for (const product of products) {
            const price = Number(product?.price);
            const quantity = Number(product?.quantity);
            if (product?.id == null || typeof product.name !== 'string' ||
                !Number.isFinite(price) || price < 0 ||
                !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
                notify('Не удалось повторить заказ: в товаре некорректные данные.', 'error');
                return false;
            }

            const existing = cart.find(item => String(item.id) === String(product.id));
            const nextQuantity = Number(existing?.quantity || 0) + quantity;
            if (nextQuantity > 99) {
                notify('В корзине не может быть больше 99 единиц одного товара. Измените количество и попробуйте снова.', 'error');
                return false;
            }
            const fulfillment = getFulfillmentFlags(product);
            if (existing) {
                existing.name = product.name;
                existing.price = price;
                existing.image = typeof product.image === 'string' ? product.image : '';
                Object.assign(existing, fulfillment);
                existing.quantity = nextQuantity;
            } else {
                cart.push({
                    id: String(product.id),
                    name: product.name,
                    price,
                    image: typeof product.image === 'string' ? product.image : '',
                    ...fulfillment,
                    quantity
                });
            }
        }

        localStorage.setItem('cart', JSON.stringify(cart));
        await updateCartCount();
        const synced = await persistCartToAccount(cart);
        notify(synced
            ? 'Актуальные товары добавлены в корзину. Заказ не оформлен.'
            : 'Товары добавлены на этом устройстве; синхронизация аккаунта недоступна.',
        synced ? 'success' : 'error');
        return synced;
    } catch (error) {
        console.error('Order items could not be added to cart:', error);
        notify('Не удалось обновить корзину. Проверьте свободное место в браузере.', 'error');
        return false;
    }
}

export async function updateCartCount() {
    await initializeCartSync();
    let count = 0;
    try {
        const stored = JSON.parse(localStorage.getItem('cart') || '[]');
        if (!Array.isArray(stored)) throw new Error('Invalid cart format');
        count = stored.reduce((sum, item) => {
            const quantity = Number(item?.quantity);
            return Number.isInteger(quantity) && quantity > 0 ? sum + quantity : sum;
        }, 0);
    } catch (error) {
        console.error('Cart count could not be read:', error);
    }

    document.querySelectorAll('[data-cart-count]').forEach((badge) => {
        badge.textContent = String(count);
        badge.hidden = count === 0;
    });
}