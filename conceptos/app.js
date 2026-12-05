/* Conceptos: everything is rendered from concepts.json.
   To add or change a concept, edit concepts.json (or use `node concepts.mjs add`),
   never this file. */
(function () {
  'use strict';
  var API = window.CONCEPTOS_API || './api'; // POST {API}/propose, handled by server.mjs locally
  var $ = function (s) { return document.querySelector(s); };
  var data, byId = {}, cats = {}, order = [], activeCat = 'all', current = null;

  // ---------- helpers ----------
  function norm(s) { return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function toast(msg, err) {
    var t = $('#toast'); t.textContent = msg; t.className = 'toast on' + (err ? ' err' : '');
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.className = 'toast'; }, 3200);
  }
  // Wrap the matched part of `text` in <mark>, comparing accent-insensitively.
  function highlight(node, text, q) {
    var i = q ? norm(text).indexOf(q) : -1;
    if (i < 0) { node.textContent = text; return node; }
    node.append(text.slice(0, i), el('mark', null, text.slice(i, i + q.length)), text.slice(i + q.length));
    return node;
  }

  // ---------- search ----------
  function score(c, q) {
    if (!q) return 1;
    var t = norm(c.term);
    if (t.indexOf(q) === 0) return 100;
    if (t.indexOf(q) > 0) return 80;
    if ((c.aliases || []).some(function (a) { return norm(a).indexOf(q) >= 0; })) return 60;
    if (norm(c.short).indexOf(q) >= 0) return 30;
    if (norm(c.definition).indexOf(q) >= 0) return 20;
    return 0;
  }

  function render() {
    var q = norm($('#q').value), list = $('#list'), shown = 0;
    list.textContent = '';
    data.categories.forEach(function (cat) {
      if (activeCat !== 'all' && activeCat !== cat.id) return;
      var items = data.concepts
        .filter(function (c) { return c.category === cat.id; })
        .map(function (c) { return { c: c, s: score(c, q) }; })
        .filter(function (x) { return x.s > 0; })
        .sort(function (a, b) { return b.s - a.s || a.c.term.localeCompare(b.c.term, 'en'); });
      if (!items.length) return;
      shown += items.length;
      var sec = el('section', 'cat'), head = el('div', 'cat-head'), grid = el('div', 'grid');
      head.append(el('span', 'sw c-' + cat.slot), el('h2', null, cat.name), el('small', null, cat.blurb));
      items.forEach(function (x) {
        var c = x.c, a = el('a', 'tile press');
        a.href = '#c/' + c.id;
        a.append(highlight(el('span', 'k c-' + cat.slot), c.term, q), el('span', 's', c.short));
        if (c.doodle) a.append(el('span', 'pic', '✎ with drawing'));
        grid.append(a);
      });
      sec.append(head, grid); list.append(sec);
    });
    var empty = $('#empty');
    empty.hidden = shown > 0;
    $('#today').hidden = !!q || activeCat !== 'all';
    if (!shown) {
      var raw = $('#q').value.trim();
      empty.textContent = '';
      empty.append('We don\'t have "' + raw + '" yet. ');
      var b = el('a', null, 'Want to suggest it?'); b.href = '#propose';
      b.onclick = function () { $('#p-term').value = raw; setTimeout(function () { $('#p-def').focus(); }, 300); };
      empty.append(b);
    }
  }

  // ---------- concept card ----------
  function open(id) {
    var c = byId[id]; if (!c) return;
    var cat = cats[c.category], dlg = $('#card');
    current = c;
    $('#c-cat').textContent = cat.name; $('#c-cat').className = 'badge c-' + cat.slot;
    $('#c-term').textContent = c.term;
    $('#c-aka').textContent = (c.aliases || []).length ? 'Also: ' + c.aliases.join(' · ') : '';
    $('#c-def').textContent = c.definition;
    showDoodle(c);
    $('#c-ask-box').hidden = !c.ask;
    $('#c-ask').textContent = c.ask ? '“' + c.ask + '”' : '';
    $('#c-copy').textContent = 'Copy';
    document.title = c.term + ' · Conceptos';
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }
  // Doodles are inlined (not <img>) so their strokes and fills follow the theme's CSS variables.
  var svgCache = {};
  function showDoodle(c) {
    var fig = $('#c-fig');
    fig.hidden = !c.doodle; fig.textContent = '';
    if (!c.doodle) return;
    (svgCache[c.doodle] = svgCache[c.doodle] || fetch('doodles/' + c.doodle).then(function (r) { return r.text(); }))
      .then(function (txt) {
        if (current !== c) return; // the user moved on meanwhile
        fig.innerHTML = txt; // local, trusted files from doodles/
        var svg = fig.querySelector('svg');
        svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Drawing: ' + c.term);
      });
  }
  function close() {
    var dlg = $('#card'); if (dlg.open) dlg.close();
    current = null; document.title = 'Conceptos';
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }
  function go(id) { if (location.hash === '#c/' + id) open(id); else location.hash = 'c/' + id; }
  function route() {
    var m = location.hash.match(/^#c\/(.+)$/);
    if (m && byId[decodeURIComponent(m[1])]) open(decodeURIComponent(m[1]));
    else if ($('#card').open) close();
  }
  function random() {
    var pool = order.filter(function (id) { return !current || id !== current.id; });
    go(pool[Math.floor(Math.random() * pool.length)]);
  }
  function step(d) {
    var i = order.indexOf(current.id);
    go(order[(i + d + order.length) % order.length]);
  }

  // ---------- concept of the day ----------
  // Deterministic: the same concept for everyone on a given day, cycling through all of them.
  function today() {
    var day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
    var c = byId[order[day % order.length]];
    $('#today-term').textContent = c.term;
    $('#today-short').textContent = c.short;
    $('#today-link').href = '#c/' + c.id;
    $('#today').hidden = false;
  }

  // ---------- forms ----------
  function setupForms() {
    var sel = $('#p-cat');
    data.categories.forEach(function (c) { var o = el('option', null, c.name); o.value = c.id; sel.append(o); });
    var o = el('option', null, 'Other / not sure'); o.value = ''; sel.append(o);

    $('#daily-form').onsubmit = function (e) {
      e.preventDefault();
      toast('Thanks! This doesn\'t work yet: you\'ll be able to sign up soon.');
    };

    $('#propose-form').onsubmit = function (e) {
      e.preventDefault();
      var f = e.target, term = f.term.value.trim();
      if (!term) { toast('Please write at least the concept.', true); f.term.focus(); return; }
      var btn = f.querySelector('button'); btn.disabled = true;
      fetch(API + '/propose', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term: term, definition: f.definition.value.trim(), category: f.category.value, name: f.name.value.trim(), website: f.website.value })
      }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        f.reset(); toast('Got it! We\'ll review it before publishing.');
      }).catch(function () {
        toast('Couldn\'t send it right now. Please try again later.', true);
      }).then(function () { btn.disabled = false; });
    };
  }

  function chips() {
    var box = $('#chips');
    [{ id: 'all', name: 'All' }].concat(data.categories).forEach(function (c) {
      var b = el('button', 'chip press', c.name); b.type = 'button';
      b.setAttribute('aria-pressed', c.id === activeCat);
      b.onclick = function () {
        activeCat = c.id;
        box.querySelectorAll('.chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
        render();
      };
      box.append(b);
    });
  }

  // ---------- theme credit (only with ?theme=, to compare palettes side by side) ----------
  function themeBar() {
    var t = document.documentElement.dataset.theme; if (!t) return;
    var cs = getComputedStyle(document.documentElement), bar = el('div', 'themebar'), sws = el('span', 'sws');
    (cs.getPropertyValue('--swatches') || '').trim().split(/\s+/).filter(Boolean).forEach(function (v) {
      var i = el('i'); i.style.background = v; i.title = v; sws.append(i);
    });
    bar.append(el('span', null, '[theme: ' + (cs.getPropertyValue('--theme-name').trim().replace(/^"|"$/g, '') || t) + ']'), sws);
    document.querySelector('footer').append(bar);
  }

  // ---------- boot ----------
  fetch('concepts.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (d) {
    data = d;
    d.categories.forEach(function (c) { cats[c.id] = c; });
    d.concepts.forEach(function (c) { byId[c.id] = c; });
    // Stable order: by category as listed, then alphabetically. Used by prev/next and the daily pick.
    order = d.categories.flatMap(function (cat) {
      return d.concepts.filter(function (c) { return c.category === cat.id; })
        .sort(function (a, b) { return a.term.localeCompare(b.term, 'en'); })
        .map(function (c) { return c.id; });
    });
    $('#eyebrow').textContent = '[glossary] · [' + order.length + ' concepts] · [' + d.categories.length + ' categories]';
    chips(); setupForms(); today(); render(); route(); themeBar();

    $('#q').addEventListener('input', render);
    document.querySelectorAll('[data-random]').forEach(function (b) { b.onclick = random; });
    $('#c-close').onclick = close;
    $('#c-prev').onclick = function () { step(-1); };
    $('#c-next').onclick = function () { step(1); };
    $('#card').addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    $('#card').addEventListener('click', function (e) { // click on the backdrop, outside the card
      var r = this.getBoundingClientRect();
      if (e.target === this && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) close();
    });
    $('#c-copy').onclick = function () {
      navigator.clipboard.writeText(current.ask).then(function () { $('#c-copy').textContent = 'Copied!'; });
    };
    window.addEventListener('hashchange', route);
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA' && !$('#card').open) {
        e.preventDefault(); $('#q').focus();
      }
    });
  }).catch(function () {
    $('#list').textContent = 'Could not load the concepts. If you opened the file directly, start the server: node conceptos/server.mjs';
  });
})();
