/* The photograph and native playback controls work before this enhancement loads. */
(() => {
  const container = document.querySelector('[data-business-film]');
  if (!container) return;
  const video = container.querySelector('video');
  const button = container.querySelector('.business-film__toggle');
  const label = button.querySelector('[data-motion-label]');
  if (!video.canPlayType('video/mp4')) return;

  const picture = container.querySelector('.business-film__picture');
  const expand = container.querySelector('.business-film__expand');
  if (document.fullscreenEnabled && picture.requestFullscreen) {
    expand.hidden = false;
    expand.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement === picture) await document.exitFullscreen();
        else await picture.requestFullscreen();
      } catch {
        const file = container.querySelector('figcaption a');
        file.focus();
        expand.hidden = true;
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const label = document.fullscreenElement === picture ? 'Exit full screen' : 'Enter full screen';
      expand.setAttribute('aria-label', label);
      expand.title = label;
    });
  }
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let automaticAttempted = false;
  function update() {
    const playing = !video.paused && !video.ended;
    button.dataset.state = playing ? 'playing' : 'stopped';
    label.textContent = playing ? 'Pause film' : video.ended ? 'Replay film' : 'Play film';
  }
  function play() {
    if (video.ended) video.currentTime = 0;
    video.play().catch(update);
  }
  button.addEventListener('click', () => {
    automaticAttempted = true;
    if (video.paused || video.ended) play();
    else video.pause();
  });
  for (const name of ['playing', 'pause', 'ended']) video.addEventListener(name, update);
  video.addEventListener('error', () => {
    button.hidden = true;
    video.controls = true;
  });
  video.controls = false;
  button.hidden = false;
  update();

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        video.pause();
      } else if (!automaticAttempted && !motion.matches &&
                 !navigator.connection?.saveData && !document.hidden) {
        automaticAttempted = true;
        play();
      }
    }, { threshold: 0.2 }).observe(video);
  }
  motion.addEventListener('change', () => {
    if (motion.matches) {
      automaticAttempted = true;
      video.pause();
      if (video.readyState >= 1) video.currentTime = 0;
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });
})();
