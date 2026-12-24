/**
 * Home page scroll effects.
 *
 * Blog section: the screen stays pinned while scrolling steps through the posts.
 * Landing and About photos: move slowly closer as they scroll past.
 * About box: fades in the first time it comes into view.
 *
 * On small or upright screens the posts are a plain list, as they are without JavaScript,
 * and each photo zooms slowly while it crosses the screen.
 * All motion is off when the visitor asks for reduced motion.
 */
(function () {
  'use strict';

  var section = document.getElementById('latest');
  var scenes = [].slice.call(section.querySelectorAll('.scene'));
  var steps = [].slice.call(section.querySelectorAll('.scene-steps button'));
  var canPin = window.matchMedia(
    '(min-width: 1001px) and (min-height: 560px) and (orientation: landscape) and (prefers-reduced-motion: no-preference)'
  );
  var canMove = window.matchMedia('(prefers-reduced-motion: no-preference)');
  var landing = document.querySelector('.landing-hero');
  var aboutSection = document.getElementById('about');
  var queued = false;

  /** How far the pinned section can scroll, in pixels. */
  function range() {
    return section.offsetHeight - window.innerHeight;
  }

  /** Limit a number to the range 0 to 1. */
  function clamp(n) {
    return Math.min(1, Math.max(0, n));
  }

  /** Show the post that matches the scroll position and fill the progress bars. */
  function update() {
    queued = false;
    var screen = window.innerHeight;
    if (!canPin.matches) {
      if (canMove.matches) zoomList(screen);
      return;
    }
    landing.style.setProperty('--leave', clamp(-landing.getBoundingClientRect().top / screen));
    var aboutBox = aboutSection.getBoundingClientRect();
    aboutSection.style.setProperty('--pass', clamp((screen - aboutBox.top) / (screen + aboutBox.height)));
    var done = clamp(-section.getBoundingClientRect().top / range());
    var position = done * scenes.length;
    var current = Math.min(scenes.length - 1, Math.floor(position));
    scenes.forEach(function (scene, i) {
      scene.classList.toggle('is-current', i === current);
      scene.classList.toggle('is-past', i < current);
      var fill = clamp(position - i);
      scene.style.setProperty('--progress', fill);
      steps[i].style.setProperty('--progress', fill);
      if (i === current) steps[i].setAttribute('aria-current', 'step');
      else steps[i].removeAttribute('aria-current');
    });
  }

  /** Plain list: zoom each photo from 0 to 1 as it moves from the bottom of the screen to the top. */
  function zoomList(screen) {
    scenes.forEach(function (scene) {
      var box = scene.querySelector('.scene-picture').getBoundingClientRect();
      scene.style.setProperty('--zoom', clamp((screen - box.top) / (screen + box.height)));
    });
  }

  function queueUpdate() {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(update);
  }

  function applyMode() {
    section.classList.toggle('is-pinned', canPin.matches);
    if (!canPin.matches) {
      landing.style.removeProperty('--leave');
      aboutSection.style.removeProperty('--pass');
    }
    update();
  }

  steps.forEach(function (step, i) {
    step.addEventListener('click', function () {
      var top = section.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + (range() * (i + 0.3)) / scenes.length, behavior: 'smooth' });
    });
  });

  canPin.addEventListener('change', applyMode);
  window.addEventListener('scroll', queueUpdate, { passive: true });
  window.addEventListener('resize', queueUpdate);
  applyMode();

  // Menu links to a far section jump straight there; gliding would play every
  // scene on the way. Near sections keep the smooth scroll.
  document.addEventListener('click', function (event) {
    var link = event.target.closest('a[href^="#"]');
    if (!link) return;
    var id = link.getAttribute('href').slice(1);
    var target = id && document.getElementById(id);
    var distance = target ? target.getBoundingClientRect().top : -window.scrollY;
    if (Math.abs(distance) < window.innerHeight * 1.5) return;
    document.documentElement.style.scrollBehavior = 'auto';
    setTimeout(function () {
      document.documentElement.style.scrollBehavior = '';
    }, 100);
  });

  // Arriving from another page (index.html#contact): pinning has just made the
  // page taller, so go to the section again, without the glide.
  var arrival = window.location.hash && document.getElementById(window.location.hash.slice(1));
  if (arrival) arrival.scrollIntoView({ behavior: 'instant' });

  var about = document.querySelector('#about .about-inner');
  if (canPin.matches && 'IntersectionObserver' in window) {
    about.classList.add('will-reveal');
    var observer = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      about.classList.add('is-revealed');
      observer.disconnect();
    }, { threshold: 0.15 });
    observer.observe(about);
  }
})();
