const routes = {
    oil: {
        label: 'Растительное масло',
        steps: [
            ['Выбирают сырьё', 'У каждого масла своя основа: семена, орехи или мякоть плода. Свойства зависят от вида и качества сырья.'],
            ['Получают масло', 'Для масел холодного отжима применяют механическое прессование без нагрева продукта до высоких температур. Точные параметры зависят от сырья и оборудования.'],
            ['Готовят к продаже', 'Готовое масло разливают и маркируют. Состав, объём и условия хранения конкретной партии указаны на упаковке.']
        ]
    },
    urbech: {
        label: 'Урбеч',
        steps: [
            ['Подготавливают семена или орехи', 'Для пасты выбирают сырьё и проверяют его соответствие рецептуре. Конкретный состав зависит от продукта.'],
            ['Измельчают до пасты', 'Медленный помол разрушает структуру семян и высвобождает содержащиеся в них масла. Помол влияет на густоту и ощущение текстуры.'],
            ['Проверяют состав и маркировку', 'Добавки указывают в составе. Аллергены, масса нетто и условия хранения должны быть проверены на этикетке.']
        ]
    },
    hummus: {
        label: 'Хумус',
        steps: [
            ['Готовят нут', 'Нут обычно замачивают и отваривают до мягкости. Время приготовления зависит от сырья и выбранного способа.'],
            ['Измельчают и смешивают', 'Нут измельчают; тахини, масло, лимон и специи добавляют только по конкретному рецепту.'],
            ['Указывают состав и хранение', 'Рецептуры отличаются. Перед покупкой проверьте ингредиенты, аллергены и температурный режим на упаковке.']
        ]
    },
    drink: {
        label: 'Растительный напиток',
        steps: [
            ['Подбирают основу', 'Орехи, семена или злаки могут использоваться как растительное сырьё. Доля и точный вид основы зависят от рецепта.'],
            ['Измельчают и смешивают', 'Сырьё смешивают с водой; напиток могут фильтровать или дополнительно обрабатывать в зависимости от технологии.'],
            ['Маркируют продукт', 'Добавки, условия хранения и срок после вскрытия зависят от конкретного состава и должны быть указаны производителем.']
        ]
    }
};

const routeButtons = [...document.querySelectorAll('[data-production-route]')];
const routeLabel = document.getElementById('production-story-route');
const stepTitle = document.getElementById('production-story-title');
const stepText = document.getElementById('production-story-text');
const stepCount = document.getElementById('production-story-count');
const progress = document.getElementById('production-story-progress');
const previousButton = document.getElementById('production-story-previous');
const nextButton = document.getElementById('production-story-next');
let selectedRoute = 'oil';
let selectedStep = 0;

function renderStory() {
    const route = routes[selectedRoute];
    const [title, text] = route.steps[selectedStep];
    routeLabel.textContent = route.label;
    stepTitle.textContent = title;
    stepText.textContent = text;
    stepCount.textContent = `Этап ${selectedStep + 1} из ${route.steps.length}`;
    progress.style.width = `${((selectedStep + 1) / route.steps.length) * 100}%`;
    progress.parentElement.setAttribute('aria-valuenow', String(selectedStep + 1));
    previousButton.disabled = selectedStep === 0;
    nextButton.disabled = selectedStep === route.steps.length - 1;
}

routeButtons.forEach(button => {
    button.addEventListener('click', () => {
        selectedRoute = button.dataset.productionRoute;
        selectedStep = 0;
        routeButtons.forEach(option => {
            option.setAttribute('aria-pressed', String(option === button));
        });
        renderStory();
    });
});
previousButton?.addEventListener('click', () => {
    if (selectedStep > 0) {
        selectedStep -= 1;
        renderStory();
    }
});
nextButton?.addEventListener('click', () => {
    if (selectedStep < routes[selectedRoute].steps.length - 1) {
        selectedStep += 1;
        renderStory();
    }
});
if (routeLabel && stepTitle && stepText && stepCount && progress && previousButton && nextButton) renderStory();
