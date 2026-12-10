const story = document.querySelector('[data-seed-cartoon]');

if (story) {
    const scenes = [
        {
            id: 'field',
            place: 'field',
            dialogue: '«Привет! Я — Семечка. Вперёд, к приключениям!»',
            title: 'Знакомься: это Семечка!',
            text: 'Она машет нам с поля и отправляется в большое путешествие.',
            effect: 'УРА!',
            seedImage: 'sunflower-mascot-happy.png',
            doctorImage: 'doctor-welcome-wave.png'
        },
        {
            id: 'hello',
            place: 'seed-library',
            dialogue: '«Доктор ДарСан, куда мы отправимся?»',
            title: 'Сначала — знакомство',
            text: 'ДарСан показывает Семечке разные семена. У каждого свой вкус и характер.',
            effect: 'ОГО!',
            seedImage: 'sunflower-mascot-basket.png',
            doctorImage: 'doctor-pointing.png'
        },
        {
            id: 'press',
            place: 'workshop',
            dialogue: '«Тук-тук — начинается работа пресса!»',
            title: 'Семена превращаются в масло',
            text: 'Для некоторых масел семена прессуют. Точная технология зависит от продукта и оборудования.',
            effect: 'ТУК-ТУК!',
            seedImage: 'sunflower-mascot-with-bowl.png',
            doctorImage: 'doctor-with-oil.png'
        },
        {
            id: 'bottle',
            place: 'shop-shelves',
            dialogue: '«Ура! Теперь читаем этикетку»',
            title: 'Знакомимся с готовым продуктом',
            text: 'Состав, объём и условия хранения лучше проверить на упаковке конкретного продукта.',
            effect: 'КАП!',
            seedImage: 'sunflower-mascot-honey-jar.png',
            doctorImage: 'doctor-with-oil-bottle.png'
        },
        {
            id: 'kitchen',
            place: 'cozy-kitchen',
            dialogue: '«А теперь — самое ароматное продолжение!»',
            title: 'Финал — на кухне!',
            text: 'Выбирай рецепт: салат со свёклой и грушей или фрукты с урбечом. ДарСан проведёт по шагам.',
            effect: 'НЯМ!',
            seedImage: 'sunflower-mascot-with-bowl.png',
            doctorImage: 'doctor-product.png',
            showRecipes: true
        }
    ];

    const stage = story.querySelector('#seed-cartoon-stage');
    const dialogue = story.querySelector('#seed-cartoon-dialogue');
    const title = story.querySelector('#seed-cartoon-step-title');
    const text = story.querySelector('#seed-cartoon-step-text');
    const seed = story.querySelector('.seed-cartoon__seed');
    const doctor = story.querySelector('.seed-cartoon__doctor');
    const effect = story.querySelector('#seed-cartoon-effect');
    const frameStamp = story.querySelector('.seed-cartoon__frame-stamp');
    const count = story.querySelector('#seed-cartoon-count');
    const progress = story.querySelector('#seed-cartoon-progress');
    const previousButton = story.querySelector('#seed-cartoon-previous');
    const nextButton = story.querySelector('#seed-cartoon-next');
    const replayButton = story.querySelector('#seed-cartoon-replay');
    const recipePanel = story.querySelector('#seed-cartoon-recipes');
    const frameButtons = [...story.querySelectorAll('[data-seed-cartoon-frame]')];
    let activeScene = 0;

    function renderScene(animate = false) {
        const scene = scenes[activeScene];
        stage.dataset.scene = scene.id;
        stage.dataset.place = scene.place;
        const seedImage = `assets/images/games/catch-seeds/${scene.seedImage}`;
        const doctorImage = `assets/images/games/catch-seeds/${scene.doctorImage}`;
        if (seed.getAttribute('src') !== seedImage) seed.setAttribute('src', seedImage);
        if (doctor.getAttribute('src') !== doctorImage) doctor.setAttribute('src', doctorImage);
        frameStamp.textContent = `DR. DARSUN · № ${String(activeScene + 1).padStart(2, '0')}`;
        dialogue.textContent = scene.dialogue;
        effect.textContent = scene.effect;
        title.textContent = scene.title;
        text.textContent = scene.text;
        count.textContent = `Кадр ${activeScene + 1} из ${scenes.length}`;
        progress.style.width = `${((activeScene + 1) / scenes.length) * 100}%`;
        progress.parentElement.setAttribute('aria-valuemax', String(scenes.length));
        progress.parentElement.setAttribute('aria-valuenow', String(activeScene + 1));
        previousButton.disabled = activeScene === 0;
        nextButton.hidden = activeScene === scenes.length - 1;
        nextButton.textContent = activeScene === scenes.length - 2 ? 'К рецептам →' : 'Дальше →';
        replayButton.hidden = activeScene !== scenes.length - 1;
        recipePanel.hidden = !scene.showRecipes;
        frameButtons.forEach((button, index) => {
            if (index === activeScene) button.setAttribute('aria-current', 'step');
            else button.removeAttribute('aria-current');
        });

        if (animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches && typeof stage.animate === 'function') {
            const options = { duration: 360, easing: 'cubic-bezier(.2,.7,.25,1)' };
            stage.animate(
                [
                    { opacity: 0.72, transform: 'translateY(8px) scale(.99)' },
                    { opacity: 1, transform: 'translateY(0) scale(1)' }
                ],
                options
            );
            [seed, doctor].forEach(character => {
                const restingTransform = getComputedStyle(character).transform;
                character.animate([
                    { opacity: 0.72, transform: `${restingTransform === 'none' ? '' : restingTransform} translateY(10px) scale(.96)` },
                    { opacity: 1, transform: restingTransform }
                ], options);
            });
            const restingEffectTransform = getComputedStyle(effect).transform;
            effect.animate([
                { opacity: 0, transform: `${restingEffectTransform} scale(.65)` },
                { opacity: 1, transform: restingEffectTransform }
            ], { duration: 420, easing: 'cubic-bezier(.2,.7,.25,1)' });
        }
    }

    previousButton.addEventListener('click', () => {
        if (activeScene === 0) return;
        activeScene -= 1;
        renderScene(true);
    });

    nextButton.addEventListener('click', () => {
        if (activeScene >= scenes.length - 1) return;
        activeScene += 1;
        renderScene(true);
    });

    replayButton.addEventListener('click', () => {
        activeScene = 0;
        renderScene(true);
        story.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth', block: 'center' });
    });

    frameButtons.forEach(button => {
        button.addEventListener('click', () => {
            const selectedScene = Number(button.dataset.seedCartoonFrame);
            if (!Number.isInteger(selectedScene) || selectedScene < 0 || selectedScene >= scenes.length) return;
            activeScene = selectedScene;
            renderScene(true);
        });
    });

    renderScene();
}
