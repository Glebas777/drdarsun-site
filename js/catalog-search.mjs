const STOP_WORDS = new Set(['для', 'и', 'или', 'на', 'в', 'по', 'с', 'к', 'из', 'от', 'the', 'a', 'an']);
const SEARCH_SYNONYMS = {
    салат: ['заправка', 'холодный', 'оливковый', 'льняный', 'виноградный'],
    заправка: ['салат', 'масло', 'холодный'],
    завтрак: ['урбеч', 'паста', 'мёд', 'тост'],
    тост: ['урбеч', 'паста', 'хумус'],
    сладкий: ['мёд', 'урбеч', 'паста'],
    чай: ['урбеч', 'паста', 'мёд'],
    перекус: ['урбеч', 'паста', 'фрукты'],
    готовка: ['масло', 'жарка'],
    орех: ['миндаль', 'грецкий', 'макадамия', 'паста'],
    уход: ['косметический', 'жожоба'],
    подарок: ['масло', 'урбеч', 'набор']
};
const RUSSIAN_ENDINGS = [
    'иями', 'ями', 'ами', 'ого', 'ему', 'ому', 'ыми', 'ими', 'ая', 'яя', 'ое', 'ее',
    'ые', 'ие', 'ой', 'ий', 'ый', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ов', 'ев', 'ей',
    'ы', 'и', 'а', 'я', 'у', 'ю', 'е', 'о'
];

export function normalizeCatalogToken(value) {
    let token = String(value ?? '')
        .normalize('NFKC')
        .toLocaleLowerCase('ru-RU')
        .replaceAll('ё', 'е');
    if (/^[а-я]+$/u.test(token)) {
        const ending = RUSSIAN_ENDINGS.find(suffix => token.endsWith(suffix) && token.length - suffix.length >= 3);
        if (ending) token = token.slice(0, -ending.length);
    }
    return token;
}

function tokenize(value) {
    return String(value ?? '')
        .normalize('NFKC')
        .toLocaleLowerCase('ru-RU')
        .replaceAll('ё', 'е')
        .split(/[^\p{L}\p{N}]+/u)
        .map(normalizeCatalogToken)
        .filter(token => token.length > 1 && !STOP_WORDS.has(token));
}

function getSearchableText(product) {
    return [
        product?.name,
        product?.description,
        product?.category,
        product?.volume,
        product?.packaging_type,
        product?.pressing_type
    ].filter(Boolean).join(' ');
}

function isWithinEditDistance(left, right, limit) {
    if (Math.abs(left.length - right.length) > limit) return false;
    let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
        const current = [leftIndex];
        let rowMinimum = leftIndex;
        for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
            const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
            const distance = Math.min(
                previous[rightIndex] + 1,
                current[rightIndex - 1] + 1,
                previous[rightIndex - 1] + substitutionCost
            );
            current.push(distance);
            rowMinimum = Math.min(rowMinimum, distance);
        }
        if (rowMinimum > limit) return false;
        previous = current;
    }
    return previous[right.length] <= limit;
}

function tokenMatches(queryToken, productToken) {
    if (queryToken === productToken || productToken.startsWith(queryToken) || queryToken.startsWith(productToken)) {
        return true;
    }
    if (queryToken.length < 4 || productToken.length < 4) return false;
    const distanceLimit = queryToken.length >= 8 ? 2 : 1;
    return isWithinEditDistance(queryToken, productToken, distanceLimit);
}

function getIntentTerms(queryToken) {
    return Object.entries(SEARCH_SYNONYMS)
        .filter(([intent]) => tokenMatches(queryToken, normalizeCatalogToken(intent)))
        .flatMap(([, terms]) => terms.map(normalizeCatalogToken));
}

export function matchesCatalogQuery(product, query) {
    const queryTokens = tokenize(query);
    if (!queryTokens.length) return true;

    const productTokens = new Set(tokenize(getSearchableText(product)));

    return queryTokens.every(queryToken => {
        const candidates = [queryToken, ...getIntentTerms(queryToken)];
        return candidates.some(candidate =>
            [...productTokens].some(productToken => tokenMatches(candidate, productToken))
        );
    });
}

export function getCatalogSuggestions(products, query, limit = 6) {
    const normalizedQuery = String(query ?? '').trim();
    const maxSuggestions = Number.isSafeInteger(limit) && limit > 0 ? limit : 6;
    if (!normalizedQuery) return [];

    const seen = new Set();
    return products
        .filter(product => matchesCatalogQuery(product, normalizedQuery))
        .filter(product => {
            const key = String(product?.id ?? product?.name ?? '');
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .slice(0, maxSuggestions);
}

export function getCatalogQuerySuggestion(products, query) {
    const originalTerms = String(query ?? '').match(/[\p{L}\p{N}]+/gu) || [];
    const queryTokens = originalTerms.map(normalizeCatalogToken);
    if (!queryTokens.length) return '';

    const vocabulary = new Map();
    for (const product of products) {
        const terms = getSearchableText(product).match(/[\p{L}\p{N}]+/gu) || [];
        for (const term of terms) {
            const normalized = normalizeCatalogToken(term);
            if (normalized.length < 4) continue;
            const current = vocabulary.get(normalized);
            if (current) current.count += 1;
            else vocabulary.set(normalized, { text: term, count: 1 });
        }
    }

    let changed = false;
    const correctedTerms = originalTerms.map((term, index) => {
        const token = queryTokens[index];
        if (token.length < 4 || [...vocabulary.keys()].some(candidate =>
            candidate === token || candidate.startsWith(token) || token.startsWith(candidate)
        )) return term;

        const distanceLimit = token.length >= 8 ? 3 : 2;
        const match = [...vocabulary.entries()]
            .filter(([candidate]) => isWithinEditDistance(token, candidate, distanceLimit))
            .sort(([left, leftData], [right, rightData]) =>
                isWithinEditDistance(token, left, 1) !== isWithinEditDistance(token, right, 1)
                    ? isWithinEditDistance(token, left, 1) ? -1 : 1
                    : Math.abs(token.length - left.length) - Math.abs(token.length - right.length) ||
                        rightData.count - leftData.count
            )[0];
        if (!match) return term;
        changed = true;
        return match[1].text;
    });

    if (!changed) return '';
    const suggestion = correctedTerms.join(' ');
    return products.some(product => matchesCatalogQuery(product, suggestion)) ? suggestion : '';
}
