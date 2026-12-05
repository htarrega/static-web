/* Conceptos: a small hash router. Pages are <template>s in index.html (static
   copy) filled with data from concepts.json (lists). To add or change a
   concept, edit concepts.json (or use `node concepts.mjs add`), never this file.

   Routes:
     #/                  home
     #/categories        every category with its concepts
     #/category/<id>     one category
     #/c/<id>            one concept
     #/az?q=…&cat=…      alphabetical index with search and filter
     #/suggest?term=…    suggestion form
*/
(function () {
  'use strict';
  var API = window.CONCEPTOS_API || './api'; // POST {API}/propose, handled by server.mjs locally
  // Cloudflare Web Analytics: paste the site token here when the site is published
  // (README "Analytics"). Empty = off. It never loads on localhost.
  var CF_BEACON_TOKEN = '';
  var view = document.getElementById('view');
  var data, byId = {}, cats = {}, order = [];

  // ---------- helpers ----------
  function $(s, root) { return (root || document).querySelector(s); }
  function slot(root, name) { return root.querySelector('[data-slot="' + name + '"]'); }
  function tpl(id) { return document.getElementById('t-' + id).content.cloneNode(true); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function link(href, cls, text) { var a = el('a', cls, text); a.href = href; return a; }
  function norm(s) { return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(); }
  function toast(msg, err) {
    var t = $('#toast'); t.textContent = msg; t.className = 'toast on' + (err ? ' err' : '');
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.className = 'toast'; }, 3200);
  }
  function highlight(node, text, q) { // wrap the accent-insensitive match in <mark>
    var i = q ? norm(text).indexOf(q) : -1;
    if (i < 0) { node.textContent = text; return node; }
    node.append(text.slice(0, i), el('mark', null, text.slice(i, i + q.length)), text.slice(i + q.length));
    return node;
  }
  function inCat(id) { return order.filter(function (x) { return byId[x].category === id; }); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }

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
  function search(q) {
    q = norm(q);
    return data.concepts.map(function (c) { return { c: c, s: score(c, q) }; })
      .filter(function (x) { return x.s > 0; })
      .sort(function (a, b) { return b.s - a.s || a.c.term.localeCompare(b.c.term, 'en'); })
      .map(function (x) { return x.c; });
  }

  function tile(c, q) {
    var cat = cats[c.category], a = link('#/c/' + c.id, 'tile press');
    a.append(highlight(el('span', 'k c-' + cat.slot), c.term, q), el('span', 's', c.short));
    return a;
  }

  var HOME_CATS = 8; // how many category pills the home page shows before "All N categories"
  function pill(cat, href) {
    var a = href ? link(href, 'pill press') : el('button', 'pill press');
    if (!href) a.type = 'button';
    a.append(el('span', 'dot c-' + cat.slot), el('b', null, cat.name), el('small', null, String(inCat(cat.id).length)));
    return a;
  }

  function mount(frag, title, nav) {
    view.replaceChildren(frag);
    document.title = title ? title + ' · Conceptos' : 'Conceptos';
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
    if (mount.done) view.focus({ preventScroll: true }); // move focus on navigation, not on first load
    mount.done = true;
  }

  // ---------- pages ----------
  function home() {
    var f = tpl('home');
    slot(f, 'count').textContent = '[glossary] · [' + plural(order.length, 'concept') + '] · [' + plural(data.categories.length, 'category', 'categories') + ']';

    // search with live matches; Enter goes to the A–Z page
    var form = slot(f, 'search'), input = form.q, list = slot(f, 'matches');
    input.addEventListener('input', function () {
      var q = input.value.trim(); list.textContent = '';
      var hits = q ? search(q).slice(0, 6) : [];
      list.hidden = !q;
      hits.forEach(function (c) {
        var li = el('li'), a = link('#/c/' + c.id);
        a.append(highlight(el('b'), c.term, norm(q)), el('span', 'badge c-' + cats[c.category].slot, cats[c.category].name));
        li.append(a); list.append(li);
      });
      if (q && !hits.length) {
        var li = el('li', 'none'); li.append('Nothing yet. ', link('#/suggest?term=' + encodeURIComponent(q), null, 'Suggest “' + q + '”'));
        list.append(li);
      }
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = input.value.trim();
      location.hash = '/az' + (q ? '?q=' + encodeURIComponent(q) : '');
    });

    // concept of the day: same for everyone on a given day, cycling through all of them
    var day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
    var c = byId[order[day % order.length]], t = slot(f, 'today');
    if (c) {
      $('.today-in', t).href = '#/c/' + c.id;
      $('.today-term', t).textContent = c.term;
      $('.today-short', t).textContent = c.short;
    } else t.remove(); // no concepts yet

    // Categories as compact pills, biggest first. Past HOME_CATS, a last pill links to the full list.
    var box = slot(f, 'cats');
    var sorted = data.categories.slice().sort(function (a, b) { return inCat(b.id).length - inCat(a.id).length; });
    sorted.slice(0, HOME_CATS).forEach(function (cat) { box.append(pill(cat, '#/category/' + cat.id)); });
    if (sorted.length > HOME_CATS) {
      var all = link('#/categories', 'pill press all');
      all.append(el('b', null, 'All ' + sorted.length + ' categories →'));
      box.append(all);
    }
    mount(f, '', 'home');
  }

  function categories() {
    var f = tpl('categories'), box = slot(f, 'sections'), index = slot(f, 'index');
    data.categories.forEach(function (cat) {
      var sec = el('section', 'cat'), head = el('div', 'cat-head'), grid = el('div', 'grid');
      // index pill: a button, not href="#…", so it doesn't fight the router
      var p = pill(cat); p.onclick = function () { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      index.append(p);
      var h = el('h2'); h.append(link('#/category/' + cat.id, null, cat.name));
      head.append(el('span', 'sw c-' + cat.slot), h, el('small', null, cat.blurb));
      inCat(cat.id).forEach(function (id) { grid.append(tile(byId[id])); });
      sec.append(head, grid); box.append(sec);
    });
    mount(f, 'Categories', 'categories');
  }

  function category(id) {
    var cat = cats[id]; if (!cat) return notFound();
    var f = tpl('category');
    slot(f, 'name').textContent = cat.name;
    slot(f, 'title').textContent = cat.name;
    slot(f, 'blurb').textContent = cat.blurb + ' · ' + plural(inCat(id).length, 'concept');
    $('.band', f).classList.add('c-' + cat.slot);
    var grid = slot(f, 'grid');
    inCat(id).forEach(function (cid) { grid.append(tile(byId[cid])); });
    mount(f, cat.name, 'categories');
  }

  function concept(id) {
    var c = byId[id]; if (!c) return notFound();
    var cat = cats[c.category], f = tpl('concept'), sib = inCat(cat.id), i = sib.indexOf(id);
    var catLink = slot(f, 'cat-link'); catLink.href = '#/category/' + cat.id; catLink.textContent = cat.name;
    slot(f, 'crumb').textContent = c.term;
    var badge = slot(f, 'badge'); badge.href = '#/category/' + cat.id; badge.textContent = cat.name; badge.classList.add('c-' + cat.slot);
    slot(f, 'term').textContent = c.term;
    slot(f, 'aka').textContent = (c.aliases || []).length ? 'Also: ' + c.aliases.join(' · ') : '';
    slot(f, 'def').textContent = c.definition;
    // prev/next stay inside the category, wrapping around
    [['prev', -1], ['next', 1]].forEach(function (p) {
      var other = byId[sib[(i + p[1] + sib.length) % sib.length]], a = slot(f, p[0]);
      a.href = '#/c/' + other.id; $('span', a).textContent = other.term;
    });
    if (c.doodle) showDoodle(slot(f, 'doodle'), c);
    mount(f, c.term, 'categories');
  }

  // Doodles are inlined (not <img>) so their strokes and fills follow the CSS variables.
  var svgCache = {};
  function showDoodle(fig, c) {
    (svgCache[c.doodle] = svgCache[c.doodle] || fetch('doodles/' + c.doodle).then(function (r) { return r.text(); }))
      .then(function (txt) {
        if (!fig.isConnected) return; // the user moved on meanwhile
        fig.innerHTML = txt; // local, trusted files from doodles/
        var svg = fig.querySelector('svg');
        svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Drawing: ' + c.term);
        fig.hidden = false;
      });
  }

  function az(params) {
    var f = tpl('az'), input = slot(f, 'q'), chips = slot(f, 'chips'), list = slot(f, 'list'), letters = slot(f, 'letters');
    var state = { q: params.get('q') || '', cat: cats[params.get('cat')] ? params.get('cat') : 'all' };
    input.value = state.q;

    [{ id: 'all', name: 'All' }].concat(data.categories).forEach(function (c) {
      var b = el('button', 'chip press', c.name); b.type = 'button'; b.dataset.cat = c.id;
      b.onclick = function () { state.cat = c.id; draw(); };
      chips.append(b);
    });

    function draw() {
      chips.querySelectorAll('.chip').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.cat === state.cat); });
      // keep the URL in step without adding history entries
      var qs = new URLSearchParams(); if (state.q) qs.set('q', state.q); if (state.cat !== 'all') qs.set('cat', state.cat);
      history.replaceState(null, '', '#/az' + (qs.toString() ? '?' + qs : ''));

      var q = norm(state.q);
      var items = data.concepts.filter(function (c) { return (state.cat === 'all' || c.category === state.cat) && score(c, q) > 0; })
        .sort(function (a, b) { return a.term.localeCompare(b.term, 'en'); });
      list.textContent = ''; letters.textContent = '';
      if (!items.length) {
        var p = el('p', 'empty');
        p.append('Nothing matches “' + state.q + '”. ', link('#/suggest?term=' + encodeURIComponent(state.q), null, 'Suggest it?'));
        list.append(p); return;
      }
      var groups = {};
      items.forEach(function (c) { var L = norm(c.term).charAt(0).toUpperCase(); (groups[L] = groups[L] || []).push(c); });
      Object.keys(groups).sort().forEach(function (L) {
        var sec = el('section', 'letter'), h = el('h2', 'L', L), ul = el('ul', 'rows');
        sec.id = 'letter-' + L;
        groups[L].forEach(function (c) {
          var cat = cats[c.category], li = el('li'), a = link('#/c/' + c.id, 'row');
          a.append(highlight(el('b'), c.term, q), el('span', 's', c.short), el('span', 'badge c-' + cat.slot, cat.name));
          li.append(a); ul.append(li);
        });
        sec.append(h, ul); list.append(sec);
        // letter jump: a button, not href="#…", so it doesn't fight the router
        var j = el('button', 'jump', L); j.type = 'button';
        j.onclick = function () { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
        letters.append(j);
      });
    }
    input.addEventListener('input', function () { state.q = input.value; draw(); });
    draw();
    mount(f, 'A–Z', 'az');
    if (state.q) input.focus();
  }

  function suggest(params) {
    var f = tpl('suggest'), form = $('#propose-form', f), sel = form.category;
    data.categories.forEach(function (c) { var o = el('option', null, c.name); o.value = c.id; sel.append(o); });
    var o = el('option', null, 'Other / not sure'); o.value = ''; sel.append(o);
    form.term.value = params.get('term') || '';
    form.onsubmit = function (e) {
      e.preventDefault();
      var term = form.term.value.trim();
      if (!term) { toast('Please write at least the concept.', true); form.term.focus(); return; }
      var btn = form.querySelector('button[type=submit]'); btn.disabled = true;
      fetch(API + '/propose', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term: term, definition: form.definition.value.trim(), category: form.category.value, name: form.name.value.trim(), website: form.website.value })
      }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        form.reset(); toast('Got it! I\'ll read it myself before anything goes up.');
      }).catch(function () {
        toast('Couldn\'t send it right now. Please try again later.', true);
      }).then(function () { btn.disabled = false; });
    };
    mount(f, 'Suggest a word', 'suggest');
    if (form.term.value) form.definition.focus();
  }

  function notFound() { mount(tpl('404'), 'Not found', ''); }

  // ---------- router ----------
  function route() {
    var h = location.hash.replace(/^#\/?/, ''), qi = h.indexOf('?');
    var path = (qi < 0 ? h : h.slice(0, qi)).split('/').map(decodeURIComponent);
    var params = new URLSearchParams(qi < 0 ? '' : h.slice(qi + 1));
    switch (path[0]) {
      case '': return home();
      case 'categories': return categories();
      case 'category': return category(path[1]);
      case 'c': return concept(path[1]);
      case 'az': return az(params);
      case 'suggest': return suggest(params);
      default: return notFound();
    }
  }
  function random() {
    var cur = (location.hash.match(/^#\/c\/(.+)$/) || [])[1];
    var pool = order.filter(function (id) { return id !== cur; });
    if (!pool.length) return;
    location.hash = '/c/' + pool[Math.floor(Math.random() * pool.length)];
  }

  // ---------- "human-curated" stamp ----------
  // Disruptive on purpose but temporary: shown once, then not again for CURATED_EVERY.
  // The footer link brings it back on demand.
  var CURATED_KEY = 'conceptos-curated-seen', CURATED_EVERY = 7 * 864e5, CURATED_LIFE = 9000;
  function curated(force) {
    var box = $('#curated'), last = 0;
    try { last = +localStorage.getItem(CURATED_KEY) || 0; } catch (e) {}
    if (!force && Date.now() - last < CURATED_EVERY) return;
    try { localStorage.setItem(CURATED_KEY, String(Date.now())); } catch (e) {}
    var timer;
    function hide() {
      clearTimeout(timer); box.classList.add('out');
      setTimeout(function () { box.hidden = true; box.classList.remove('out'); }, 350);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') hide(); }
    setTimeout(function () { // let the page land first, then slam
      box.style.setProperty('--life', CURATED_LIFE / 1000 + 's');
      box.hidden = false;
      document.body.classList.remove('thud'); void document.body.offsetWidth; document.body.classList.add('thud');
      box.onclick = hide; // click anywhere dismisses
      document.addEventListener('keydown', onKey);
      timer = setTimeout(hide, CURATED_LIFE + 800);
    }, force ? 0 : 900);
  }

  // ---------- analytics (Cloudflare Web Analytics, cookie-free) ----------
  function analytics() {
    if (!CF_BEACON_TOKEN || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
    var s = document.createElement('script');
    s.defer = true;
    s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.setAttribute('data-cf-beacon', JSON.stringify({ token: CF_BEACON_TOKEN, spa: true }));
    document.head.append(s);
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
    window.addEventListener('hashchange', route);
    route();
    curated(new URLSearchParams(location.search).has('stamp')); // ?stamp forces it (for previewing)
    analytics();

    // random buttons live both in the header and inside pages
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-random]')) random();
      if (e.target.closest('[data-curated]')) curated(true);
    });
    $('#daily-form').onsubmit = function (e) {
      e.preventDefault();
      toast('Thanks! This doesn\'t work yet: you\'ll be able to sign up soon.');
    };
    document.addEventListener('keydown', function (e) { // "/" jumps to the page's search box
      var tag = document.activeElement.tagName;
      var box = view.querySelector('input[type=search]');
      if (e.key === '/' && box && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); box.focus(); }
    });
  }).catch(function () {
    view.textContent = 'Could not load the concepts. If you opened the file directly, start the server: node conceptos/server.mjs';
  });
})();
