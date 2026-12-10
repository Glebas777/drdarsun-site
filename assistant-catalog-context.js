const STOP_WORDS = new Set([
    'без', 'быть', 'ваш', 'ваша', 'ваши', 'где', 'для', 'если', 'или', 'как',
    'какой', 'какая', 'какие', 'мне', 'можно', 'надо', 'наш', 'наша', 'наши',
    'нас', 'него', 'нее', 'нет', 'они', 'оно', 'это', 'этот', 'эта', 'эти',
    'под', 'про', 'просто', 'пожалуйста', 'что', 'чем', 'чтобы', 'есть'
]);

function stemWord(word) {
    if (word.length < 5) return word;
    return word.replace(
        /(?:иями|ями|ами|ого|ему|ыми|ими|ая|яя|ое|ее|ые|ие|ой|ый|ий|ым|им|ом|ем|ам|ям|ах|ях|ов|ев|ей|а|я|ы|и|о|е|у|ю)$/u,
        ''
    );
}

function getSearchTerms(value) {
    return new Set(
        (String(value || '').toLocaleLowerCase('ru').replace(/ё/g, 'е').match(/[a-zа-я0-9]{3,}/gu) || [])
            .filter(word => !STOP_WORDS.has(word))
            .map(stemWord)
            .filter(Boolean)
    );
}

function buildAssistantCatalogContext(products, message) {
    const catalog = Array.isArray(products) ? products : [];
    const queryTerms = getSearchTerms(message);
    const rankedProducts = catalog.map((product, index) => {
        const nameTerms = getSearchTerms(product.name);
        const categoryTerms = getSearchTerms(product.category);
        const descriptionTerms = getSearchTerms(product.description);
        let score = 0;

        for (const term of queryTerms) {
            if (nameTerms.has(term)) score += 5;
            else if (categoryTerms.has(term)) score += 3;
            else if (descriptionTerms.has(term)) score += 1;
        }

        return { product, index, score };
    });

    return {
        totalProducts: catalog.length,
        index: catalog.map(product => ({
            name: product.name,
            category: product.category,
            price: product.price,
            madeToOrder: product.made_to_order === true,
            perishable: product.is_perishable === true,
            shelfLifeMonths: product.shelf_life_months
        })),
        details: rankedProducts
            .filter(item => item.score > 0)
            .sort((left, right) => right.score - left.score || left.index - right.index)
            .slice(0, 8)
            .map(({ product }) => ({
                id: product.id,
                name: product.name,
                category: product.category,
                price: product.price,
                description: product.description,
                madeToOrder: product.made_to_order === true,
                perishable: product.is_perishable === true,
                shelfLifeMonths: product.shelf_life_months
            }))
    };
}

module.exports = buildAssistantCatalogContext;
