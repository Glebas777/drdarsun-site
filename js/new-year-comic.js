const comic = document.querySelector('[data-holiday-comic]');

if (comic) {
    const scenes = [
        {
            place: 'snowy-yard',
            location: 'Снежный двор',
            dialogue: '«Доктор, куда ведёт эта снежная дорожка?»',
            title: 'Снежная дорожка',
            text: 'Семечка и Доктор ДарСан идут сквозь тихий зимний вечер — кажется, впереди их ждёт тёплый свет.',
            effect: 'СКРИП!',
            seed: 'sunflower-mascot-santa-wave.png',
            doctor: 'doctor-santa-snowflake.png',
            walnut: null
        },
        {
            place: 'workshop',
            location: 'Тёплая мастерская',
            dialogue: '«Ух ты, здесь пахнет праздником!»',
            title: 'Там, где рождаются подарки',
            text: 'В мастерской уже горят гирлянды. Семечка помогает Ореху украсить коробку — для сюрприза всегда найдётся место.',
            effect: 'БЛЕСК!',
            seed: 'sunflower-mascot-gift-alt.png',
            doctor: 'doctor-santa-snowflake.png',
            walnut: 'walnut-mascot-gift.png'
        },
        {
            place: 'festive-kitchen',
            location: 'Праздничная кухня',
            dialogue: '«А теперь приготовим что-нибудь вкусное!»',
            title: 'На кухне собирается вся команда',
            text: 'Пока за окном падает снег, друзья готовят угощение и выбирают рецепт для праздничного стола.',
            effect: 'НЯМ!',
            seed: 'sunflower-mascot-with-bowl.png',
            doctor: 'doctor-santa-snowflake.png',
            walnut: 'walnut-mascot-chef.png'
        },
        {
            place: 'living-room',
            location: 'Гостиная у ёлки',
            dialogue: '«Подарок готов. Самое время звать всех к столу!»',
            title: 'И вот — праздник дома',
            text: 'Семечка, ДарСан и Орех украсили комнату, накрыли на стол и оставили место для каждого гостя.',
            effect: 'УРА!',
            seed: 'sunflower-mascot-gift.png',
            doctor: 'doctor-santa-snowflake.png',
            walnut: 'walnut-mascot-holiday.png',
            showTree: true,
            showRecipeLink: true
        }
    ];

    const stage = comic.querySelector('#holiday-comic-stage');
    const locationLabel = comic.querySelector('[data-holiday-location]');
    const dialogue = comic.querySelector('[data-holiday-dialogue]');
    const effect = comic.querySelector('[data-holiday-effect]');
    const title = comic.querySelector('[data-holiday-title]');
    const copy = comic.querySelector('[data-holiday-copy]');
    const count = comic.querySelector('[data-holiday-count]');
    const progress = comic.querySelector('[data-holiday-progress]');
    const previousButton = comic.querySelector('[data-holiday-previous]');
    const nextButton = comic.querySelector('[data-holiday-next]');
    const replayButton = comic.querySelector('[data-holiday-replay]');
    const tree = comic.querySelector('[data-holiday-tree]');
    const recipeLink = comic.querySelector('[data-holiday-recipe-link]');
    const frameButtons = [...comic.querySelectorAll('[data-holiday-frame]')];
    const actors = Object.fromEntries(
        ['seed', 'doctor', 'walnut'].map(name => [name, comic.querySelector(`[data-holiday-actor="${name}"]`)])
    );
    let activeScene = 0;

    function renderScene(animate = false) {
        const scene = scenes[activeScene];
        stage.dataset.place = scene.place;
        locationLabel.textContent = scene.location;
        dialogue.textContent = scene.dialogue;
        effect.textContent = scene.effect;
        title.textContent = scene.title;
        copy.textContent = scene.text;
        count.textContent = `Кадр ${activeScene + 1} из ${scenes.length}`;
        progress.style.width = `${((activeScene + 1) / scenes.length) * 100}%`;
        progress.parentElement.setAttribute('aria-valuenow', String(activeScene + 1));
        previousButton.disabled = activeScene === 0;
        nextButton.hidden = activeScene === scenes.length - 1;
        nextButton.textContent = activeScene === scenes.length - 2 ? 'К финалу →' : 'Дальше →';
        replayButton.hidden = activeScene !== scenes.length - 1;
        tree.hidden = scene.showTree !== true;
        recipeLink.hidden = scene.showRecipeLink !== true;

        Object.entries(actors).forEach(([name, actor]) => {
            const image = scene[name];
            actor.hidden = !image;
            if (image) {
                const source = `assets/images/games/catch-seeds/${image}`;
                if (actor.getAttribute('src') !== source) actor.setAttribute('src', source);
            }
        });

        frameButtons.forEach((button, index) => {
            if (index === activeScene) button.setAttribute('aria-current', 'step');
            else button.removeAttribute('aria-current');
        });

        if (animate &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
            typeof stage.animate === 'function') {
            const options = { duration: 380, easing: 'cubic-bezier(.2,.7,.25,1)' };
            stage.animate(
                [{ opacity: 0.72, transform: 'translateY(8px) scale(.99)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
                options
            );
            Object.values(actors).filter(actor => !actor.hidden && typeof actor.animate === 'function').forEach(actor => {
                const restingTransform = getComputedStyle(actor).transform;
                actor.animate([
                    { opacity: 0.65, transform: `${restingTransform} translateY(12px) scale(.94)` },
                    { opacity: 1, transform: restingTransform }
                ], options);
            });
            const restingEffectTransform = getComputedStyle(effect).transform;
            effect.animate([
                { opacity: 0, transform: `${restingEffectTransform} scale(.6)` },
                { opacity: 1, transform: restingEffectTransform }
            ], { duration: 440, easing: 'cubic-bezier(.2,.7,.25,1)' });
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
        comic.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            block: 'center'
        });
    });

    frameButtons.forEach(button => {
        button.addEventListener('click', () => {
            const selectedScene = Number(button.dataset.holidayFrame);
            if (!Number.isInteger(selectedScene) || selectedScene < 0 || selectedScene >= scenes.length) return;
            activeScene = selectedScene;
            renderScene(true);
        });
    });

    renderScene();
}
