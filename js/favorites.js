import { supabase } from './supabase-client.js?v=site-auth-2';
import { clearGuestFavorites, getGuestFavoriteIds } from './guest-favorites.mjs';

export async function getFavoriteIds(userId) {
    const { data, error } = await supabase
        .from('favorites')
        .select('product_id')
        .eq('user_id', userId)
        .abortSignal(AbortSignal.timeout(8000));
    if (error) throw error;
    return new Set((data || []).map(item => String(item.product_id)));
}

export async function toggleFavorite(userId, productId) {
    const normalizedId = String(productId);
    const { data: existing, error: lookupError } = await supabase
        .from('favorites')
        .select('product_id')
        .eq('user_id', userId)
        .eq('product_id', normalizedId)
        .maybeSingle();
    if (lookupError) throw lookupError;

    if (existing) {
        const { error } = await supabase
            .from('favorites')
            .delete()
            .eq('user_id', userId)
            .eq('product_id', normalizedId);
        if (error) throw error;
        return false;
    }

    const { error } = await supabase.from('favorites').insert({
        user_id: userId,
        product_id: normalizedId
    });
    if (error) throw error;
    return true;
}

export async function getFavoriteProducts(userId) {
    const ids = await getFavoriteIds(userId);
    if (ids.size === 0) return [];

    const { data, error } = await supabase
        .from('products')
        .select('id,name,price,description,image_url,category')
        .in('id', [...ids])
        .abortSignal(AbortSignal.timeout(8000));
    if (error) throw error;
    return data || [];
}

export async function mergeGuestFavorites(userId) {
    if (!userId) throw new TypeError('Для переноса избранного нужен активный аккаунт.');
    const guestIds = getGuestFavoriteIds();
    if (!guestIds.size) return 0;

    const { data: products, error: productsError } = await supabase
        .from('products')
        .select('id')
        .in('id', [...guestIds])
        .abortSignal(AbortSignal.timeout(8000));
    if (productsError) throw productsError;
    const validIds = new Set((products || []).map(product => String(product.id)));
    const currentIds = await getFavoriteIds(userId);
    const newIds = [...validIds].filter(id => !currentIds.has(id));

    if (newIds.length) {
        const { error } = await supabase.from('favorites').upsert(
            newIds.map(productId => ({ user_id: userId, product_id: productId })),
            { onConflict: 'user_id,product_id', ignoreDuplicates: true }
        );
        if (error) throw error;
    }

    clearGuestFavorites();
    return newIds.length;
}
