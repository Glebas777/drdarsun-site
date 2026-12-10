function normalizeIngredients(value) {
    if (!Array.isArray(value) || value.length < 2 || value.length > 4) return null;

    const seen = new Set();
    const ingredients = [];
    for (const item of value) {
        const productId = item?.product_id == null ? '' : String(item.product_id);
        const percentage = Number(item?.percentage);
        if (!/^[A-Za-z0-9_-]{1,120}$/.test(productId) ||
            seen.has(productId) ||
            !Number.isInteger(percentage) ||
            percentage < 2 ||
            percentage > 99) return null;
        seen.add(productId);
        ingredients.push({ product_id: productId, percentage });
    }

    return ingredients.reduce((sum, item) => sum + item.percentage, 0) === 100
        ? ingredients
        : null;
}

function calculateAdvance(total, percentage = 30) {
    const amount = Number(total);
    if (!Number.isFinite(amount) || amount <= 0 ||
        !Number.isInteger(percentage) || percentage < 1 || percentage > 100) return null;
    return Math.round(amount * percentage) / 100;
}

function isValidPhone(value) {
    if (typeof value !== 'string' || value.length < 7 || value.length > 20 ||
        !/^[+0-9() -]+$/.test(value)) return false;
    const digits = value.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15;
}

module.exports = { normalizeIngredients, calculateAdvance, isValidPhone };
