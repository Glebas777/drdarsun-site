const videos = [...document.querySelectorAll('.video-background .bg-video[data-video-src]')];

if (videos.length) {
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let activeVideo = videos[0];
    let nextIndex = 1 % videos.length;
    let switchTimer;
    let switchPending = false;
    let transition = 0;

    function loadVideo(video) {
        if (!video.hasAttribute('src')) {
            video.src = video.dataset.videoSrc;
            video.load();
        }
    }

    function clearSwitchTimer() {
        window.clearInterval(switchTimer);
        switchTimer = undefined;
    }

    async function switchVideo() {
        if (switchPending || document.hidden || motionPreference.matches || videos.length < 2) return;
        switchPending = true;
        const switchId = ++transition;
        const nextVideo = videos[nextIndex];
        loadVideo(nextVideo);

        try {
            await nextVideo.play();
            if (switchId !== transition || document.hidden || motionPreference.matches) {
                nextVideo.pause();
                return;
            }

            nextVideo.classList.add('active');
            activeVideo.classList.remove('active');
            activeVideo.pause();
            activeVideo.removeAttribute('src');
            activeVideo.load();
            activeVideo = nextVideo;
            nextIndex = (nextIndex + 1) % videos.length;
        } catch (error) {
            console.warn('Auth background video could not start:', error?.name || 'PlaybackError');
            nextVideo.pause();
            nextVideo.removeAttribute('src');
            nextVideo.load();
        } finally {
            switchPending = false;
        }
    }

    function startPlayback() {
        if (document.hidden) return;
        loadVideo(activeVideo);
        if (motionPreference.matches) {
            activeVideo.pause();
            clearSwitchTimer();
            return;
        }
        activeVideo.play().catch(error => {
            console.warn('Auth background video could not start:', error?.name || 'PlaybackError');
        });
        if (videos.length > 1 && !switchTimer) {
            switchTimer = window.setInterval(switchVideo, 15_000);
        }
    }

    function pausePlayback() {
        transition += 1;
        clearSwitchTimer();
        activeVideo.pause();
        videos.forEach(video => {
            if (video !== activeVideo && video.hasAttribute('src')) {
                video.pause();
                video.removeAttribute('src');
                video.load();
            }
        });
        switchPending = false;
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) pausePlayback();
        else startPlayback();
    });
    const handleMotionChange = () => {
        if (motionPreference.matches) pausePlayback();
        else startPlayback();
    };
    if (motionPreference.addEventListener) motionPreference.addEventListener('change', handleMotionChange);
    else motionPreference.addListener(handleMotionChange);

    startPlayback();
}
