const searchInput = document.getElementById('oil-search');
const cards = [...document.querySelectorAll('.oil-card')];
const count = document.getElementById('oil-count');
const categoryButtons = [...document.querySelectorAll('[data-encyclopedia-filter]')];
const flavorButtons = [...document.querySelectorAll('[data-oil-flavor]')];
let selectedKind = 'all';
let selectedFlavor = 'all';
const flavorOilIds = {
    green: new Set(['olive', 'avocado']),
    nutty: new Set(['almond', 'macadamia']),
    light: new Set(['grape']),
    bold: new Set(['olive', 'walnut', 'pumpkin'])
};

function updateOilCatalog() {
    const query = searchInput?.value.trim().toLocaleLowerCase('ru-RU') ?? '';
    let visible = 0;

    cards.forEach(card => {
        const haystack = `${card.dataset.oil || ''} ${card.textContent || ''}`.toLocaleLowerCase('ru-RU');
        const kind = card.dataset.kind || 'oil';
        const matchesFlavor = selectedFlavor === 'all' ||
            (kind === 'oil' && flavorOilIds[selectedFlavor]?.has(card.id));
        const matches = matchesFlavor && (selectedKind === 'all' || kind === selectedKind) &&
            (!query || haystack.includes(query));
        card.hidden = !matches;
        if (matches) visible += 1;
    });

    if (count) {
        const noun = selectedKind === 'oil' ? 'масел' :
            selectedKind === 'all' ? 'материалов' : 'материалов';
        count.textContent = visible === cards.length && selectedKind === 'all' && !query
            ? `${visible} ${noun}`
            : `Найдено: ${visible}`;
    }
}

searchInput?.addEventListener('input', updateOilCatalog);
categoryButtons.forEach(button => {
    button.addEventListener('click', () => {
        selectedKind = button.dataset.encyclopediaFilter || 'all';
        selectedFlavor = 'all';
        categoryButtons.forEach(option => {
            option.setAttribute('aria-pressed', String(option === button));
        });
        flavorButtons.forEach(option => {
            option.setAttribute('aria-pressed', String(option.dataset.oilFlavor === 'all'));
        });
        updateOilCatalog();
    });
});
flavorButtons.forEach(button => {
    button.addEventListener('click', () => {
        selectedFlavor = button.dataset.oilFlavor || 'all';
        selectedKind = 'oil';
        categoryButtons.forEach(option => {
            option.setAttribute('aria-pressed', String(option.dataset.encyclopediaFilter === 'oil'));
        });
        flavorButtons.forEach(option => {
            option.setAttribute('aria-pressed', String(option === button));
        });
        updateOilCatalog();
        const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        document.getElementById('oil-grid')?.scrollIntoView({
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
            block: 'start'
        });
    });
});
updateOilCatalog();
