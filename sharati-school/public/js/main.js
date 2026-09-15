(function () {
  // ---- mobile nav ----
  var burger = document.getElementById('burger');
  var menu = document.getElementById('menu');
  if (burger && menu) {
    var scrim = document.createElement('div');
    scrim.className = 'scrim';
    document.body.appendChild(scrim);
    var setOpen = function (open) {
      menu.classList.toggle('open', open);
      scrim.classList.toggle('on', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.body.style.overflow = open ? 'hidden' : '';
    };
    burger.addEventListener('click', function () { setOpen(!menu.classList.contains('open')); });
    scrim.addEventListener('click', function () { setOpen(false); });
    menu.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { setOpen(false); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
  }

  // ---- sticky shadow ----
  var nav = document.getElementById('nav');
  if (nav) {
    var onScroll = function () { nav.classList.toggle('stuck', window.scrollY > 10); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // ---- reveal on scroll ----
  var els = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && els.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px' });
    els.forEach(function (el) { io.observe(el); });
  } else {
    els.forEach(function (el) { el.classList.add('in'); });
  }

  // ---- gallery filter + lightbox ----
  var grid = document.getElementById('gal-grid');
  if (grid) {
    var items = Array.prototype.slice.call(grid.querySelectorAll('.gal-item'));
    document.querySelectorAll('.gal-filters button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('.gal-filters button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        var cat = b.dataset.cat;
        items.forEach(function (it) {
          it.style.display = (cat === 'all' || it.dataset.cat === cat) ? '' : 'none';
        });
      });
    });

    var lb = document.getElementById('lightbox');
    var lbImg = lb.querySelector('img');
    var lbCap = lb.querySelector('.lb-cap');
    var idx = 0;
    var visible = function () { return items.filter(function (i) { return i.style.display !== 'none'; }); };
    var show = function (i) {
      var list = visible();
      if (!list.length) return;
      idx = (i + list.length) % list.length;
      var el = list[idx];
      lbImg.src = el.dataset.full;
      lbImg.alt = el.dataset.caption || 'School photo';
      lbCap.textContent = el.dataset.caption || '';
      lb.classList.add('on');
      document.body.style.overflow = 'hidden';
    };
    var close = function () { lb.classList.remove('on'); document.body.style.overflow = ''; };
    items.forEach(function (it) {
      it.addEventListener('click', function () { show(visible().indexOf(it)); });
    });
    lb.querySelector('.lb-close').addEventListener('click', close);
    lb.querySelector('.lb-next').addEventListener('click', function (e) { e.stopPropagation(); show(idx + 1); });
    lb.querySelector('.lb-prev').addEventListener('click', function (e) { e.stopPropagation(); show(idx - 1); });
    lb.addEventListener('click', function (e) { if (e.target === lb) close(); });
    document.addEventListener('keydown', function (e) {
      if (!lb.classList.contains('on')) return;
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') show(idx + 1);
      if (e.key === 'ArrowLeft') show(idx - 1);
    });
  }

  // ---- confirm deletes (admin) ----
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) { if (!confirm(f.dataset.confirm)) e.preventDefault(); });
  });
})();
