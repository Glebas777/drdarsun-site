const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function listHtmlFiles(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const absolutePath = path.join(directory, entry.name);
        if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : listHtmlFiles(absolutePath);
        return entry.isFile() && entry.name.endsWith('.html') ? [absolutePath] : [];
    });
}

test('every page uses an SVG icon, not text, for the cart action', () => {
    const root = path.join(__dirname, '..');
    const pages = listHtmlFiles(root);
    const invalidPages = pages.filter(file => {
        const html = fs.readFileSync(file, 'utf8');
        return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
            .filter(([, attributes]) =>
                /\bclass=["'][^"']*\bicon-btn\b[^"']*["']/i.test(attributes) &&
                /\bhref=["'][^"']*cart\.html[^"']*["']/i.test(attributes))
            .some(([, , content]) => {
                const visibleText = content
                    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
                    .replace(/<[^>]*>/g, '')
                    .replace(/&nbsp;|&#160;/gi, '')
                    .trim();
                return !/<svg\b/i.test(content) || visibleText.length > 0;
            });
    }).map(file => path.relative(root, file));

    assert.deepEqual(invalidPages, []);
});

test('the storefront and encyclopedia cover every product family', () => {
    const root = path.join(__dirname, '..');
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const encyclopedia = fs.readFileSync(path.join(root, 'oil-catalog.html'), 'utf8');

    for (const productType of ['oil', 'urbech', 'hummus', 'milk', 'other']) {
        assert.ok(home.includes(`catalog.html?type=${productType}`), `Homepage is missing the ${productType} category`);
    }

    for (const guideClass of ['--oil', '--paste', '--hummus', '--drink']) {
        assert.ok(encyclopedia.includes(`product-guide__card${guideClass}`), `Product guide is missing ${guideClass}`);
    }
});

test('homepage keeps actionable everyday recipe and urbech storage advice', () => {
    const root = path.join(__dirname, '..');
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

    assert.match(home, /home-holiday-guide-title/);
    assert.match(home, /ИДЕИ НА КАЖДЫЙ ДЕНЬ/);
    assert.match(home, /Что приготовить с нашими продуктами/);
    assert.match(home, /Свёкла, груша и масло/);
    assert.match(home, /Урбеч, мёд и фрукты/);
    assert.match(home, /Как хранить урбеч после вскрытия/);
    assert.match(home, /catalog\.html\?type=urbech/);
    assert.match(home, /Срок и место хранения зависят от состава/);
});

test('homepage illustrations, interactive widgets, and recipes remain active', () => {
    const root = path.join(__dirname, '..');
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const activeHome = home.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gu, '');

    assert.match(activeHome, /new-year-site-strip/);
    assert.match(activeHome, /data-holiday-comic/);
    assert.match(activeHome, /data-seed-cartoon/);
    assert.match(activeHome, /home-holiday-picker/);
    assert.match(activeHome, /id="catch-game-toggle"/);
    assert.match(activeHome, /js\/new-year-menu-picker\.js/);
    assert.match(activeHome, /js\/seed-cartoon\.js/);
    assert.match(activeHome, /js\/new-year-comic\.js/);
    assert.match(activeHome, /js\/catch-seeds-game\.js/);
    assert.match(activeHome, /data-kitchen-open="beet-salad"/);
    assert.match(activeHome, /data-kitchen-open="urbech-fruit"/);
    assert.match(activeHome, /data-kitchen-open="hummus-dip"/);
    assert.match(activeHome, /js\/kitchen-mode\.js/);
});
