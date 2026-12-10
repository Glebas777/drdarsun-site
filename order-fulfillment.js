function getProductFulfillment(product) {
    const shelfLifeMonths = Number(product?.shelf_life_months);
    const isShortLived = Number.isFinite(shelfLifeMonths) &&
        shelfLifeMonths > 0 &&
        shelfLifeMonths <= 1;
    const isPerishable = product?.is_perishable === true || isShortLived;

    return {
        is_perishable: isPerishable,
        made_to_order: isPerishable || product?.made_to_order === true
    };
}

module.exports = { getProductFulfillment };
