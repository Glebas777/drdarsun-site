const modal = document.getElementById('catch-game-modal');
const toggle = document.getElementById('catch-game-toggle');
const closeButton = document.getElementById('catch-game-close');
const pauseButton = document.getElementById('catch-game-pause');
const soundButton = document.getElementById('catch-game-sound');
const startButton = document.getElementById('catch-game-start');
const canvas = document.getElementById('catch-game-canvas');
const statusMessage = document.getElementById('catch-game-status');
const scoreLabel = document.getElementById('catch-game-score');
const livesLabel = document.getElementById('catch-game-lives');
const comboLabel = document.getElementById('catch-game-combo');
const levelLabel = document.getElementById('catch-game-level');
const bestLabel = document.getElementById('catch-game-best');
const levelProgress = document.getElementById('catch-game-level-progress');
const levelProgressLabel = document.getElementById('catch-game-level-progress-label');
const tutorial = document.getElementById('catch-game-tutorial');
const tutorialImage = document.getElementById('catch-game-tutorial-image');
const tutorialStep = document.getElementById('catch-game-tutorial-step');
const tutorialTitle = document.getElementById('catch-game-tutorial-title');
const tutorialText = document.getElementById('catch-game-tutorial-text');
const tutorialNext = document.getElementById('catch-game-tutorial-next');
const context = canvas?.getContext('2d');
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

if (modal && toggle && closeButton && pauseButton && soundButton && startButton && canvas && context &&
    statusMessage && scoreLabel && livesLabel && comboLabel && levelLabel && bestLabel && levelProgress && levelProgressLabel &&
    tutorial && tutorialImage && tutorialStep && tutorialTitle && tutorialText && tutorialNext) {
    const width = canvas.width;
    const height = canvas.height;
    const laneCount = 3;
    const laneWidth = width / laneCount;
    const basketY = height - 118;
    const basketImageWidth = 245;
    const basketImageHeight = 192;
    const basketScale = Math.min(112 / basketImageWidth, 88 / basketImageHeight);
    const basketTop = basketY + 18 - basketImageHeight * basketScale / 2;
    const basketOpeningY = basketTop + 43 * basketScale;
    const basketOpeningHalfWidth = 48 * basketScale;
    const assetPath = 'assets/images/games/catch-seeds/';

    const seedSprites = [
        'sunflower-seed-striped.png',
        'sunflower-seed-striped-small.png',
        'sunflower-seed-large.png',
        'flaxseed-round.png',
        'flaxseed-long.png',
        'flaxseed.png',
        'walnut-whole.png',
        'walnut-whole-alt.png',
        'walnut-half.png'
    ];
    const hazardSprites = [
        'candy-cane.png',
        'holiday-bell.png',
        'winter-mittens.png'
    ];
    const bonusSprite = 'holiday-star.png';
    const trainingSequence = [
        { lane: 1, good: true },
        { lane: 0, good: true },
        { lane: 2, good: false },
        { lane: 1, good: true },
        { lane: 0, good: false },
        { lane: 2, good: true }
    ];

    const sprites = {};
    let items = [];
    let particles = [];
    let basketTargetLane = 1;
    let basketX = laneWidth * 1.5;
    let score = 0;
    let lives = 3;
    let combo = 0;
    let bestScore = 0;
    let sequenceIndex = 0;
    let spawnIn = 0;
    let elapsed = 0;
    let countdown = 0;
    let lastFrame = 0;
    let animationFrame = 0;
    let gameRunning = false;
    let gamePaused = false;
    let basketFlash = 0;
    let tutorialIndex = 0;
    let tutorialComplete = false;
    let pointerStartX = null;
    let soundEnabled = true;
    let gameMusic = null;
    let pageMusicToResume = null;
    let soundContext = null;

    const tutorialSteps = [
        {
            image: 'basket.png',
            title: 'Двигай корзинку',
            text: 'Стрелки клавиатуры, две кнопки или свайп в любую сторону.'
        },
        {
            image: 'sunflower-seed-striped.png',
            title: 'Лови семечки и орехи',
            text: 'Подведи корзину на ту же дорожку, где падает семечко или орех.'
        },
        {
            image: 'candy-cane.png',
            title: 'Уворачивайся от фу-бяк',
            text: 'Леденец, колокольчик и варежка отнимают жизнь, только если попадут в корзину.'
        },
        {
            image: bonusSprite,
            title: 'Лови золотую звезду',
            text: 'Звезда даёт 3 очка и возвращает потерянную жизнь. Каждые 5 уловов подряд приносят ещё 2 очка.'
        }
    ];

    function updateSoundButton() {
        soundButton.classList.toggle('is-muted', !soundEnabled);
        soundButton.setAttribute('aria-pressed', String(soundEnabled));
        soundButton.setAttribute('aria-label', soundEnabled
            ? 'Выключить музыку и звуковые эффекты'
            : 'Включить музыку и звуковые эффекты');
    }

    function pausePageMusic() {
        const pageMusic = document.querySelector('.music-player__audio');
        if (pageMusic && !pageMusic.paused) {
            pageMusic.pause();
            pageMusicToResume = pageMusic;
        }
    }

    function resumePageMusic() {
        if (!pageMusicToResume) return;
        const pageMusic = pageMusicToResume;
        pageMusicToResume = null;
        if (pageMusic.isConnected) {
            pageMusic.play().catch(error => {
                console.warn('Site music could not resume after Catch Seeds:', error);
            });
        }
    }

    function ensureSoundContext() {
        if (!soundEnabled || !window.AudioContext) return null;
        try {
            soundContext ??= new window.AudioContext();
            if (soundContext.state === 'suspended') {
                soundContext.resume().catch(error => {
                    console.warn('Catch Seeds sound effects could not resume:', error);
                });
            }
            return soundContext;
        } catch (error) {
            console.warn('Catch Seeds sound effects are unavailable:', error);
            return null;
        }
    }

    function playEffect(name) {
        const audio = ensureSoundContext();
        if (!audio) return;
        const notes = {
            start: [[440, 0, .1], [660, .12, .16]],
            catch: [[660, 0, .08], [880, .07, .12]],
            hazard: [[250, 0, .12], [170, .1, .2]],
            bonus: [[660, 0, .1], [880, .1, .12], [1100, .22, .18]]
        }[name];
        if (!notes) return;

        const now = audio.currentTime;
        notes.forEach(([frequency, offset, duration]) => {
            const oscillator = audio.createOscillator();
            const gain = audio.createGain();
            const startAt = now + offset;
            const endAt = startAt + duration;
            oscillator.type = name === 'hazard' ? 'triangle' : 'sine';
            oscillator.frequency.setValueAtTime(frequency, startAt);
            gain.gain.setValueAtTime(.0001, startAt);
            gain.gain.exponentialRampToValueAtTime(name === 'hazard' ? .045 : .055, startAt + .015);
            gain.gain.exponentialRampToValueAtTime(.0001, endAt);
            oscillator.connect(gain);
            gain.connect(audio.destination);
            oscillator.start(startAt);
            oscillator.stop(endAt + .02);
        });
    }

    function startGameAudio() {
        if (!soundEnabled) return;
        pausePageMusic();
        if (!gameMusic) {
            gameMusic = new Audio(new URL('music/lofi-ambient.mp3', document.baseURI).href);
            gameMusic.loop = true;
            gameMusic.volume = .16;
            gameMusic.preload = 'auto';
            gameMusic.addEventListener('error', () => {
                console.error('Catch Seeds music failed to load:', gameMusic.src);
                if (gameRunning && !gamePaused && soundEnabled) {
                    statusMessage.textContent = 'Музыка не загрузилась, но игра продолжается.';
                }
            });
        }
        if (gameMusic.paused) {
            gameMusic.play().catch(error => {
                console.warn('Catch Seeds music could not start:', error);
                resumePageMusic();
                if (gameRunning && !gamePaused && soundEnabled) {
                    statusMessage.textContent = 'Музыка не включилась, но игра продолжается.';
                }
            });
        }
        ensureSoundContext();
    }

    function stopGameAudio() {
        if (gameMusic && !gameMusic.paused) gameMusic.pause();
        if (soundContext?.state === 'running') {
            soundContext.suspend().catch(error => {
                console.warn('Catch Seeds sound effects could not pause:', error);
            });
        }
        resumePageMusic();
    }

    function loadSprite(name, source) {
        const image = new Image();
        image.onload = draw;
        image.onerror = () => console.error(`Catch Seeds asset failed to load: ${source}`);
        image.src = `${assetPath}${source}?v=holiday-challenge-3`;
        sprites[name] = image;
    }

    loadSprite('background', 'workshop-background.jpg');
    loadSprite('basket', 'basket.png');
    seedSprites.forEach((source, index) => loadSprite(`seed-${index}`, source));
    hazardSprites.forEach((source, index) => loadSprite(`hazard-${index}`, source));
    loadSprite('bonus-star', bonusSprite);

    try {
        const storedBest = Number(localStorage.getItem('drdarsun-catch-seeds-best'));
        bestScore = Number.isFinite(storedBest) ? Math.max(0, storedBest) : 0;
        tutorialComplete = localStorage.getItem('drdarsun-catch-seeds-tutorial') === 'done';
    } catch (error) {
        console.warn('Catch Seeds state could not be loaded:', error);
    }
    bestLabel.textContent = String(bestScore);

    function laneCenter(lane) {
        return laneWidth * lane + laneWidth / 2;
    }

    function currentLevel() {
        return 1 + Math.floor(score / 10);
    }

    function updateScoreDisplay() {
        const level = currentLevel();
        const progress = score % 10;
        scoreLabel.textContent = String(score);
        levelLabel.textContent = String(level);
        levelProgress.style.width = `${progress * 10}%`;
        levelProgressLabel.textContent = `${progress}/10`;
        levelProgress.parentElement.setAttribute('aria-valuenow', String(progress));
        levelProgress.parentElement.setAttribute('aria-valuetext', `${progress} из 10 очков`);
    }

    function drawBackground() {
        const background = sprites.background;
        if (background?.complete && background.naturalWidth) {
            const targetAspect = width / height;
            const sourceAspect = background.naturalWidth / background.naturalHeight;
            const sourceWidth = sourceAspect > targetAspect
                ? background.naturalHeight * targetAspect
                : background.naturalWidth;
            const sourceHeight = sourceAspect > targetAspect
                ? background.naturalHeight
                : background.naturalWidth / targetAspect;
            const sourceX = (background.naturalWidth - sourceWidth) / 2;
            const sourceY = (background.naturalHeight - sourceHeight) / 2;
            context.drawImage(
                background,
                sourceX,
                sourceY,
                sourceWidth,
                sourceHeight,
                0,
                0,
                width,
                height
            );
        } else {
            context.fillStyle = '#dce5ca';
            context.fillRect(0, 0, width, height);
        }
        context.fillStyle = 'rgba(18, 28, 15, .10)';
        context.fillRect(0, 0, width, height);

        context.strokeStyle = 'rgba(255, 255, 255, .42)';
        context.lineWidth = 2;
        context.setLineDash([8, 10]);
        for (let lane = 1; lane < laneCount; lane += 1) {
            const x = lane * laneWidth;
            context.beginPath();
            context.moveTo(x, 20);
            context.lineTo(x, height - 24);
            context.stroke();
        }
        context.setLineDash([]);

        context.fillStyle = 'rgba(255, 255, 255, .18)';
        context.fillRect(0, basketY - 12, width, 64);
    }

    function drawSnow() {
        if (reducedMotionQuery.matches) return;
        context.save();
        for (let index = 0; index < 18; index += 1) {
            const speed = 16 + index % 5 * 5;
            const rawX = index * 79 + Math.sin(elapsed * .7 + index) * 13;
            const x = ((rawX % width) + width) % width;
            const y = (index * 47 + elapsed * speed) % height;
            context.globalAlpha = .24 + index % 3 * .08;
            context.fillStyle = index % 6 === 0 ? '#ffe19a' : '#fffdf5';
            context.beginPath();
            context.arc(x, y, index % 4 === 0 ? 2 : 1.3, 0, Math.PI * 2);
            context.fill();
        }
        context.restore();
    }

    function drawSprite(image, x, y, maxWidth, maxHeight) {
        if (!image?.complete || !image.naturalWidth) return;
        const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
        const drawWidth = image.naturalWidth * scale;
        const drawHeight = image.naturalHeight * scale;
        context.drawImage(image, x - drawWidth / 2, y - drawHeight / 2, drawWidth, drawHeight);
    }

    function draw() {
        drawBackground();
        drawSnow();

        items.forEach(item => {
            const image = sprites[item.sprite];
            if (item.bonus) {
                context.save();
                context.shadowColor = 'rgba(255, 204, 76, .9)';
                context.shadowBlur = 18;
                context.fillStyle = 'rgba(255, 210, 88, .3)';
                context.beginPath();
                context.arc(item.x, item.y, item.size * .52, 0, Math.PI * 2);
                context.fill();
                context.restore();
            }
            if (item.hazard) {
                context.save();
                context.strokeStyle = 'rgba(218, 69, 58, .92)';
                context.lineWidth = 3;
                context.beginPath();
                context.arc(item.x, item.y, item.size * .54, 0, Math.PI * 2);
                context.stroke();
                context.restore();
            }
            drawSprite(image, item.x, item.y, item.size, item.size * 1.12);
        });

        context.save();
        context.fillStyle = 'rgba(52, 31, 18, .22)';
        context.beginPath();
        context.ellipse(basketX, basketY + 64, 64, 13, 0, 0, Math.PI * 2);
        context.fill();
        context.restore();
        drawSprite(sprites.basket, basketX, basketY + 18, 112, 88);

        if (basketFlash > 0) {
            context.save();
            context.strokeStyle = `rgba(255, 211, 92, ${basketFlash})`;
            context.lineWidth = 6;
            context.beginPath();
            context.ellipse(basketX, basketY + 26, 58, 36, 0, 0, Math.PI * 2);
            context.stroke();
            context.restore();
        }

        particles.forEach(particle => {
            context.globalAlpha = Math.max(0, particle.life);
            context.fillStyle = particle.color;
            context.beginPath();
            context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
            context.fill();
        });
        context.globalAlpha = 1;

        if (countdown > 0) {
            context.fillStyle = 'rgba(18, 28, 15, .72)';
            context.fillRect(50, height / 2 - 48, width - 100, 96);
            context.fillStyle = '#fffdf5';
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.font = '800 44px system-ui, sans-serif';
            context.fillText(String(Math.ceil(countdown)), width / 2, height / 2);
        } else if (gamePaused) {
            context.fillStyle = 'rgba(18, 28, 15, .72)';
            context.fillRect(50, height / 2 - 48, width - 100, 96);
            context.fillStyle = '#fffdf5';
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.font = '800 28px system-ui, sans-serif';
            context.fillText('Пауза', width / 2, height / 2);
        }
    }

    function burst(good) {
        const centerX = basketX;
        const centerY = basketY + 18;
        const particleCount = good ? 14 : 10;
        for (let index = 0; index < particleCount; index += 1) {
            const angle = Math.PI * 2 * index / particleCount;
            particles.push({
                x: centerX,
                y: centerY,
                radius: good ? 3 + index % 4 : 3 + index % 3,
                vx: Math.cos(angle) * (24 + index * 2),
                vy: Math.sin(angle) * (24 + index * 2),
                life: 1,
                color: good ? (index % 2 ? '#ffd45c' : '#fff5c8') : '#dc6a52'
            });
        }
    }

    function updateBest() {
        if (score <= bestScore) return;
        bestScore = score;
        bestLabel.textContent = String(bestScore);
        try {
            localStorage.setItem('drdarsun-catch-seeds-best', String(bestScore));
        } catch (error) {
            console.warn('Catch Seeds record could not be saved:', error);
        }
    }

    function spawnItem() {
        let good = true;
        let bonus = false;
        let lane;
        if (sequenceIndex < trainingSequence.length) {
            const training = trainingSequence[sequenceIndex];
            lane = training.lane;
            good = training.good;
        } else {
            lane = Math.floor(Math.random() * laneCount);
            bonus = Math.random() < .12;
            good = bonus || Math.random() >= Math.min(.38, .24 + (currentLevel() - 1) * .025);
        }

        if (bonus) {
            items.push({
                lane,
                x: laneCenter(lane),
                y: -52,
                sprite: 'bonus-star',
                size: 40,
                hazard: false,
                bonus: true,
                resolved: false,
                caught: false,
                caughtTimer: 0
            });
        } else if (good) {
            const index = Math.floor(Math.random() * seedSprites.length);
            items.push({
                lane,
                x: laneCenter(lane),
                y: -52,
                sprite: `seed-${index}`,
                size: 46,
                hazard: false,
                bonus: false,
                resolved: false,
                caught: false,
                caughtTimer: 0
            });
        } else {
            const index = Math.floor(Math.random() * hazardSprites.length);
            items.push({
                lane,
                x: laneCenter(lane),
                y: -52,
                sprite: `hazard-${index}`,
                size: 34,
                hazard: true,
                bonus: false,
                resolved: false,
                caught: false,
                caughtTimer: 0
            });
        }
        sequenceIndex += 1;
        spawnIn = Math.max(.54, 1.05 - (currentLevel() - 1) * .055) + Math.random() * .12;
    }

    function moveBasket(delta) {
        basketTargetLane = Math.max(0, Math.min(laneCount - 1, basketTargetLane + delta));
        if (!gameRunning) {
            basketX = laneCenter(basketTargetLane);
        }
        draw();
    }

    function finishGame() {
        gameRunning = false;
        cancelAnimationFrame(animationFrame);
        stopGameAudio();
        startButton.textContent = 'Ещё раз';
        statusMessage.textContent = `Игра окончена! Твои очки: ${score}. ДарСан ждёт реванша.`;
        updateBest();
        pauseButton.hidden = true;
        pauseButton.classList.remove('is-paused');
        draw();
    }

    function frame(timestamp) {
        if (!gameRunning || gamePaused) return;
        const delta = lastFrame ? Math.min((timestamp - lastFrame) / 1000, .04) : 0;
        lastFrame = timestamp;
        elapsed += delta;

        particles.forEach(particle => {
            particle.x += particle.vx * delta;
            particle.y += particle.vy * delta;
            particle.vy += 90 * delta;
            particle.life -= delta * 1.8;
        });
        particles = particles.filter(particle => particle.life > 0);
        basketFlash = Math.max(0, basketFlash - delta * 2);

        if (countdown > 0) {
            const countdownBefore = countdown;
            countdown = Math.max(0, countdown - delta);
            if (countdownBefore > 0 && countdown === 0) playEffect('start');
            draw();
            animationFrame = requestAnimationFrame(frame);
            return;
        }

        spawnIn -= delta;
        if (spawnIn <= 0) spawnItem();

        const level = currentLevel();
        const basketEase = 1 - Math.exp(-14 * delta);
        basketX += (laneCenter(basketTargetLane) - basketX) * basketEase;
        if (Math.abs(laneCenter(basketTargetLane) - basketX) < .5) basketX = laneCenter(basketTargetLane);
        const fallSpeed = Math.min(340, 190 + (level - 1) * 18 + elapsed * 1.1);
        items.forEach(item => {
            if (item.caught) {
                item.caughtTimer += delta;
                item.y += (basketOpeningY - item.y) * Math.min(1, delta * 10);
                item.size = Math.max(0, item.size - 180 * delta);
                return;
            }
            const previousY = item.y;
            item.y += fallSpeed * delta;
            if (!item.resolved && previousY < basketOpeningY && item.y >= basketOpeningY &&
                Math.abs(item.x - basketX) <= basketOpeningHalfWidth) {
                item.resolved = true;
                item.caught = true;
                item.caughtTimer = 0;
                if (item.hazard) {
                    lives -= 1;
                    combo = 0;
                    livesLabel.textContent = String(lives);
                    comboLabel.textContent = '0';
                    statusMessage.textContent = lives ? 'Фу-бяка попала в корзину. Уворачивайся!' : 'Это была последняя жизнь!';
                    burst(false);
                    playEffect('hazard');
                } else {
                    const previousLevel = currentLevel();
                    combo += 1;
                    const basePoints = item.bonus ? 3 : 1;
                    const streakPoints = combo % 5 === 0 ? 2 : 0;
                    const restoredLife = item.bonus && lives < 3;
                    score += basePoints + streakPoints;
                    if (restoredLife) {
                        lives += 1;
                        livesLabel.textContent = String(lives);
                    }
                    comboLabel.textContent = String(combo);
                    updateScoreDisplay();
                    const levelUp = currentLevel() > previousLevel;
                    const messages = [];
                    if (item.bonus) {
                        messages.push(`Золотая звезда: +${basePoints} очка${restoredLife ? ' и +1 жизнь' : ' (жизни полные)'}.`);
                    } else {
                        messages.push(`+${basePoints} очко. Комбо: ${combo}.`);
                    }
                    if (streakPoints) messages.push(`Комбо ×${combo}: +${streakPoints} очка!`);
                    if (levelUp) messages.push(`Уровень ${currentLevel()} — предметы летят быстрее!`);
                    statusMessage.textContent = messages.join(' ');
                    basketFlash = 1;
                    burst(true);
                    playEffect(item.bonus ? 'bonus' : 'catch');
                    updateBest();
                }
            }
            if (!item.resolved && !item.hazard && item.y > height + item.size) {
                item.resolved = true;
                combo = 0;
                comboLabel.textContent = '0';
            }
        });
        items = items.filter(item => (item.caught ? item.caughtTimer < .28 : item.y < height + 70));
        draw();

        if (lives <= 0) {
            finishGame();
            return;
        }
        animationFrame = requestAnimationFrame(frame);
    }

    function renderTutorial() {
        const step = tutorialSteps[tutorialIndex];
        tutorialStep.textContent = `Шаг ${tutorialIndex + 1} из ${tutorialSteps.length}`;
        tutorialTitle.textContent = step.title;
        tutorialText.textContent = step.text;
        tutorialImage.src = `${assetPath}${step.image}?v=holiday-challenge-3`;
        tutorialNext.textContent = tutorialIndex === tutorialSteps.length - 1 ? 'Играть' : 'Дальше';
    }

    function finishTutorial() {
        tutorialComplete = true;
        tutorial.hidden = true;
        modal.classList.remove('catch-game-is-tutorial');
        startButton.hidden = false;
        startButton.textContent = 'Играть';
        statusMessage.textContent = 'Обучение пройдено! Собирай семечки и звёзды, уворачивайся от фу-бяк.';
        try {
            localStorage.setItem('drdarsun-catch-seeds-tutorial', 'done');
        } catch (error) {
            console.warn('Catch Seeds tutorial could not be saved:', error);
        }
    }

    function startGame() {
        cancelAnimationFrame(animationFrame);
        modal.classList.add('catch-game-is-running');
        items = [];
        particles = [];
        basketTargetLane = 1;
        basketX = laneCenter(1);
        score = 0;
        lives = 3;
        combo = 0;
        sequenceIndex = 0;
        spawnIn = .38;
        elapsed = 0;
        countdown = 1.2;
        lastFrame = 0;
        basketFlash = 0;
        gamePaused = false;
        gameRunning = true;
        pauseButton.hidden = false;
        pauseButton.classList.remove('is-paused');
        pauseButton.setAttribute('aria-label', 'Поставить игру на паузу');
        livesLabel.textContent = '3';
        comboLabel.textContent = '0';
        updateScoreDisplay();
        startButton.textContent = 'Начать заново';
        statusMessage.textContent = 'У тебя 3 жизни. Собирай семечки, звёзды и комбо!';
        startGameAudio();
        animationFrame = requestAnimationFrame(frame);
    }

    function pauseGame() {
        if (!gameRunning) return;
        gamePaused = true;
        gameRunning = false;
        cancelAnimationFrame(animationFrame);
        stopGameAudio();
        startButton.textContent = 'Продолжить';
        pauseButton.classList.add('is-paused');
        pauseButton.setAttribute('aria-label', 'Продолжить игру');
        statusMessage.textContent = 'Игра на паузе.';
        draw();
    }

    function resumeGame() {
        gamePaused = false;
        gameRunning = true;
        modal.classList.add('catch-game-is-running');
        lastFrame = 0;
        startButton.textContent = 'Начать заново';
        pauseButton.classList.remove('is-paused');
        pauseButton.setAttribute('aria-label', 'Поставить игру на паузу');
        statusMessage.textContent = 'Игра продолжается.';
        startGameAudio();
        animationFrame = requestAnimationFrame(frame);
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            if (animationFrame) cancelAnimationFrame(animationFrame);
            animationFrame = 0;
            lastFrame = 0;
            return;
        }
        if (gameRunning && !animationFrame) animationFrame = requestAnimationFrame(frame);
    });

    function openGame() {
        modal.hidden = false;
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('catch-game-open');
        toggle.setAttribute('aria-expanded', 'true');
        if (tutorialComplete) {
            tutorial.hidden = true;
            modal.classList.remove('catch-game-is-tutorial');
            startButton.hidden = false;
            statusMessage.textContent = 'Лови семечки и звёзды, избегай фу-бяк. Каждые 5 уловов подряд дают +2 очка.';
        } else {
            modal.classList.add('catch-game-is-tutorial');
            tutorialIndex = 0;
            tutorial.hidden = false;
            startButton.hidden = true;
            statusMessage.textContent = 'Пройди короткое обучение, затем сыграй за новогодний урожай.';
            renderTutorial();
        }
        draw();
        (tutorialComplete ? startButton : tutorialNext).focus();
    }

    function closeGame() {
        if (gameRunning) pauseGame();
        modal.classList.remove('catch-game-is-running');
        modal.hidden = true;
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('catch-game-open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
    }

    toggle.addEventListener('click', openGame);
    closeButton.addEventListener('click', closeGame);
    soundButton.addEventListener('click', () => {
        soundEnabled = !soundEnabled;
        updateSoundButton();
        if (soundEnabled && gameRunning && !gamePaused) startGameAudio();
        else stopGameAudio();
    });
    pauseButton.addEventListener('click', () => {
        if (gamePaused) resumeGame();
        else pauseGame();
    });
    tutorialNext.addEventListener('click', () => {
        if (tutorialIndex < tutorialSteps.length - 1) {
            tutorialIndex += 1;
            renderTutorial();
        } else {
            finishTutorial();
            startButton.focus();
        }
    });
    startButton.addEventListener('click', () => {
        if (gamePaused) resumeGame();
        else startGame();
    });
    modal.addEventListener('click', event => {
        if (event.target === modal) closeGame();
    });
    modal.querySelectorAll('[data-catch-game-move]').forEach(button => {
        button.addEventListener('click', () => moveBasket(Number(button.dataset.catchGameMove)));
    });

    canvas.addEventListener('pointerdown', event => {
        pointerStartX = event.clientX;
        canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointerup', event => {
        if (pointerStartX === null) return;
        const distance = event.clientX - pointerStartX;
        if (Math.abs(distance) > 12) moveBasket(Math.sign(distance));
        pointerStartX = null;
    });
    canvas.addEventListener('pointercancel', () => {
        pointerStartX = null;
    });

    document.addEventListener('keydown', event => {
        if (modal.hidden) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeGame();
        } else if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'a') {
            event.preventDefault();
            moveBasket(-1);
        } else if (event.key === 'ArrowRight' || event.key.toLowerCase() === 'd') {
            event.preventDefault();
            moveBasket(1);
        }
    });

    updateSoundButton();
    draw();
}
