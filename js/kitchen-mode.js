const recipes = {
    'beet-salad': {
        title: 'Свёкла, груша и масло',
        portions: 2,
        ingredients: [
            { amount: 1, unit: 'крупная', name: 'запечённая свёкла' },
            { amount: 1, unit: 'шт.', name: 'груша' },
            { amount: 1, unit: 'горсть', name: 'салатные листья' },
            { amount: 1, unit: 'ст. л.', name: 'растительное масло' },
            { amount: 1, unit: 'ч. л.', name: 'лимонный сок' },
            { amount: 1, unit: 'щепотка', name: 'соль' }
        ],
        steps: [
            { title: 'Подготовьте основу', text: 'Заранее запеките свёклу до мягкости и дайте ей остыть. Время зависит от размера овоща и духовки.' },
            { title: 'Нарежьте продукты', text: 'Нарежьте свёклу и грушу удобными ломтиками, салатные листья промойте и обсушите.' },
            { title: 'Смешайте заправку', text: 'Соедините масло, лимонный сок и соль. Выбирайте пищевое масло и сверяйтесь с его маркировкой.' },
            { title: 'Соберите салат', text: 'Разложите листья, добавьте свёклу и грушу, заправьте непосредственно перед подачей. Если есть время, дайте заправке распределиться 2 минуты.', timerSeconds: 120 }
        ]
    },
    'urbech-fruit': {
        title: 'Урбеч, мёд и фрукты',
        portions: 2,
        ingredients: [
            { amount: 2, unit: 'шт.', name: 'яблока или груши' },
            { amount: 2, unit: 'ст. л.', name: 'урбеча' },
            { amount: 2, unit: 'ломтика', name: 'тостового хлеба, по желанию' },
            { amount: 2, unit: 'ч. л.', name: 'мёда, по желанию' }
        ],
        steps: [
            { title: 'Проверьте состав', text: 'Выберите пасту с учётом ингредиентов и возможных аллергенов. Перед подачей перемешайте её чистой сухой ложкой.' },
            { title: 'Подготовьте подачу', text: 'Нарежьте фрукты. Тосты подайте отдельно, чтобы их можно было макать в пасту.' },
            { title: 'Добавьте сладость', text: 'Если хотите, смешайте мёд с отдельной порцией урбеча. Не добавляйте его в общую банку.' }
        ]
    },
    'hummus-dip': {
        title: 'Хумус и овощи',
        portions: 2,
        ingredients: [
            { amount: 200, unit: 'г', name: 'хумуса' },
            { amount: 1, unit: 'шт.', name: 'огурца' },
            { amount: 1, unit: 'шт.', name: 'моркови' },
            { amount: 2, unit: 'ломтика', name: 'хлеба, по желанию' }
        ],
        steps: [
            { title: 'Проверьте состав', text: 'Проверьте упаковку хумуса и возможные аллергены. Используйте чистую сухую ложку.' },
            { title: 'Подготовьте овощи', text: 'Вымойте огурец и морковь, нарежьте их удобными палочками. Хлеб можно подать отдельно.' },
            { title: 'Соберите подачу', text: 'Переложите хумус в небольшую миску и подайте с овощами и хлебом.' }
        ]
    }
};

const modal = document.getElementById('recipe-kitchen-modal');
const recipeTitle = document.getElementById('kitchen-recipe-title');
const ingredientsList = document.getElementById('kitchen-ingredients');
const portionsInput = document.getElementById('kitchen-portions');
const stepTitle = document.getElementById('kitchen-step-title');
const stepText = document.getElementById('kitchen-step-text');
const stepCount = document.getElementById('kitchen-step-count');
const previousButton = document.getElementById('kitchen-previous');
const nextButton = document.getElementById('kitchen-next');
const timerPanel = document.getElementById('kitchen-timer');
const timerStatus = document.getElementById('kitchen-timer-status');
const timerToggle = document.getElementById('kitchen-timer-toggle');
const timerReset = document.getElementById('kitchen-timer-reset');
let currentRecipe;
let currentStep = 0;
let timerInterval;
let timerRemaining = 0;
let timerRunning = false;
let lastTrigger;

function formatAmount(amount) {
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(amount);
}

function renderIngredients() {
    if (!currentRecipe || !ingredientsList) return;
    const portions = Number(portionsInput.value);
    const factor = portions / currentRecipe.portions;
    ingredientsList.replaceChildren();
    currentRecipe.ingredients.forEach(ingredient => {
        const item = document.createElement('li');
        const amount = document.createElement('strong');
        amount.textContent = `${formatAmount(ingredient.amount * factor)} ${ingredient.unit}`;
        item.append(amount, document.createTextNode(` ${ingredient.name}`));
        ingredientsList.appendChild(item);
    });
}

function formatTimer(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function stopTimer(reset = true) {
    clearInterval(timerInterval);
    timerInterval = undefined;
    timerRunning = false;
    timerToggle.textContent = 'Запустить таймер';
    if (reset) {
        timerRemaining = currentRecipe?.steps[currentStep]?.timerSeconds || 0;
        timerStatus.textContent = timerRemaining
            ? `До подачи: ${formatTimer(timerRemaining)}`
            : 'На этом шаге таймер не нужен.';
    }
}

function renderStep() {
    if (!currentRecipe) return;
    const step = currentRecipe.steps[currentStep];
    stepTitle.textContent = step.title;
    stepText.textContent = step.text;
    stepCount.textContent = `Шаг ${currentStep + 1} из ${currentRecipe.steps.length}`;
    previousButton.disabled = currentStep === 0;
    nextButton.disabled = currentStep === currentRecipe.steps.length - 1;
    timerPanel.hidden = !step.timerSeconds;
    stopTimer();
}

function openKitchen(recipeId, trigger) {
    currentRecipe = recipes[recipeId];
    if (!currentRecipe || !modal) return;
    currentStep = 0;
    portionsInput.value = String(currentRecipe.portions);
    recipeTitle.textContent = currentRecipe.title;
    lastTrigger = trigger;
    renderIngredients();
    renderStep();
    modal.hidden = false;
    document.body.classList.add('kitchen-mode-open');
    modal.querySelector('[data-kitchen-close]')?.focus();
}

function closeKitchen() {
    if (!modal) return;
    stopTimer();
    modal.hidden = true;
    document.body.classList.remove('kitchen-mode-open');
    lastTrigger?.focus();
}

document.querySelectorAll('[data-kitchen-open]').forEach(button => {
    button.addEventListener('click', () => openKitchen(button.dataset.kitchenOpen, button));
});
modal?.addEventListener('click', event => {
    if (event.target === modal ||
        (event.target instanceof Element && event.target.closest('[data-kitchen-close]'))) {
        closeKitchen();
    }
});
document.addEventListener('keydown', event => {
    if (!modal || modal.hidden) return;
    if (event.key === 'Escape') {
        closeKitchen();
        return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...modal.querySelectorAll('button:not([disabled]), input:not([disabled])')];
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
});

portionsInput?.addEventListener('input', () => {
    const portions = Number(portionsInput.value);
    if (Number.isInteger(portions) && portions >= 1 && portions <= 12) renderIngredients();
});
portionsInput?.addEventListener('change', () => {
    portionsInput.value = String(Math.min(12, Math.max(1, Number(portionsInput.value) || 1)));
    renderIngredients();
});
previousButton?.addEventListener('click', () => {
    if (currentStep > 0) {
        currentStep -= 1;
        renderStep();
    }
});
nextButton?.addEventListener('click', () => {
    if (currentRecipe && currentStep < currentRecipe.steps.length - 1) {
        currentStep += 1;
        renderStep();
    }
});
timerToggle?.addEventListener('click', () => {
    if (timerRunning) {
        clearInterval(timerInterval);
        timerInterval = undefined;
        timerRunning = false;
        timerToggle.textContent = 'Продолжить';
        return;
    }
    if (!timerRemaining) return;
    timerRunning = true;
    timerToggle.textContent = 'Пауза';
    timerInterval = window.setInterval(() => {
        timerRemaining -= 1;
        timerStatus.textContent = `До подачи: ${formatTimer(timerRemaining)}`;
        if (timerRemaining <= 0) {
            stopTimer(false);
            timerStatus.textContent = 'Время вышло — можно подавать.';
        }
    }, 1000);
});
timerReset?.addEventListener('click', () => stopTimer());
