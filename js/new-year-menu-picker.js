const options = {
    product: [
        {
            title: 'Масло холодного отжима',
            description: 'Смешай столовую ложку масла с чайной ложкой лимонного сока и щепоткой соли — получится быстрая заправка.',
            href: 'catalog.html?type=oil',
            linkText: 'Смотреть масла'
        },
        {
            title: 'Урбеч',
            description: 'Подавай с ломтиками яблока или груши; мёд добавь отдельно в свою порцию.',
            href: 'catalog.html?type=urbech',
            linkText: 'Смотреть урбеч и пасты'
        },
        {
            title: 'Хумус',
            description: 'Поставь его в центр стола как дип и подай с хлебом или нарезанными овощами.',
            href: 'catalog.html?type=hummus',
            linkText: 'Смотреть закуски'
        },
        {
            title: 'Растительный напиток',
            description: 'Подогрей напиток и добавь корицу по вкусу для простого зимнего угощения.',
            href: 'catalog.html?type=milk',
            linkText: 'Смотреть напитки'
        }
    ],
    idea: [
        {
            title: 'Заправка за минуту',
            description: 'Масло, лимонный сок и щепотка соли — смешай и добавь к салату перед подачей.',
            href: 'catalog.html?type=oil',
            linkText: 'Подобрать масло'
        },
        {
            title: 'Фрукты с урбечом',
            description: 'Нарежь яблоко или грушу, добавь ложку урбеча и немного мёда в отдельную порцию.',
            href: 'catalog.html?type=urbech',
            linkText: 'Подобрать урбеч'
        },
        {
            title: 'Овощной дип',
            description: 'Подавай хумус с морковными палочками, огурцом или кусочками хлеба.',
            href: 'catalog.html?type=hummus',
            linkText: 'Подобрать закуску'
        },
        {
            title: 'Масло к запечённым овощам',
            description: 'Добавь немного масла к уже готовым тёплым овощам, чтобы сохранить его вкус.',
            href: 'catalog.html?type=oil',
            linkText: 'Подобрать масло'
        },
        {
            title: 'Тост к чаю',
            description: 'Намажь тост тонким слоем урбеча, сверху положи ломтики груши.',
            href: 'catalog.html?type=urbech',
            linkText: 'Подобрать пасту'
        },
        {
            title: 'Пряный напиток',
            description: 'Подогрей растительный напиток и добавь щепотку корицы — готово.',
            href: 'catalog.html?type=milk',
            linkText: 'Подобрать напиток'
        }
    ]
};

function showResult(result, option) {
    const description = document.createElement('p');
    description.textContent = `${option.title}. ${option.description}`;

    const link = document.createElement('a');
    link.href = option.href;
    link.textContent = option.linkText;

    result.replaceChildren(description, link);
}

document.querySelectorAll('[data-holiday-spin]').forEach(button => {
    const type = button.dataset.holidaySpin;
    const wheel = document.querySelector(`[data-holiday-wheel="${type}"]`);
    const result = document.querySelector(`[data-holiday-result="${type}"]`);
    const choices = options[type];

    if (!wheel || !result || !choices) return;

    button.addEventListener('click', () => {
        if (button.disabled) return;

        const index = Math.floor(Math.random() * choices.length);
        const choice = choices[index];
        const currentRotation = Number(wheel.dataset.rotation || 0);
        const segmentCenter = (index + 0.5) * 360 / choices.length;
        const adjustment = (360 - segmentCenter - currentRotation % 360 + 360) % 360;
        const finalRotation = currentRotation + 5 * 360 + adjustment;

        wheel.dataset.rotation = String(finalRotation);
        wheel.style.transform = `rotate(${finalRotation}deg)`;
        button.disabled = true;

        const finishSpin = () => {
            showResult(result, choice);
            button.disabled = false;
        };

        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            finishSpin();
            return;
        }

        const fallbackTimer = window.setTimeout(finishSpin, 3100);
        wheel.addEventListener('transitionend', event => {
            if (event.propertyName !== 'transform') return;
            window.clearTimeout(fallbackTimer);
            finishSpin();
        }, { once: true });
    });
});
