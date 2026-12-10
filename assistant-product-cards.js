const PRODUCT_ACTION_PATTERN = /подбер|посовет|порекоменд|рекоменд|выбр|сравн|отлич|разниц|подойд|что\s+(?:взять|купить)|какой.{0,30}лучше/iu;
const PRODUCT_COMPARE_PATTERN = /сравн|отлич|разниц|какой.{0,30}лучше/iu;

function buildAssistantProductCards(products, rankedDetails, message) {
    if (!PRODUCT_ACTION_PATTERN.test(String(message || '')) || !Array.isArray(rankedDetails)) return [];

    const productsById = new Map(
        (Array.isArray(products) ? products : [])
            .filter(product => product && product.id != null)
            .map(product => [String(product.id), product])
    );
    const limit = PRODUCT_COMPARE_PATTERN.test(String(message || '')) ? 2 : 3;

    return rankedDetails
        .map(detail => productsById.get(String(detail?.id)))
        .filter(product => product && typeof product.name === 'string' && product.name.trim())
        .slice(0, limit)
        .map(product => ({
            id: String(product.id),
            name: product.name.slice(0, 120),
            category: String(product.category || '').slice(0, 80),
            description: String(product.description || '').slice(0, 240),
            price: String(product.price || 'цена не указана').slice(0, 60),
            priceValue: Number.isFinite(product.price_value) && product.price_value >= 0
                ? product.price_value
                : null,
            imageUrl: String(product.image_url || '').slice(0, 800),
            madeToOrder: product.made_to_order === true,
            isPerishable: product.is_perishable === true,
            shelfLifeMonths: Number.isFinite(product.shelf_life_months)
                ? product.shelf_life_months
                : null
        }));
}

module.exports = buildAssistantProductCards;
