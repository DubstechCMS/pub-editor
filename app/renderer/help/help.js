// Publitor help page: table of contents, chapter navigation (#chapter-id),
// full-text search with highlighting, and the shortcut table, which the
// editor sends with postMessage ({ type: 'publitor-help-init', shortcuts }).
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const sections = $$('#content > section');
  const toc = $('#toc'), results = $('#results'), q = $('#q');
  const inApp = window.parent && window.parent !== window;
  let current = null;
  let index = [];

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const titleOf = (sec) => $('h1', sec).textContent;
  // "Größe", "grösse" and "groesse" find each other
  const fold = (s) => s.toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u')
    .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u');

  // ---- table of contents and chapters ----

  function buildToc() {
    let group = null, html = '';
    for (const sec of sections) {
      const g = sec.dataset.group || '';
      if (g !== group) { html += `<h3>${esc(g)}</h3>`; group = g; }
      html += `<a href="#${sec.id}" data-id="${sec.id}">${esc(titleOf(sec))}</a>`;
    }
    toc.innerHTML = html;
  }

  function addPager(sec) {
    if ($('.pager', sec)) return;
    const i = sections.indexOf(sec);
    const prev = sections[i - 1], next = sections[i + 1];
    const p = document.createElement('div');
    p.className = 'pager';
    p.innerHTML = (prev ? `<a href="#${prev.id}">← ${esc(titleOf(prev))}</a>` : '<span></span>') +
      (next ? `<a href="#${next.id}">${esc(titleOf(next))} →</a>` : '<span></span>');
    sec.appendChild(p);
  }

  function show(id) {
    const sec = sections.find((s) => s.id === id) || sections[0];
    if (current !== sec) {
      sections.forEach((s) => s.classList.toggle('on', s === sec));
      $$('a', toc).forEach((a) => a.classList.toggle('on', a.dataset.id === sec.id));
      const on = $('a.on', toc);
      if (on && !toc.hidden) on.scrollIntoView({ block: 'nearest' });
      addPager(sec);
      current = sec;
      $('#content').scrollTop = 0;
      document.title = titleOf(sec) + ' – Publitor-Hilfe';
    }
    highlight(sec, terms());
    const first = $('mark', sec);
    if (first) first.scrollIntoView({ block: 'center' });
  }

  function route() { show(decodeURIComponent(location.hash.slice(1)) || 'start'); }

  // ---- search ----

  function buildIndex() {
    index = sections.map((sec) => {
      const pager = $('.pager', sec);
      const text = sec.textContent.replace(pager ? pager.textContent : '\u0000', '').replace(/\s+/g, ' ').trim();
      return { sec, title: titleOf(sec), text, ft: fold(text), fh: fold($$('h1, h2', sec).map((h) => h.textContent).join(' ')) };
    });
  }

  function terms() {
    return q.value.trim().split(/\s+/).filter((t) => t.length > 1);
  }

  // A regular expression that finds the term also with umlauts written out or not.
  function termRe(t) {
    const src = Array.from(t.toLowerCase()).map((c) => ({
      a: '(?:a|ä|ae)', o: '(?:o|ö|oe)', u: '(?:u|ü|ue)', ä: '(?:ä|ae|a)', ö: '(?:ö|oe|o)', ü: '(?:ü|ue|u)', ß: '(?:ß|ss)',
    }[c] || c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
    return src;
  }

  function count(hay, needle) {
    let n = 0, i = hay.indexOf(needle);
    while (i >= 0) { n++; i = hay.indexOf(needle, i + needle.length); }
    return n;
  }

  function search() {
    const ts = terms();
    if (!ts.length) { results.hidden = true; toc.hidden = false; if (current) highlight(current, []); return; }
    const fts = ts.map(fold);
    const hits = [];
    for (const it of index) {
      if (!fts.every((t) => it.ft.includes(t))) continue;
      const ftitle = fold(it.title);
      const score = fts.reduce((s, t) => s + (ftitle.includes(t) ? 20 : 0) + count(it.fh, t) * 4 + count(it.ft, t), 0);
      hits.push({ it, score });
    }
    hits.sort((a, b) => b.score - a.score);
    const re = new RegExp(termRe(ts[0]), 'i');
    const list = hits.map(({ it }, i) => {
      const m = re.exec(it.text);
      const at = m ? m.index : 0;
      const from = Math.max(0, at - 50);
      let snip = (from ? '… ' : '') + it.text.slice(from, at + 110) + ' …';
      snip = esc(snip).replace(new RegExp(ts.map(termRe).join('|'), 'gi'), (x) => `<mark>${x}</mark>`);
      return `<a href="#${it.sec.id}" class="${i === 0 ? 'first' : ''}"><b>${esc(it.title)}</b><small>${snip}</small></a>`;
    }).join('');
    results.innerHTML = `<div class="count">${hits.length ? hits.length + ' Kapitel gefunden' : ''}</div>` +
      (list || '<div class="none">Nichts gefunden. Versuchen Sie ein anderes Wort.</div>');
    results.hidden = false;
    toc.hidden = true;
    if (current) highlight(current, ts);
  }

  function highlight(sec, ts) {
    for (const m of $$('mark', sec)) m.replaceWith(document.createTextNode(m.textContent));
    sec.normalize();
    if (!ts.length) return;
    const re = new RegExp(ts.map(termRe).join('|'), 'gi');
    const walker = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('.pager')) nodes.push(walker.currentNode);
    for (const n of nodes) {
      const s = n.nodeValue;
      re.lastIndex = 0;
      if (!re.test(s)) continue;
      re.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0, m;
      while ((m = re.exec(s))) {
        if (!m[0]) { re.lastIndex++; continue; }
        frag.appendChild(document.createTextNode(s.slice(last, m.index)));
        const mk = document.createElement('mark');
        mk.textContent = m[0];
        frag.appendChild(mk);
        last = m.index + m[0].length;
      }
      frag.appendChild(document.createTextNode(s.slice(last)));
      n.replaceWith(frag);
    }
  }

  // ---- shortcuts from the editor ----

  function renderShortcuts(list) {
    if (!Array.isArray(list) || !list.length) return;
    const rows = list.map(([k, v]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(v)}</td></tr>`).join('');
    $('#shortcut-table').innerHTML = `<table class="keys">${rows}</table>`;
    buildIndex();
    if (terms().length) search();
  }

  const close = () => { if (inApp) window.parent.postMessage({ type: 'publitor-help-close' }, '*'); };

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.type === 'publitor-help-init') renderShortcuts(e.data.shortcuts);
    if (e.data.type === 'publitor-help-show' && e.data.topic) {
      if (location.hash.slice(1) === e.data.topic) route(); else location.hash = e.data.topic;
    }
  });

  q.addEventListener('input', search);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const a = $('#results a'); if (a) { e.preventDefault(); location.hash = a.getAttribute('href').slice(1); route(); } }
    if (e.key === 'Escape' && q.value) { e.preventDefault(); e.stopPropagation(); q.value = ''; search(); }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F1') e.preventDefault();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); q.focus(); q.select(); }
  });
  window.addEventListener('hashchange', route);

  buildToc();
  buildIndex();
  route();
  if (inApp) window.parent.postMessage({ type: 'publitor-help-ready' }, '*');
}());
