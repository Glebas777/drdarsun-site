const test = require('node:test');
const assert = require('node:assert/strict');
const buildAssistantCatalogContext = require('../assistant-catalog-context');

const products = [
    {
        id: 'oil-1',
        name: 'Подсолнечное масло',
        category: 'Масла',
        price: '450 ₽',
        description: 'Подходит для салатов и холодных блюд.',
        made_to_order: true,
        is_perishable: true,
        shelf_life_months: 1
    },
    {
        id: 'urbech-1',
        name: 'Арахисовый урбеч',
        category: 'Пасты',
        price: '520 ₽',
        description: 'Паста из арахиса.',
        made_to_order: false,
        is_perishable: false,
        shelf_life_months: 6
    }
];

test('assistant catalog context includes compact index and relevant details only', () => {
    const context = buildAssistantCatalogContext(products, 'Посоветуй масло для салата');

    assert.equal(context.totalProducts, 2);
    assert.deepEqual(context.details.map(product => product.name), ['Подсолнечное масло']);
    assert.equal(context.details[0].id, 'oil-1');
    assert.equal('description' in context.index[0], false);
    assert.equal(context.index[0].madeToOrder, true);
    assert.equal(context.details[0].description, products[0].description);
});

test('assistant catalog context does not attach arbitrary product descriptions to unmatched questions', () => {
    const context = buildAssistantCatalogContext(products, 'Как устроена доставка?');

    assert.equal(context.details.length, 0);
    assert.equal(context.index.length, products.length);
});

test('assistant catalog context caps detailed products and reduces serialized prompt data', () => {
    const largeCatalog = Array.from({ length: 100 }, (_, index) => ({
        name: `Масло холодного отжима ${index}`,
        category: 'Масла',
        price: '450 ₽',
        description: 'Подробное описание продукта. '.repeat(14).slice(0, 400),
        made_to_order: true,
        is_perishable: true,
        shelf_life_months: 1
    }));
    const context = buildAssistantCatalogContext(largeCatalog, 'Расскажи про масло');

    assert.equal(context.details.length, 8);
    assert.ok(JSON.stringify(context).length < JSON.stringify(largeCatalog).length * 0.6);
});
