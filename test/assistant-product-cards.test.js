const test = require('node:test');
const assert = require('node:assert/strict');
const buildAssistantProductCards = require('../assistant-product-cards');

const products = [
    {
        id: 'oil-1',
        name: 'Подсолнечное масло',
        category: 'Масла',
        description: 'Для салатов.',
        price: '450 ₽',
        price_value: 450,
        image_url: 'https://example.test/oil.png',
        made_to_order: true,
        is_perishable: true,
        shelf_life_months: 1
    },
    {
        id: 'urbech-1',
        name: 'Арахисовый урбеч',
        category: 'Пасты',
        description: 'Паста из арахиса.',
        price: '520 ₽',
        price_value: 520
    },
    {
        id: 'oil-2',
        name: 'Льняное масло',
        category: 'Масла',
        description: 'Для салатов.',
        price: '490 ₽',
        price_value: 490
    }
];

const details = products.map(({ id }) => ({ id }));

test('assistant recommendation cards carry trusted catalog details and are capped at three', () => {
    const cards = buildAssistantProductCards(products, details, 'Посоветуй масло для салата');

    assert.deepEqual(cards.map(product => product.id), ['oil-1', 'urbech-1', 'oil-2']);
    assert.equal(cards[0].priceValue, 450);
    assert.equal(cards[0].imageUrl, 'https://example.test/oil.png');
    assert.equal(cards[0].madeToOrder, true);
});

test('assistant comparison cards are limited to two and unrelated questions get no cards', () => {
    const cards = buildAssistantProductCards(products, details, 'Сравни эти товары');

    assert.equal(cards.length, 2);
    assert.deepEqual(buildAssistantProductCards(products, details, 'Как оформить заказ?'), []);
});
