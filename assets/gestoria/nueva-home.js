(() => {
  const menu = document.querySelector('.menu-toggle');
  const mobile = document.querySelector('.mobile-nav');
  menu.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    mobile.hidden = !open;
  });
  mobile.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    mobile.hidden = true;
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', 'Abrir menú');
  }));

  const film = document.querySelector('.portal-film');
  const desktop = film?.querySelector('.portal-film-desktop');
  const mobileVideo = film?.querySelector('.portal-film-mobile');
  if (!film || !desktop || !mobileVideo) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = matchMedia('(max-width:700px)');
  let visible = false;
  function updateFilm() {
    const active = narrow.matches ? mobileVideo : desktop;
    const playing = visible && !document.hidden && !reduced.matches;
    for (const video of [desktop, mobileVideo]) {
      if (video !== active || !playing) { video.pause(); continue; }
      if (!video.getAttribute('src')) video.src = video.dataset.src;
      void video.play().catch(() => { video.pause(); });
    }
  }
  document.addEventListener('visibilitychange', updateFilm);
  reduced.addEventListener('change', updateFilm);
  narrow.addEventListener('change', updateFilm);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; updateFilm(); }, { threshold: .12 }).observe(film);
  } else { visible = true; updateFilm(); }
})();
