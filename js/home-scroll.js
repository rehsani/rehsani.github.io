/**
 * Home page scroll effects.
 *
 * Blog section: the screen stays pinned while scrolling steps through the posts.
 * Landing photo: moves slowly closer as it scrolls past.
 * About: scrolling zooms into the monitor in the photo, and the text on it grows to full size.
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
  var aboutText = aboutSection.querySelector('.about-inner');
  var stage = aboutSection.querySelector('.about-stage');
  var room = stage.querySelector('.about-room');
  var storm = stage.querySelector('.about-storm');
  // Corners of the monitor's screen in the photo, clockwise from top left, in photo pixels.
  var MONITOR = [[314.8, 384.2], [496.2, 381.6], [502.4, 505], [323.6, 533.2]];
  var ZOOM_SCREENS = 0.9; // screens of scrolling spent on the zoom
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
    if (canMove.matches) zoomAbout();
    if (!canPin.matches) {
      if (canMove.matches) zoomList(screen);
      return;
    }
    landing.style.setProperty('--leave', clamp(-landing.getBoundingClientRect().top / screen));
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

  /** CSS matrix that places a w by h box onto four corners, clockwise from top left. */
  function boxToCorners(w, h, c) {
    var dx1 = c[1][0] - c[2][0], dx2 = c[3][0] - c[2][0], dx3 = c[0][0] - c[1][0] + c[2][0] - c[3][0];
    var dy1 = c[1][1] - c[2][1], dy2 = c[3][1] - c[2][1], dy3 = c[0][1] - c[1][1] + c[2][1] - c[3][1];
    var det = dx1 * dy2 - dx2 * dy1;
    var g = (dx3 * dy2 - dx2 * dy3) / det;
    var k = (dx1 * dy3 - dx3 * dy1) / det;
    return 'matrix3d(' + [
      (c[1][0] - c[0][0] + g * c[1][0]) / w, (c[1][1] - c[0][1] + g * c[1][1]) / w, 0, g / w,
      (c[3][0] - c[0][0] + k * c[3][0]) / h, (c[3][1] - c[0][1] + k * c[3][1]) / h, 0, k / h,
      0, 0, 1, 0,
      c[0][0], c[0][1], 0, 1
    ].join(',') + ')';
  }

  /** Smallest zoom at which the monitor, centered, covers a w by h screen. */
  function zoomToCover(corners, center, w, h) {
    var zoom = 1;
    corners.forEach(function (a, i) {
      var b = corners[(i + 1) % 4];
      var ex = b[0] - a[0], ey = b[1] - a[1];
      var edge = ex * (center[1] - a[1]) - ey * (center[0] - a[0]);
      var reach = (Math.abs(ex) * h + Math.abs(ey) * w) / 2;
      zoom = Math.max(zoom, reach / edge);
    });
    return zoom * 1.02;
  }

  /** Move into the monitor, and grow the text on it, as the About section scrolls. */
  function zoomAbout() {
    var w = stage.clientWidth;
    var h = stage.clientHeight;
    var box = aboutSection.getBoundingClientRect();
    var scrolled = -box.top / h;
    if (scrolled < -1.1 || box.bottom < 0) return;

    // The photo covers the screen, shifted so the monitor is in view on narrow screens.
    var fit = Math.max(w / 1344, h / 756);
    var left = Math.min(0, Math.max(w - 1344 * fit, w / 2 - 409 * fit));
    var top = (h - 756 * fit) / 2;
    var corners = MONITOR.map(function (c) { return [left + c[0] * fit, top + c[1] * fit]; });
    var center = [0, 1].map(function (n) {
      return corners.reduce(function (sum, c) { return sum + c[n]; }, 0) / 4;
    });

    // Zoom about the one point that ends with the monitor in the middle of the screen.
    var full = zoomToCover(corners, center, w, h);
    var fixedX = (w / 2 - full * center[0]) / (1 - full);
    var fixedY = (h / 2 - full * center[1]) / (1 - full);
    var t = clamp(scrolled / ZOOM_SCREENS);
    var eased = t * t * (3 - 2 * t);
    var zoom = Math.pow(full, eased);
    function moveTo(p, scale) { return [fixedX + (p[0] - fixedX) * scale, fixedY + (p[1] - fixedY) * scale]; }
    function moved(p) { return moveTo(p, zoom); }

    var corner = moved([left, top]);
    room.style.transform = 'translate(' + corner[0] + 'px,' + corner[1] + 'px) scale(' + fit * zoom + ')';
    var monitor = corners.map(moved);
    storm.style.transform = boxToCorners(1920, 1080, monitor);
    aboutSection.style.setProperty('--dark', 0.5 + 0.22 * eased);

    placeText(w, h, monitor, full, eased, function (p) { return moveTo(p, zoom / full); });

    var leaving = clamp((1.4 - box.bottom / h) / 0.4);
    stage.style.setProperty('--edges', Math.max(1 - clamp(scrolled / 0.4), leaving));
  }

  /** Lay the text on the tilted monitor, turning to its normal place as progress goes from 0 to 1. */
  function placeText(w, h, monitor, full, progress, camera) {
    if (progress === 1) {
      aboutText.style.transform = '';
      return;
    }
    var x = aboutText.offsetLeft;
    var y = parseFloat(getComputedStyle(aboutText).top);
    // The page area that has to fit on the monitor: the screen, or more when the text is taller.
    var area = Math.max(h, y + aboutText.offsetHeight);
    var straight = [[0, 0], [w, 0], [w, area], [0, area]].map(camera);
    function side(a, b) { return Math.hypot(monitor[a][0] - monitor[b][0], monitor[a][1] - monitor[b][1]); }
    var growth = Math.hypot(straight[1][0] - straight[0][0], straight[1][1] - straight[0][1]) / w;
    var shrink = growth * h / area;
    var across = w * shrink / ((side(0, 1) + side(3, 2)) / 2);
    var down = area * shrink / ((side(0, 3) + side(1, 2)) / 2);
    var tilted = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (s) {
      var u = 0.5 + s[0] * across / 2, v = 0.5 + s[1] * down / 2;
      return [0, 1].map(function (n) {
        return (1 - v) * ((1 - u) * monitor[0][n] + u * monitor[1][n]) + v * ((1 - u) * monitor[3][n] + u * monitor[2][n]);
      });
    });
    // Turns late, so tall text stays inside the monitor while its edges are in view.
    var turn = Math.pow(progress, 4);
    var place = tilted.map(function (p, i) {
      return [p[0] + (straight[i][0] - p[0]) * turn, p[1] + (straight[i][1] - p[1]) * turn];
    });
    aboutText.style.transform = 'translate(' + -x + 'px,' + -y + 'px) ' + boxToCorners(w, area, place) +
      ' translate(' + x + 'px,' + y + 'px)';
  }

  /** Tell the styles how tall the About text is, so they can hold it in the middle of the screen. */
  function fitAbout() {
    aboutSection.classList.toggle('is-zoom', canMove.matches);
    if (!canMove.matches) {
      aboutText.style.transform = '';
      return;
    }
    aboutSection.style.setProperty('--read-at', ZOOM_SCREENS * 100 + 'vh');
    aboutSection.style.setProperty('--text-h', aboutText.offsetHeight + 'px');
  }

  /** Page position where the About text can be read. */
  function aboutTextTop() {
    var top = aboutSection.getBoundingClientRect().top + window.scrollY;
    if (!aboutSection.classList.contains('is-zoom')) return top;
    return top + (ZOOM_SCREENS + 0.05) * stage.clientHeight;
  }

  /** Start at the About text. The browser scrolls to the section itself while loading, so
      go again once loaded, unless the visitor has moved by then. */
  function openAtAboutText() {
    var moved = false;
    function go() {
      if (!moved) window.scrollTo({ top: aboutTextTop(), behavior: 'instant' });
    }
    ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(function (type) {
      window.addEventListener(type, function () { moved = true; }, { once: true, passive: true });
    });
    // Without the glide, which would carry on after go() and end short of the text.
    document.documentElement.style.scrollBehavior = 'auto';
    go();
    window.addEventListener('load', function () {
      setTimeout(function () {
        go();
        document.documentElement.style.scrollBehavior = '';
      }, 50);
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
    }
    update();
  }

  steps.forEach(function (step, i) {
    step.addEventListener('click', function () {
      var top = section.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + (range() * (i + 0.3)) / scenes.length, behavior: 'smooth' });
    });
  });

  function resized() {
    fitAbout();
    queueUpdate();
  }

  canPin.addEventListener('change', applyMode);
  canMove.addEventListener('change', resized);
  window.addEventListener('scroll', queueUpdate, { passive: true });
  window.addEventListener('resize', resized);
  window.addEventListener('load', resized);
  fitAbout();
  applyMode();

  // Menu links to a far section jump straight there; gliding would play every
  // scene on the way. Near sections keep the smooth scroll.
  document.addEventListener('click', function (event) {
    var link = event.target.closest('a[href^="#"]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var id = link.getAttribute('href').slice(1);
    var target = id && document.getElementById(id);
    var distance = target ? target.getBoundingClientRect().top : -window.scrollY;
    // About starts on the photo, so its links go on to where the text shows.
    if (target === aboutSection && aboutSection.classList.contains('is-zoom')) {
      event.preventDefault();
      if (window.location.hash !== '#about') history.pushState(null, '', '#about');
      // Tab and screen readers go on from the text, as they do after a normal link.
      aboutText.tabIndex = -1;
      aboutText.focus({ preventScroll: true });
      var near = Math.abs(distance) < window.innerHeight * 1.5;
      window.scrollTo({ top: aboutTextTop(), behavior: near ? 'smooth' : 'instant' });
      return;
    }
    if (Math.abs(distance) < window.innerHeight * 1.5) return;
    document.documentElement.style.scrollBehavior = 'auto';
    setTimeout(function () {
      document.documentElement.style.scrollBehavior = '';
    }, 100);
  });

  // Arriving from another page (index.html#contact): pinning has just made the
  // page taller, so go to the section again, without the glide.
  var arrival = window.location.hash && document.getElementById(window.location.hash.slice(1));
  if (arrival === aboutSection) {
    // After a reload or the back button, the browser returns to where the visitor was.
    var visit = performance.getEntriesByType('navigation')[0];
    if (!visit || visit.type === 'navigate') openAtAboutText();
  } else if (arrival) arrival.scrollIntoView({ behavior: 'instant' });
})();
