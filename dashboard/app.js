// free signals: https://194-242-56-10.sslip.io/m/gh
// Launchlight dashboard. Reads window.RADAR (data.js, written beside this
// page by main.ts from the same board board.json carries) and renders the
// ranked board, its filters, and one detail view per protocol with the
// model's arithmetic and the protocol's farm plan. No network, no fetch:
// every byte it shows arrived in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var BANDS = [
    { id: 'all', label: 'Any TVL', test: function () { return true; } },
    { id: 'b1', label: 'TVL $1B+', test: function (r) { return r.tvl_usd >= 1e9; } },
    { id: 'b2', label: 'TVL $250M-$1B', test: function (r) { return r.tvl_usd >= 2.5e8 && r.tvl_usd < 1e9; } },
    { id: 'b3', label: 'TVL $50M-$250M', test: function (r) { return r.tvl_usd >= 5e7 && r.tvl_usd < 2.5e8; } },
    { id: 'b4', label: 'TVL $10M-$50M', test: function (r) { return r.tvl_usd >= 1e7 && r.tvl_usd < 5e7; } },
    { id: 'b5', label: 'TVL under $10M', test: function (r) { return r.tvl_usd < 1e7; } }
  ];

  var state = { q: '', cat: 'all', chain: 'all', band: 'all', watch: false, sort: 'implied', dir: -1, slug: null };

  // ---- hash state: a filter or a protocol can be linked, and the page
  // applies it on load (#cat=Lending, #slug=morpho, #watch=1, #band=b3).
  function readHash() {
    var h = window.location.hash.replace(/^#/, '');
    if (!h) return;
    h.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      var k = decodeURIComponent(kv[0] || '');
      var v = decodeURIComponent(kv[1] || '');
      if (k === 'cat') state.cat = v;
      else if (k === 'chain') state.chain = v;
      else if (k === 'band') state.band = v;
      else if (k === 'q') state.q = v;
      else if (k === 'watch') state.watch = v === '1';
      else if (k === 'slug') state.slug = v;
      else if (k === 'sort') state.sort = v;
    });
  }
  function writeHash() {
    var parts = [];
    if (state.cat !== 'all') parts.push('cat=' + encodeURIComponent(state.cat));
    if (state.chain !== 'all') parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.band !== 'all') parts.push('band=' + encodeURIComponent(state.band));
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.watch) parts.push('watch=1');
    if (state.slug) parts.push('slug=' + encodeURIComponent(state.slug));
    var h = parts.join('&');
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', h ? '#' + h : window.location.pathname + window.location.search);
  }

  // ---- formatting ----
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtFull(n) {
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtYears(row) {
    if (row.age_days === null || row.age_days === undefined) return 'unknown';
    var y = row.age_days / 365.25;
    return (y >= 1 ? y.toFixed(1) + 'y' : Math.max(1, Math.round(row.age_days)) + 'd');
  }
  function fmtMult(n) { return 'x' + Number(n).toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0'); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  // ---- filtering and sorting ----
  function bandOf(id) {
    for (var i = 0; i < BANDS.length; i++) if (BANDS[i].id === id) return BANDS[i];
    return BANDS[0];
  }
  function visible() {
    var q = state.q.trim().toLowerCase();
    var band = bandOf(state.band);
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.cat !== 'all' && (r.category || 'Uncategorised') !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (!band.test(r)) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  var SORTS = {
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; },
    change: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
    years: function (r) { return r.age_days === null ? -1 : r.age_days; },
    implied: function (r) { return r.implied_value_usd; }
  };
  function sorted(rows) {
    var key = SORTS[state.sort] || SORTS.implied;
    var dir = state.dir;
    return rows.slice().sort(function (a, b) {
      var x = key(a), y = key(b);
      if (x < y) return -dir;
      if (x > y) return dir;
      return a.rank - b.rank;
    });
  }

  // ---- skeleton ----
  var tableBody, detailBox, countLine, searchInput, catSelect, chainSelect, bandSelect, watchToggle;

  function stat(label, value) {
    var s = el('div', 'stat');
    s.appendChild(el('b', null, value));
    s.appendChild(el('span', null, label));
    return s;
  }

  function buildSkeleton() {
    var mast = el('header', 'masthead');
    var brand = el('div', 'brand');
    brand.appendChild(el('div', 'mark'));
    var titles = el('div');
    var h1 = el('h1');
    h1.appendChild(document.createTextNode('LAUNCH'));
    var light = el('span', 'light', 'LIGHT');
    h1.appendChild(light);
    titles.appendChild(h1);
    titles.appendChild(el('p', 'tagline', 'A radar for token launches that have not happened yet: every protocol in the snapshot that records no token, ranked by what its launch would be worth, with a plan to farm each one.'));
    brand.appendChild(titles);
    mast.appendChild(brand);
    var stats = el('div', 'stats');
    stats.appendChild(stat('Protocols scanned', String(DATA.scanned)));
    stats.appendChild(stat('Pre-token rows ranked', String(DATA.board_size)));
    stats.appendChild(stat('Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size));
    stats.appendChild(stat('Snapshot as of', DATA.as_of));
    mast.appendChild(stats);
    app.appendChild(mast);

    var model = el('section', 'model');
    model.appendChild(el('h2', null, 'How the value is derived — model ' + DATA.model_version));
    var f = el('p', 'formula');
    f.appendChild(document.createTextNode('implied value  =  TVL  x  '));
    f.appendChild(el('em', null, 'category multiple'));
    f.appendChild(document.createTextNode('  x  momentum  x  maturity  x  breadth'));
    model.appendChild(f);
    model.appendChild(el('p', null, 'The category multiple is the median market-cap / TVL ratio of the protocols in that category that already trade a token, shrunk toward the snapshot-wide median (' + fmtMult(DATA.global_multiple) + ') so thin categories cannot dominate: the shrink weight is 4 for a category with five or more tokenised peers and grows to 8 when only one peer prices the category, so a single peer\'s ratio can never anchor the top of the board. Each peer\'s ratio is winsorised to [x0.01, x5] first, so one micro-cap token cannot price a whole category, and a category with no tokenised peer uses the snapshot median. Momentum scales the result by the protocol\'s seven-day TVL change, clamped between -30% and +50%. Maturity adds 8% for each year the protocol has run with no token recorded, up to five years. Breadth adds 3% for each chain beyond the first, up to six. Protocols whose token already trades are never ranked here: they serve only as the pricing peers above.'));
    model.appendChild(el('p', null, 'The board holds every protocol on the snapshot\'s watchlist (marked WL) and every other protocol that records no token and is not a wrapped, staked or bridged product of one that trades: bridge, liquid staking and restaking categories, versioned names and exchange-led names are set aside. "Records no token" is DefiLlama\'s record, not a promise: a protocol may carry a token its record does not.'));
    app.appendChild(model);

    var controls = el('section', 'controls');
    var lq = el('label', null, 'Search');
    searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.placeholder = 'Name or slug';
    searchInput.value = state.q;
    searchInput.addEventListener('input', function () { state.q = searchInput.value; writeHash(); renderTable(); });
    lq.appendChild(searchInput);
    controls.appendChild(lq);

    catSelect = buildSelect('Category', ['all'].concat(DATA.categories), 'All categories');
    chainSelect = buildSelect('Chain', ['all'].concat(DATA.chains), 'All chains');
    bandSelect = buildSelect('TVL band', BANDS.map(function (b) { return b.id; }), null, BANDS.map(function (b) { return b.label; }));
    catSelect.value = state.cat;
    chainSelect.value = state.chain;
    bandSelect.value = state.band;
    catSelect.addEventListener('change', function () { state.cat = catSelect.value; writeHash(); renderTable(); });
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); renderTable(); });
    bandSelect.addEventListener('change', function () { state.band = bandSelect.value; writeHash(); renderTable(); });
    controls.appendChild(wrapLabel('Category', catSelect));
    controls.appendChild(wrapLabel('Chain', chainSelect));
    controls.appendChild(wrapLabel('TVL band', bandSelect));

    var toggle = el('label', 'toggle');
    watchToggle = document.createElement('input');
    watchToggle.type = 'checkbox';
    watchToggle.checked = state.watch;
    watchToggle.addEventListener('change', function () { state.watch = watchToggle.checked; writeHash(); renderTable(); });
    toggle.appendChild(watchToggle);
    toggle.appendChild(document.createTextNode('Watchlist only'));
    controls.appendChild(toggle);

    countLine = el('span', 'count');
    controls.appendChild(countLine);
    app.appendChild(controls);

    var wrap = el('div', 'boardwrap');
    var table = el('table');
    var thead = el('thead');
    var trh = document.createElement('tr');
    var cols = [
      ['rank', '#', false], ['name', 'Protocol', false], ['cat', 'Category', false],
      ['chains', 'Chains', false], ['tvl', 'TVL', true], ['change', '7d', true],
      ['years', 'Live', true], ['implied', 'Implied value', true]
    ];
    cols.forEach(function (c) {
      var th = el('th', c[2] ? 'num' : null, c[1]);
      th.setAttribute('data-sort', c[0]);
      th.addEventListener('click', function () {
        var k = c[0];
        if (k === 'cat' || k === 'chains') return;
        if (state.sort === k) state.dir = -state.dir;
        else { state.sort = k; state.dir = (k === 'name' || k === 'rank') ? 1 : -1; }
        renderTable();
      });
      trh.appendChild(th);
    });
    thead.appendChild(trh);
    table.appendChild(thead);
    tableBody = document.createElement('tbody');
    table.appendChild(tableBody);
    wrap.appendChild(table);
    app.appendChild(wrap);

    detailBox = el('section', 'detail');
    detailBox.id = 'detail';
    app.appendChild(detailBox);

    var foot = el('p', 'foot');
    var b = el('b', null, 'Reading the board. ');
    foot.appendChild(b);
    foot.appendChild(document.createTextNode('An implied value is this entry\'s own claim about what a launch would be worth if the protocol\'s record stayed as it is; it is not a prediction that a token will be issued, or when. Farm plans carry their own costs and risks: positions can lose value, points programmes can change or never pay out, and a fresh wallet per protocol is basic hygiene, not a guarantee. Data: ' + DATA.source + '.'));
    app.appendChild(foot);
  }

  function wrapLabel(text, control) {
    var l = el('label', null, text);
    l.appendChild(control);
    return l;
  }
  function buildSelect(label, values, allLabel, labels) {
    var s = document.createElement('select');
    values.forEach(function (v, i) {
      var o = document.createElement('option');
      o.value = v;
      o.textContent = labels ? labels[i] : (v === 'all' ? allLabel : v);
      s.appendChild(o);
    });
    return s;
  }

  // ---- board rendering ----
  function renderTable() {
    var rows = sorted(visible());
    countLine.textContent = rows.length + ' of ' + DATA.board_size + ' protocols';
    tableBody.textContent = '';
    if (rows.length === 0) {
      var tr = document.createElement('tr');
      var td = el('td', 'empty', 'No protocol matches these filters. Loosen one and the board fills again.');
      td.colSpan = 8;
      tr.appendChild(td);
      tableBody.appendChild(tr);
      return;
    }
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      if (state.slug === r.slug) tr.className = 'selected';
      tr.addEventListener('click', function () { select(r.slug, true); });
      tr.appendChild(el('td', 'rank', String(r.rank)));
      var name = el('td', 'name');
      var bold = el('b', null, r.name);
      name.appendChild(bold);
      if (r.watchlist) name.appendChild(el('span', 'wl', 'WL'));
      name.appendChild(el('span', 'slug', r.slug));
      tr.appendChild(name);
      tr.appendChild(el('td', 'cat', r.category || 'Uncategorised'));
      tr.appendChild(el('td', 'chains', r.chains.length ? r.chains[0] + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') : '—'));
      tr.appendChild(el('td', 'num', fmtUsd(r.tvl_usd)));
      var ch = el('td', 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), fmtPct(r.change_7d));
      tr.appendChild(ch);
      tr.appendChild(el('td', 'num', fmtYears(r)));
      tr.appendChild(el('td', 'num implied', fmtUsd(r.implied_value_usd)));
      tableBody.appendChild(tr);
    });
    var ths = app.querySelectorAll('thead th');
    ths.forEach(function (th) {
      var k = th.getAttribute('data-sort');
      th.classList.toggle('sorted', k === state.sort);
    });
  }

  // ---- detail rendering ----
  function findRow(slug) {
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) return DATA.rows[i];
    return null;
  }
  function fact(label, value, wide) {
    var f = el('div', wide ? 'fact wide' : 'fact');
    f.appendChild(el('b', null, value));
    f.appendChild(el('span', null, label));
    return f;
  }
  function select(slug, scroll) {
    state.slug = slug;
    writeHash();
    renderTable();
    renderDetail();
    if (scroll && detailBox) detailBox.scrollIntoView({ block: 'nearest' });
  }
  function renderDetail() {
    detailBox.textContent = '';
    var r = state.slug ? findRow(state.slug) : null;
    if (!r) return;
    var head = el('div', 'head');
    head.appendChild(el('h2', null, r.name));
    head.appendChild(el('span', 'sub', '#' + r.rank + ' of ' + DATA.board_size + ' · ' + (r.category || 'Uncategorised') + ' · records no token' + (r.watchlist ? ' · on the snapshot watchlist' : '')));
    var close = el('button', 'close', 'Close');
    close.addEventListener('click', function () { state.slug = null; writeHash(); renderTable(); renderDetail(); });
    head.appendChild(close);
    detailBox.appendChild(head);

    var facts = el('div', 'facts');
    facts.appendChild(fact('TVL', fmtUsd(r.tvl_usd)));
    facts.appendChild(fact('7d TVL change', fmtPct(r.change_7d)));
    facts.appendChild(fact('Live', fmtYears(r) + (r.listed_at ? ' (since ' + r.listed_at + ')' : '')));
    facts.appendChild(fact('Chains', r.chains.length ? r.chains.join(', ') : 'not named', true));
    facts.appendChild(fact('Implied value', fmtFull(r.implied_value_usd)));
    detailBox.appendChild(facts);

    detailBox.appendChild(el('h3', null, 'How this value is derived'));
    var m = r.model;
    var base = r.tvl_usd * m.category_multiple;
    var math = el('table', 'math');
    var lines = [
      ['TVL (snapshot)', fmtFull(r.tvl_usd)],
      ['x category multiple — median of ' + (m.category_peers > 0 ? m.category_peers + ' tokenised ' + (r.category || '') + ' peers' : 'no tokenised peers; snapshot median used'), fmtMult(m.category_multiple)],
      ['= base value', fmtFull(base)],
      ['x momentum (7d TVL change ' + fmtPct(r.change_7d) + ', clamped)', fmtMult(m.momentum_multiplier)],
      ['x maturity (' + m.years_live + ' years live, no token recorded)', fmtMult(m.maturity_multiplier)],
      ['x breadth (' + r.chains.length + (r.chains.length === 1 ? ' chain' : ' chains') + ')', fmtMult(m.breadth_multiplier)]
    ];
    lines.forEach(function (ln) {
      var tr = document.createElement('tr');
      tr.appendChild(el('td', null, ln[0]));
      tr.appendChild(el('td', 'num', ln[1]));
      math.appendChild(tr);
    });
    var total = document.createElement('tr');
    total.className = 'total';
    total.appendChild(el('td', null, '= implied value at launch'));
    total.appendChild(el('td', 'num', fmtFull(r.implied_value_usd)));
    math.appendChild(total);
    detailBox.appendChild(math);

    detailBox.appendChild(el('h3', null, 'The farm plan'));
    var plan = el('ol', 'plan');
    r.farm_steps.forEach(function (s) { plan.appendChild(el('li', null, s)); });
    detailBox.appendChild(plan);
  }

  readHash();
  buildSkeleton();
  renderTable();
  if (state.slug && findRow(state.slug)) {
    renderDetail();
    // A linked protocol opens at its detail view: bring it to the top of
    // the page so the link lands on the protocol, not on the board's head.
    detailBox.scrollIntoView({ block: 'start' });
  }
})();
