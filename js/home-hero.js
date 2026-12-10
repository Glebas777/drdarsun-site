const globeCanvas = document.querySelector('[data-oil-globe]');
const globeContext = globeCanvas?.getContext('2d');

if (globeCanvas && globeContext) {
    const radians = Math.PI / 180;
    const continents = [
        [[-168, 70], [-150, 61], [-133, 55], [-129, 48], [-123, 42], [-117, 32], [-106, 28], [-99, 20], [-90, 18], [-82, 25], [-80, 32], [-72, 42], [-60, 50], [-80, 55], [-95, 55], [-115, 65], [-140, 72]],
        [[-81, 12], [-70, 10], [-58, 8], [-48, -2], [-38, -8], [-43, -24], [-53, -35], [-65, -55], [-74, -44], [-72, -23], [-79, -8]],
        [[-10, 36], [-10, 55], [2, 66], [25, 70], [42, 60], [50, 48], [36, 40], [30, 35], [15, 36]],
        [[-17, 35], [8, 37], [34, 31], [50, 12], [43, -12], [33, -34], [18, -35], [7, -17], [-5, 5], [-15, 15]],
        [[-10, 70], [30, 72], [50, 63], [68, 72], [100, 76], [130, 69], [163, 61], [178, 49], [160, 40], [142, 36], [125, 22], [108, 5], [100, 10], [84, 18], [75, 28], [58, 35], [48, 48], [36, 52], [25, 55], [12, 47], [-2, 52]],
        [[112, -11], [132, -10], [154, -18], [153, -38], [137, -44], [119, -35]],
        [[-53, 82], [-25, 80], [-18, 68], [-40, 58], [-55, 62]]
    ];
    let width = 0;
    let height = 0;
    let rotation = 0;
    let lastFrame = 0;
    let animationFrame = 0;
    let frameInterval = 1000 / 45;
    let isVisible = true;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    function projectMapPoint(longitude, latitude) {
        const lat = latitude * radians;
        const lon = longitude * radians + rotation;
        const latitudeRadius = Math.cos(lat);
        return {
            x: latitudeRadius * Math.sin(lon),
            y: -Math.sin(lat),
            depth: latitudeRadius * Math.cos(lon)
        };
    }

    function sampleContinent(polygon) {
        const points = [];
        polygon.forEach(([longitude, latitude], index) => {
            const [nextLongitude, nextLatitude] = polygon[(index + 1) % polygon.length];
            const segments = Math.max(
                1,
                Math.ceil(Math.max(Math.abs(nextLongitude - longitude), Math.abs(nextLatitude - latitude)) / 5)
            );
            for (let step = 0; step < segments; step += 1) {
                const progress = step / segments;
                points.push(projectMapPoint(
                    longitude + (nextLongitude - longitude) * progress,
                    latitude + (nextLatitude - latitude) * progress
                ));
            }
        });
        return points;
    }

    function findHorizonCrossing(start, end) {
        const progress = start.depth / (start.depth - end.depth);
        const x = start.x + (end.x - start.x) * progress;
        const y = start.y + (end.y - start.y) * progress;
        const length = Math.hypot(x, y) || 1;
        return { x: x / length, y: y / length, depth: 0, horizon: true };
    }

    function findVisibleHemisphereRuns(points) {
        const firstBacksidePoint = points.findIndex(point => point.depth < 0);
        if (firstBacksidePoint === -1) return [points];

        const runs = [];
        let run = [];
        for (let step = 1; step <= points.length; step += 1) {
            const previous = points[(firstBacksidePoint + step - 1) % points.length];
            const point = points[(firstBacksidePoint + step) % points.length];
            const previousIsVisible = previous.depth >= 0;
            const pointIsVisible = point.depth >= 0;

            if (!previousIsVisible && pointIsVisible) {
                run = [findHorizonCrossing(previous, point), point];
            } else if (previousIsVisible && pointIsVisible) {
                run.push(point);
            } else if (previousIsVisible && !pointIsVisible) {
                run.push(findHorizonCrossing(previous, point));
                if (run.length >= 3) runs.push(run);
                run = [];
            }
        }
        return runs;
    }

    function drawVisibleContinentRun(points, centerX, centerY, radius) {
        if (points.length < 3) return;

        globeContext.beginPath();
        globeContext.moveTo(centerX + points[0].x * radius, centerY + points[0].y * radius);
        points.slice(1).forEach(point => {
            globeContext.lineTo(centerX + point.x * radius, centerY + point.y * radius);
        });
        const first = points[0];
        const last = points[points.length - 1];
        if (first.horizon && last.horizon) {
            const startAngle = Math.atan2(last.y, last.x);
            const endAngle = Math.atan2(first.y, first.x);
            let angleDelta = endAngle - startAngle;
            if (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
            if (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
            const steps = Math.max(2, Math.ceil(Math.abs(angleDelta) * radius / 8));
            for (let step = 1; step <= steps; step += 1) {
                const angle = startAngle + angleDelta * step / steps;
                globeContext.lineTo(
                    centerX + Math.cos(angle) * radius,
                    centerY + Math.sin(angle) * radius
                );
            }
        }
        globeContext.closePath();
        globeContext.fill();
        globeContext.stroke();
    }

    function drawContinent(polygon, centerX, centerY, radius) {
        findVisibleHemisphereRuns(sampleContinent(polygon)).forEach(points => {
            drawVisibleContinentRun(points, centerX, centerY, radius);
        });
    }

    function drawContinents(centerX, centerY, radius) {
        const land = globeContext.createLinearGradient(centerX - radius, centerY - radius, centerX + radius, centerY + radius);
        land.addColorStop(0, 'rgba(247, 220, 133, .96)');
        land.addColorStop(1, 'rgba(211, 170, 72, .9)');
        globeContext.save();
        globeContext.fillStyle = land;
        globeContext.strokeStyle = 'rgba(255, 243, 196, .56)';
        globeContext.lineWidth = Math.max(.7, radius * .004);
        globeContext.lineJoin = 'round';
        continents.forEach(polygon => drawContinent(polygon, centerX, centerY, radius));
        globeContext.restore();
    }

    function drawGlobe() {
        if (!width || !height) return;
        const centerX = width / 2;
        const centerY = height / 2;
        const radius = Math.min(width, height) * 0.42;
        globeContext.clearRect(0, 0, width, height);

        const surface = globeContext.createRadialGradient(
            centerX - radius * 0.3,
            centerY - radius * 0.38,
            radius * 0.04,
            centerX,
            centerY,
            radius
        );
        surface.addColorStop(0, 'rgba(255, 245, 204, .17)');
        surface.addColorStop(0.55, 'rgba(228, 201, 111, .08)');
        surface.addColorStop(1, 'rgba(9, 43, 29, .16)');
        globeContext.beginPath();
        globeContext.arc(centerX, centerY, radius, 0, Math.PI * 2);
        globeContext.fillStyle = surface;
        globeContext.fill();

        globeContext.save();
        globeContext.beginPath();
        globeContext.arc(centerX, centerY, radius, 0, Math.PI * 2);
        globeContext.clip();
        globeContext.strokeStyle = 'rgba(235, 213, 147, .035)';
        globeContext.lineWidth = Math.max(0.7, radius * 0.003);
        for (let latitude = -60; latitude <= 60; latitude += 30) {
            const angle = latitude * radians;
            globeContext.beginPath();
            globeContext.ellipse(
                centerX,
                centerY - Math.sin(angle) * radius,
                Math.cos(angle) * radius,
                Math.max(2, Math.cos(angle) * radius * 0.17),
                0,
                0,
                Math.PI * 2
            );
            globeContext.stroke();
        }
        for (let meridian = -1; meridian <= 1; meridian += 1) {
            const widthFactor = Math.abs(Math.cos(rotation + meridian * 0.72));
            globeContext.beginPath();
            globeContext.ellipse(centerX, centerY, Math.max(2, radius * widthFactor), radius, 0, 0, Math.PI * 2);
            globeContext.stroke();
        }

        drawContinents(centerX, centerY, radius);
        globeContext.restore();

        globeContext.beginPath();
        globeContext.arc(centerX, centerY, radius, 0, Math.PI * 2);
        globeContext.strokeStyle = 'rgba(240, 217, 135, .37)';
        globeContext.lineWidth = 1;
        globeContext.stroke();
    }

    function resizeGlobe() {
        const bounds = globeCanvas.getBoundingClientRect();
        width = bounds.width;
        height = bounds.height;
        frameInterval = width < 560 ? 1000 / 20 : 1000 / 24;
        const pixelRatio = Math.min(window.devicePixelRatio || 1, width < 560 ? 1 : 1.25);
        globeCanvas.width = Math.round(width * pixelRatio);
        globeCanvas.height = Math.round(height * pixelRatio);
        globeContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        drawGlobe();
    }

    function animate(timestamp) {
        animationFrame = 0;
        if (!isVisible || document.hidden || reducedMotion.matches) return;
        if (lastFrame && timestamp - lastFrame < frameInterval) {
            animationFrame = window.requestAnimationFrame(animate);
            return;
        }
        if (lastFrame) rotation += ((timestamp - lastFrame) / 1000) * 0.22;
        lastFrame = timestamp;
        drawGlobe();
        animationFrame = window.requestAnimationFrame(animate);
    }

    function updateAnimation() {
        if (isVisible && !document.hidden && !reducedMotion.matches && !animationFrame) {
            animationFrame = window.requestAnimationFrame(animate);
        } else if (reducedMotion.matches) {
            if (animationFrame) window.cancelAnimationFrame(animationFrame);
            animationFrame = 0;
            lastFrame = 0;
            drawGlobe();
        }
    }

    if ('ResizeObserver' in window) {
        new ResizeObserver(resizeGlobe).observe(globeCanvas);
    } else {
        window.addEventListener('resize', resizeGlobe);
    }
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(([entry]) => {
            isVisible = entry.isIntersecting;
            if (!isVisible) {
                window.cancelAnimationFrame(animationFrame);
                animationFrame = 0;
                lastFrame = 0;
            }
            updateAnimation();
        }, { rootMargin: '80px' }).observe(globeCanvas);
    }
    document.addEventListener('visibilitychange', updateAnimation);
    reducedMotion.addEventListener?.('change', updateAnimation);
    resizeGlobe();
    updateAnimation();
}

const heroHeadline = document.querySelector('[data-hero-headline]');

if (heroHeadline) {
    const headlines = [
        'Вкус начинается с заботы.',
        'Новые вкусы каждый день.',
        'Семена. Орехи. Вдохновение.'
    ];
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let headlineIndex = 0;
    let characterIndex = headlines[0].length;
    let isDeleting = true;
    let headlineTimer;

    function scheduleHeadline(delay) {
        window.clearTimeout(headlineTimer);
        headlineTimer = window.setTimeout(animateHeadline, delay);
    }

    function animateHeadline() {
        if (document.hidden || reducedMotion.matches) return;

        const headline = headlines[headlineIndex];
        if (isDeleting) {
            characterIndex = Math.max(0, characterIndex - 1);
            heroHeadline.textContent = headline.slice(0, characterIndex);
            if (characterIndex === 0) {
                headlineIndex = (headlineIndex + 1) % headlines.length;
                isDeleting = false;
                scheduleHeadline(280);
                return;
            }
            scheduleHeadline(28);
            return;
        }

        characterIndex = Math.min(headline.length, characterIndex + 1);
        heroHeadline.textContent = headline.slice(0, characterIndex);
        if (characterIndex === headline.length) {
            isDeleting = true;
            scheduleHeadline(1800);
            return;
        }
        scheduleHeadline(56);
    }

    function resetHeadlineAnimation() {
        window.clearTimeout(headlineTimer);
        headlineIndex = 0;
        characterIndex = headlines[0].length;
        isDeleting = true;
        heroHeadline.textContent = headlines[0];
        if (!reducedMotion.matches && !document.hidden) scheduleHeadline(2200);
    }

    document.addEventListener('visibilitychange', resetHeadlineAnimation);
    reducedMotion.addEventListener?.('change', resetHeadlineAnimation);
    resetHeadlineAnimation();
}
