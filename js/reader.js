import * as S from './store.js';
import { open, esc, EDITABLE } from './formats.js';
import { openText, closeText, insertQuote } from './editor.js';
import { toast, askPass } from './ui.js';

const $ = id => document.getElementById(id);
const root = $('reader'), sc = $('scroller'), side = $('side'), notes = $('notes'), look = $('look'), wmenu = $('wmenu');
const cfg = { paper: 'auto', fs: 19, font: 'livre', w: 'moyen', lh: 1.65, foot: 'oui', ...S.pref.get('lecture', {}) };
let cur = null, saveT = 0, quiet = 0;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---- ouverture / fermeture ----
export async function openBook(id) {
  await closeBook();
  const me = cur = { id, ch: 0 };
  root.hidden = false;
  $('r-title').textContent = '';
  sc.innerHTML = '<p class="load">Ouverture…</p>';
  $('where').textContent = ''; $('seek').value = 0;
  const book = await S.get('books', id), f = book && await S.get('files', id);
  if (cur !== me) return;
  if (!f) { sc.innerHTML = '<p class="load">Ce document n’est pas sur cet appareil. Ajoutez-le de nouveau depuis la bibliothèque.</p>'; return; }
  me.book = book;
  $('r-title').textContent = book.title;
  try {
    const d = await open(book.kind, f.buf, askPass);
    if (cur !== me) { d.close?.(); d.pdf?.destroy(); return; }
    Object.assign(me, { d, pdf: d.pdf, toc: d.toc || [], marks: book.marks || [], zoom: book.zoom || 1 });
    book.opened = Date.now();
    apply();
    if (me.pdf) await startPdf(me); else await show(book.pos?.ch || 0, { at: book.pos });
    if (cur === me) { sc.focus({ preventScroll: true }); persist(); }
  } catch (e) {
    console.error(e);
    if (cur === me) { sc.innerHTML = '<p class="load"></p>'; sc.firstChild.textContent = /^[A-Z]/.test(e.message) && /réessayez/.test(e.message) ? e.message : `« ${book.title} » ${/^(est|n’est|ne) /.test(e.message) ? e.message : 'n’a pas pu être ouvert'}.`; }
  }
}
export async function closeBook() {
  if (!cur) return;
  const c = cur;
  if (saveT) persist();
  cur = null;
  c.io?.disconnect();
  c.pages?.forEach(p => p.task?.cancel());
  await closeText();
  c.d?.close?.(); c.pdf?.destroy();
  CSS.highlights?.delete('find');
  sc.replaceChildren(); side.hidden = notes.hidden = look.hidden = wmenu.hidden = $('quote').hidden = root.hidden = true;
}

// ---- position ----
function pos() {
  if (cur.pdf) {
    const y = sc.scrollTop + 1, p = cur.pages;
    let i = p.findIndex(x => x.el.offsetTop + x.el.offsetHeight > y);
    if (i < 0) i = p.length - 1;
    return { ch: i, frac: clamp((y - p[i].el.offsetTop) / p[i].el.offsetHeight, 0, 1) };
  }
  const y = sc.scrollTop + 1, s = cur.secs.find(s => s.el.offsetTop + s.el.offsetHeight > y) || cur.secs.at(-1);
  return { ch: s.ch, frac: clamp((y - 1 - s.el.offsetTop) / s.el.offsetHeight, 0, 1), v: 2 };
}
function percent(p) {
  if (cur.pdf) return sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4 ? 1 : cur.pages.length < 2 ? p.frac : p.ch / cur.pages.length;
  const s = cur.d.sizes, tot = s.reduce((a, b) => a + b, 0), end = cur.secs.at(-1).ch === s.length - 1 && sc.scrollHeight - sc.clientHeight - sc.scrollTop < 4;
  if (end) return 1;
  return (s.slice(0, p.ch).reduce((a, b) => a + b, 0) + s[p.ch] * p.frac) / tot;
}
function track() {
  if (!cur?.d || quiet || (!cur.pdf && !cur.secs)) return;
  const p = pos(), pc = percent(p);
  cur.pos = p; cur.pc = pc;
  if (!cur.pdf && cur.ch !== p.ch) { cur.ch = p.ch; markToc(); }
  if (document.activeElement !== $('seek') || !cur.seeking) $('seek').value = Math.round(pc * 1000);
  $('where').textContent = cur.pdf ? `${p.ch + 1} / ${cur.pages.length}` : `${Math.round(pc * 100)} %`;
  $('prev').disabled = p.ch === 0 && sc.scrollTop < 4;
  $('next').disabled = pc >= .9999;
  clearTimeout(saveT); saveT = setTimeout(persist, 500);
}
async function persist() {
  clearTimeout(saveT); saveT = 0;
  const c = cur;
  if (!c?.book || !c.pos) return;
  // L'état choisi à la main cède quand la lecture avance.
  const moved = Math.abs(c.pc - (c.book.progress || 0)) > .002;
  if ((c.book.status === 'lire' && moved) || (c.book.status === 'encours' && c.pc >= .995)) delete c.book.status;
  Object.assign(c.book, { pos: c.pos, progress: c.pc, marks: c.marks, zoom: c.zoom });
  await S.put('books', c.book).catch(() => {});
}
sc.addEventListener('scroll', () => { track(); if (!quiet) fill(cur); }, { passive: true });
addEventListener('pagehide', () => cur && persist());
document.addEventListener('visibilitychange', () => { if (document.hidden && cur) persist(); });

// ---- flux : les chapitres voisins sont chargés d'avance, on lit en défilant sans s'arrêter ----
async function build(c, ch) {
  const f = await c.d.chapter(ch), el = document.createElement('article');
  el.className = 'flow';
  for (const e of f.querySelectorAll('[id]')) { e.dataset.id = e.id; e.removeAttribute('id'); }
  for (const t of f.querySelectorAll('table')) { const w = document.createElement('div'); w.className = 'tab'; t.replaceWith(w); w.append(t); }
  for (const i of f.querySelectorAll('img')) { const s = i.getAttribute('src') || ''; if (!/^(blob:|data:image)/.test(s)) i.remove(); }
  el.append(f);
  // Images prêtes avant l'insertion : la page ne saute pas pendant la lecture.
  await Promise.race([Promise.all([...el.querySelectorAll('img')].map(i => i.decode?.().catch(() => {}))), new Promise(r => setTimeout(r, 1500))]);
  return { ch, el };
}
function place(p) { // position enregistrée ; sans « v », ancien calcul (un chapitre à la fois)
  const s = cur.secs.find(s => s.ch === p.ch), h = s.el.offsetHeight;
  sc.scrollTop = p.frac ? s.el.offsetTop + p.frac * (p.v ? h : Math.max(0, h - sc.clientHeight)) : s.el.offsetTop;
}
function keep(fn) { // modifie ce qui est au-dessus sans bouger le texte affiché
  const s = cur.secs.find(s => s.el.offsetTop + s.el.offsetHeight > sc.scrollTop) || cur.secs.at(-1), y = s.el.offsetTop;
  fn();
  const d = s.el.offsetTop - y;
  if (d) sc.scrollTop += d;
}
function append(c, s) { sc.lastElementChild.before(s.el); c.secs.push(s); if (c.q) light(s.el, -1); }
async function show(ch, { frac = 0, at = null, id = '', hit = -1 } = {}) {
  const me = cur, run = me.show = Math.random(), ok = () => cur === me && me.show === run;
  ch = clamp(ch, 0, me.d.n - 1);
  if (!me.secs?.some(s => s.ch === ch)) {
    const s = await build(me, ch);
    if (!ok()) return;
    const end = document.createElement('div');
    end.className = 'after';
    quiet++;
    me.secs = []; me.gen = (me.gen || 0) + 1;
    sc.replaceChildren(end);
    append(me, s);
    quiet--;
  }
  me.moved = true;
  // De quoi remplir l'écran sous la cible, même si elle est en fin de chapitre.
  while (me.secs.at(-1).ch < me.d.n - 1) {
    const t = me.secs.find(s => s.ch === ch).el;
    if (sc.scrollHeight - t.offsetTop - t.offsetHeight > sc.clientHeight * 1.5) break;
    const g = me.gen, s = await build(me, me.secs.at(-1).ch + 1);
    if (!ok()) return;
    if (g === me.gen && s.ch === me.secs.at(-1).ch + 1) append(me, s);
  }
  place(at ? { ...at, ch } : { ch, frac, v: 2 });
  const box = me.secs.find(s => s.ch === ch).el;
  if (id) [...box.querySelectorAll('[data-id]')].find(e => e.dataset.id === id)?.scrollIntoView();
  if (me.q) light(box, hit);
  track(); markToc(); persist();
  fill(me);
}
function fill(c) {
  if (!c?.secs?.length) return;
  return c.filling ??= (async () => {
    while (cur === c) {
      const H = sc.clientHeight, g = c.gen, last = c.secs.at(-1).ch, first = c.secs[0].ch;
      if (last < c.d.n - 1 && sc.scrollHeight - sc.scrollTop - H < H * 2) {
        const s = await build(c, last + 1);
        if (cur !== c) return;
        if (g !== c.gen || c.secs.at(-1).ch !== last) continue;
        append(c, s);
        while (c.secs.length > 3 && c.secs[1].el.offsetTop < sc.scrollTop - H * 5) keep(() => c.secs.shift().el.remove());
      } else if (first > 0 && sc.scrollTop < H * 2) {
        const s = await build(c, first - 1);
        if (cur !== c) return;
        if (g !== c.gen || c.secs[0].ch !== first) continue;
        keep(() => { sc.prepend(s.el); c.secs.unshift(s); });
        if (c.q) light(s.el, -1);
        while (c.secs.length > 3 && c.secs.at(-1).el.offsetTop > sc.scrollTop + H * 7) c.secs.pop().el.remove();
      } else return;
    }
  })().catch(e => console.warn(e)).finally(() => { c.filling = null; });
}
sc.addEventListener('click', e => {
  const a = e.target.closest?.('a');
  if (!a || !cur || cur.pdf) return;
  const h = a.getAttribute('href') || a.getAttribute('xlink:href') || '';
  if (a.dataset.go) { e.preventDefault(); let g; try { g = JSON.parse(a.dataset.go); } catch { return; } if (g[0] >= 0) show(g[0], { id: g[1] }); }
  else if (h[0] === '#') { e.preventDefault(); const id = decodeURIComponent(h.slice(1)), i = cur.d.find?.(id) ?? cur.secs.find(s => s.el.contains(a))?.ch ?? cur.ch; if (id && i >= 0) show(i, { id }); }
  else if (/^https?:/.test(h)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  else e.preventDefault();
});

// ---- PDF ----
const fit = c => (Math.min(sc.clientWidth - 32, 1000) / c.base.width) * c.zoom;
async function startPdf(c) {
  const p1 = await c.pdf.getPage(1);
  if (cur !== c) return;
  c.base = p1.getViewport({ scale: 1 });
  const wrap = document.createElement('div');
  wrap.className = 'pages';
  c.pages = Array.from({ length: c.pdf.numPages }, (_, i) => { const el = document.createElement('div'); el.className = 'page'; el.dataset.p = i; wrap.append(el); return { el, w: c.base.width, h: c.base.height }; });
  sc.replaceChildren(wrap);
  c.io = new IntersectionObserver(es => { for (const e of es) { const p = c.pages[e.target.dataset.p]; p.near = e.isIntersecting; p.near ? draw(c, +e.target.dataset.p) : wipe(p); } }, { root: sc, rootMargin: '80% 0px' });
  layout(c, c.book.pos);
  c.pages.forEach(p => c.io.observe(p.el));
  c.pdf.getOutline().then(o => {
    const walk = (l, d) => l?.forEach(x => { c.toc.push({ label: x.title, dest: x.dest, depth: d }); walk(x.items, d + 1); });
    walk(o, 0);
    if (cur === c && !side.hidden && c.panel === 'toc') panel('toc', true);
  }).catch(() => {});
}
function wipe(p) { p.task?.cancel(); p.task = null; p.done = p.ver = 0; p.el.replaceChildren(); }
function size(c, p) { p.el.style.width = Math.floor(p.w * c.scale) + 'px'; p.el.style.height = Math.floor(p.h * c.scale) + 'px'; }
function layout(c, at) {
  c.scale = fit(c); c.width = sc.clientWidth;
  c.pages.forEach(p => { wipe(p); size(c, p); });
  if (at) goPage(at.ch, at.frac);
  c.pages.forEach((p, i) => p.near && draw(c, i));
  track();
}
function goPage(i, frac = 0) { cur.moved = true; const p = cur.pages[clamp(i, 0, cur.pages.length - 1)]; sc.scrollTop = p.el.offsetTop - (frac ? 0 : 8) + frac * p.el.offsetHeight; }
async function draw(c, i) {
  const p = c.pages[i];
  if (p.done) return;
  p.done = 1;
  const ver = p.ver = Math.random(), live = () => cur === c && p.ver === ver;
  try {
    const pg = await c.pdf.getPage(i + 1);
    if (!live()) return;
    const v = pg.getViewport({ scale: c.scale });
    const nw = v.width / c.scale, nh = v.height / c.scale;
    if (Math.abs(nw - p.w) > .5 || Math.abs(nh - p.h) > .5) { const a = pos(); p.w = nw; p.h = nh; size(c, p); if (i < a.ch) goPage(a.ch, a.frac); }
    const k = Math.min(devicePixelRatio || 1, 2.5, Math.sqrt(16e6 / (v.width * v.height)));
    const cv = document.createElement('canvas');
    cv.width = v.width * k; cv.height = v.height * k;
    p.task = pg.render({ canvasContext: cv.getContext('2d'), viewport: v, transform: [k, 0, 0, k, 0, 0] });
    p.el.replaceChildren(cv);
    await p.task.promise;
    const tl = document.createElement('div');
    tl.className = 'textLayer';
    tl.style.setProperty('--scale-factor', c.scale);
    const [tc, an] = await Promise.all([pg.getTextContent(), pg.getAnnotations()]);
    if (!live()) return;
    await new c.d.pdfjs.TextLayer({ textContentSource: tc, container: tl, viewport: v }).render();
    if (!live()) return;
    p.el.append(tl);
    for (const a of an) if (a.subtype === 'Link' && (a.dest || /^https?:/.test(a.url || ''))) {
      const [x1, y1, x2, y2] = v.convertToViewportRectangle(a.rect), l = document.createElement('a');
      l.style.cssText = `left:${Math.min(x1, x2)}px;top:${Math.min(y1, y2)}px;width:${Math.abs(x2 - x1)}px;height:${Math.abs(y2 - y1)}px`;
      if (a.dest) { l.href = '#'; l.setAttribute('aria-label', 'Lien interne'); l.onclick = e => { e.preventDefault(); goDest(a.dest); }; }
      else { l.href = a.url; l.target = '_blank'; l.rel = 'noopener noreferrer'; l.setAttribute('aria-label', a.url); }
      p.el.append(l);
    }
    if (c.q) { light(tl, c.want?.ch === i ? c.want.hit : -1); if (c.want?.ch === i) c.want = null; }
  } catch (e) { if (live() && e.name !== 'RenderingCancelledException') console.warn(e); }
}
async function goDest(d) {
  const c = cur;
  try {
    if (typeof d === 'string') d = await c.pdf.getDestination(d);
    const i = typeof d[0] === 'object' ? await c.pdf.getPageIndex(d[0]) : d[0];
    if (cur === c) goPage(i);
  } catch { toast('Ce lien ne mène à aucune page.'); }
}
let rs = 0;
new ResizeObserver(() => {
  clearTimeout(rs);
  const old = cur?.pos;
  if (cur) cur.moved = false;
  rs = setTimeout(() => {
    if (!cur?.d || !old) return;
    const at = cur.moved ? pos() : old; // un saut demandé entre-temps l'emporte
    if (cur.pdf) { if (Math.abs(sc.clientWidth - cur.width) > 2) layout(cur, at); }
    else if (cur.secs) show(at.ch, { at });
  }, 120);
}).observe(sc);

// ---- navigation ----
async function step(d) {
  if (!cur?.d) return;
  const c = cur, max = sc.scrollHeight - sc.clientHeight;
  if (c.secs && (d > 0 ? sc.scrollTop >= max - 4 : sc.scrollTop <= 4)) { await fill(c); if (cur !== c) return; }
  sc.scrollTo({ top: sc.scrollTop + d * (sc.clientHeight - 56), behavior: 'instant' });
}
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('seek').oninput = e => { if (!cur?.d) return; cur.seeking = true; const v = e.target.value / 1000; $('where').textContent = cur.pdf ? `${Math.min(cur.pages.length, Math.floor(v * cur.pages.length) + 1)} / ${cur.pages.length}` : `${Math.round(v * 100)} %`; };
$('seek').onchange = e => {
  if (!cur?.d) return;
  cur.seeking = false;
  const v = e.target.value / 1000;
  if (cur.pdf) return v >= .999 ? void (sc.scrollTop = sc.scrollHeight) : goPage(Math.floor(v * cur.pages.length));
  const s = cur.d.sizes;
  let left = v * s.reduce((a, b) => a + b, 0), i = 0;
  while (i < s.length - 1 && left > s[i]) left -= s[i++];
  show(i, { frac: clamp(left / s[i], 0, 1) });
};
addEventListener('keydown', e => {
  if (!cur || e.target.closest('input,select,[contenteditable],dialog')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); panel('find', true); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (['ArrowRight', 'PageDown'].includes(e.key) || (e.key === ' ' && !e.shiftKey && !e.target.closest('button'))) { e.preventDefault(); step(1); }
  else if (['ArrowLeft', 'PageUp'].includes(e.key) || (e.key === ' ' && !e.target.closest('button'))) { e.preventDefault(); step(-1); }
  else if (e.key === 'Escape') { look.hidden = wmenu.hidden = side.hidden = true; }
});

// ---- panneau : sommaire, marque-pages, recherche ----
const narrow = () => innerWidth <= 800;
const jump = t => {
  if (t.pos) cur.pdf ? goPage(t.pos.ch, t.pos.frac) : show(t.pos.ch, { at: t.pos });
  else if (cur.pdf) t.dest && goDest(t.dest);
  else show(t.ch, { id: t.id });
  if (narrow()) side.hidden = true;
};
function item(label, small, fn, depth = 0) {
  const b = document.createElement('button');
  b.className = 'it'; b.style.paddingLeft = 8 + depth * 14 + 'px'; b.textContent = label;
  if (small) b.append(Object.assign(document.createElement('small'), { textContent: small }));
  b.onclick = fn;
  return b;
}
const el = (t, s) => Object.assign(document.createElement(t), { textContent: s });
function head(title) {
  const d = document.createElement('div'), x = document.createElement('button');
  d.className = 'sh'; x.className = 'ic'; x.id = 'side-x'; x.setAttribute('aria-label', 'Fermer le panneau');
  x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  x.onclick = () => { side.hidden = true; };
  d.append(el('h3', title), x);
  return d;
}
$('veil').onclick = () => { side.hidden = true; };
function panel(kind, force) {
  if (!cur?.d) return;
  if (!side.hidden && cur.panel === kind && !force) { side.hidden = true; return; }
  cur.panel = kind; side.hidden = false; look.hidden = wmenu.hidden = true;
  if (kind === 'find') {
    const i = document.createElement('input'), out = document.createElement('div');
    i.type = 'search'; i.id = 'find-in'; i.placeholder = 'Mot ou phrase'; i.setAttribute('aria-label', 'Rechercher dans le document'); i.value = cur.q || '';
    let t = 0;
    i.oninput = () => { clearTimeout(t); t = setTimeout(() => find(i.value.trim(), out), 350); };
    side.replaceChildren(head('Rechercher'), i, out);
    i.focus();
    if (cur.q) find(cur.q, out);
    return;
  }
  side.replaceChildren(head('Marque-pages'));
  if (!cur.marks.length) side.append(el('p', 'Aucun pour l’instant.'));
  cur.marks.forEach((m, i) => {
    const r = document.createElement('div'), x = document.createElement('button');
    r.className = 'row'; x.className = 'ic'; x.textContent = '×'; x.setAttribute('aria-label', 'Retirer ce marque-page');
    x.onclick = () => { cur.marks.splice(i, 1); persist(); panel('toc', true); };
    r.append(item(m.label, m.where, () => jump(m)), x);
    side.append(r);
  });
  side.append(el('h3', 'Sommaire'));
  if (!cur.toc.length) side.append(el('p', 'Ce document n’a pas de sommaire.'));
  cur.toc.forEach(t => { const b = item(t.label, '', () => jump(t), t.depth); if (t.ch != null) b.dataset.ch = t.ch; side.append(b); });
  markToc();
}
function markToc() {
  let done = false;
  for (const b of side.querySelectorAll('[data-ch]')) { b.removeAttribute('aria-current'); if (!done && +b.dataset.ch === cur.ch) { b.setAttribute('aria-current', 'true'); done = true; } }
}
$('b-toc').onclick = () => panel('toc');
$('b-find').onclick = () => panel('find');
$('b-mark').onclick = () => {
  if (!cur?.pos) return;
  const p = pos();
  let label = cur.pdf ? `Page ${p.ch + 1}` : '';
  if (!cur.pdf) {
    const top = sc.getBoundingClientRect().top;
    const e = [...sc.querySelectorAll('.flow :is(p,h1,h2,h3,h4,li,pre)')].find(e => e.getBoundingClientRect().bottom > top + 8 && e.textContent.trim());
    label = e?.textContent.trim().replace(/\s+/g, ' ').slice(0, 70) || 'Position';
  }
  cur.marks.push({ pos: p, label, where: `${Math.round(cur.pc * 100)} %` });
  cur.marks.sort((a, b) => a.pos.ch - b.pos.ch || a.pos.frac - b.pos.frac);
  persist();
  if (!side.hidden && cur.panel === 'toc') panel('toc', true);
  toast('Marque-page ajouté.', 'Voir', () => panel('toc', true));
};

// ---- recherche ----
const fold = s => s.replace(/\s/g, ' ').replace(/[^\x00-\x7f]/g, c => c === '’' ? "'" : c.normalize('NFD')[0]).toLowerCase();
function segs(box) {
  const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), out = [];
  let s = '', n;
  while (n = w.nextNode()) if (n.nodeType === 3) { out.push([s.length, n]); s += n.data; } else if (n.nodeName === 'BR' || /^(P|LI|H\d|TD|DIV)$/.test(n.nodeName)) s += ' ';
  return { s, out };
}
function light(box, hit) {
  const { s, out } = segs(box), t = fold(s), q = fold(cur.q), rs = [];
  const at = (o, end) => { let a = 0, b = out.length - 1; while (a < b) { const m = (a + b + 1) >> 1; (end ? out[m][0] < o : out[m][0] <= o) ? a = m : b = m - 1; } const [k, n] = out[a]; return [n, clamp(o - k, 0, n.data.length)]; };
  for (let i = t.indexOf(q); i >= 0 && rs.length < 2000; i = t.indexOf(q, i + q.length)) { const r = document.createRange(); r.setStart(...at(i)); r.setEnd(...at(i + q.length, true)); rs.push(r); }
  if (CSS.highlights) {
    const h = CSS.highlights.get('find') || new Highlight();
    for (const r of [...h]) if (!r.startContainer.isConnected || box.contains(r.startContainer)) h.delete(r);
    rs.forEach(r => h.add(r));
    CSS.highlights.set('find', h);
  }
  if (hit >= 0 && rs.length) {
    cur.moved = true;
    const r = rs[Math.min(hit, rs.length - 1)], b = r.getBoundingClientRect(), v = sc.getBoundingClientRect();
    sc.scrollTop += b.top - v.top - sc.clientHeight / 3;
    if (!CSS.highlights) { const g = getSelection(); g.removeAllRanges(); g.addRange(r); }
  }
}
async function find(q, out) {
  const c = cur, run = c.run = Math.random();
  CSS.highlights?.delete('find');
  c.q = q.length > 1 ? q : '';
  out.replaceChildren();
  if (!c.q) return;
  const info = el('p', 'Recherche…'), n = c.pdf ? c.pages.length : c.d.n, fq = fold(q);
  out.append(info);
  let total = 0;
  c.texts ??= [];
  for (let i = 0; i < n; i++) {
    c.texts[i] ??= c.pdf
      ? (await (await c.pdf.getPage(i + 1)).getTextContent()).items.map(x => (x.str || '') + (x.hasEOL ? ' ' : '')).join('')
      : segs(await c.d.chapter(i, true)).s;
    if (cur !== c || c.run !== run || !out.isConnected) return;
    const raw = c.texts[i], t = fold(raw);
    for (let k = t.indexOf(fq), h = 0; k >= 0; k = t.indexOf(fq, k + fq.length), h++) {
      total++;
      if (total > 300) continue;
      const b = document.createElement('button'), hit = h, a = Math.max(0, k - 35);
      b.className = 'it';
      b.append((a ? '…' : '') + raw.slice(a, k), el('mark', raw.slice(k, k + fq.length)), raw.slice(k + fq.length, k + fq.length + 45) + '…');
      if (c.pdf) b.append(el('small', `Page ${i + 1}`));
      b.onclick = () => {
        if (c.pdf) {
          goPage(i);
          const tl = c.pages[i].el.querySelector('.textLayer');
          if (tl) light(tl, hit); else c.want = { ch: i, hit };
        } else show(i, { hit });
        if (narrow()) side.hidden = true;
      };
      out.append(b);
    }
    info.textContent = i < n - 1 ? `Recherche… ${total} trouvé${total > 1 ? 's' : ''}` : '';
  }
  info.textContent = total ? `${total} résultat${total > 1 ? 's' : ''}${total > 300 ? ', les 300 premiers sont affichés' : ''}` : c.pdf && !c.texts.join('').trim() ? 'Ce PDF est une image numérisée : il ne contient pas de texte à chercher.' : 'Aucun résultat.';
  if (!c.pdf) c.secs.forEach(s => light(s.el, -1)); else c.pages.forEach(p => { const tl = p.el.querySelector('.textLayer'); if (tl) light(tl, -1); });
}

// ---- réglages ----
const FONTS = { livre: ['Livre', 'var(--read)'], simple: ['Simple', 'var(--ui)'], large: ['Lisible', 'Verdana, "DejaVu Sans", sans-serif'] };
const WIDTHS = { etroit: ['Étroite', '540px'], moyen: ['Moyenne', '680px'], large: ['Large', '900px'] };
function apply() {
  root.dataset.paper = cfg.paper;
  root.dataset.foot = cfg.foot;
  sc.style.setProperty('--fs', cfg.fs + 'px'); sc.style.setProperty('--lh', cfg.lh);
  sc.style.setProperty('--ff', FONTS[cfg.font][1]); sc.style.setProperty('--w', WIDTHS[cfg.w][1]);
}
const seg = (k, o, v) => `<div class="seg">${Object.entries(o).map(([x, l]) => `<button data-k="${k}" data-v="${x}" aria-pressed="${String(v) === x}">${l}</button>`).join('')}</div>`;
function drawLook() {
  const col = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v[0]]));
  look.innerHTML = `<div class="rw">${seg('paper', { auto: 'Auto', blanc: 'Blanc', sepia: 'Sépia', nuit: 'Nuit' }, cfg.paper)}</div>` + (cur.pdf
    ? `<div class="rw"><span>Zoom</span><div class="seg"><button data-z="-1" aria-label="Réduire">−</button><button data-z="0">${Math.round(cur.zoom * 100)} %</button><button data-z="1" aria-label="Agrandir">+</button></div></div>`
    : `<div class="rw"><span>Taille</span><div class="seg"><button data-s="-1" aria-label="Texte plus petit">A−</button><button data-s="1" aria-label="Texte plus grand">A+</button></div></div>
       <div class="rw">${seg('font', col(FONTS), cfg.font)}</div><div class="rw"><span>Page</span>${seg('w', col(WIDTHS), cfg.w)}</div>
       <div class="rw"><span>Interligne</span>${seg('lh', { 1.4: 'Serré', 1.65: 'Normal', 1.95: 'Aéré' }, cfg.lh)}</div>`)
    + `<div class="rw"><span>Barre du bas</span>${seg('foot', { oui: 'Affichée', non: 'Masquée' }, cfg.foot)}</div>`;
}
$('b-look').onclick = () => { if (!cur?.d) return; wmenu.hidden = true; look.hidden = !look.hidden; drawLook(); };
look.onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const at = pos();
  if (b.dataset.z) { cur.zoom = b.dataset.z === '0' ? 1 : clamp(cur.zoom * (b.dataset.z > 0 ? 1.2 : 1 / 1.2), .4, 5); if (Math.abs(cur.zoom - 1) < .02) cur.zoom = 1; layout(cur, at); }
  else {
    if (b.dataset.s) cfg.fs = clamp(cfg.fs + 2 * b.dataset.s, 13, 37);
    else cfg[b.dataset.k] = b.dataset.k === 'lh' ? +b.dataset.v : b.dataset.v;
    S.pref.set('lecture', cfg); apply();
    if (!cur.pdf) show(at.ch, { at });
  }
  drawLook();
};
document.addEventListener('pointerdown', e => { if (!e.target.closest('.pop,#b-look,#b-write')) look.hidden = wmenu.hidden = true;
  // Sur téléphone, le panneau recouvre la page : toucher ailleurs le ferme (le voile s'occupe de la page elle-même).
  if (narrow() && !e.target.closest('#side,#veil,#b-toc,#b-find')) side.hidden = true;
});

// ---- écriture à côté du livre ----
async function openNotes() {
  const c = cur;
  if (!notes.hidden) return;
  const t = (await S.all('texts')).filter(t => t.bookId === c.id).sort((a, b) => b.updated - a.updated)[0]
    || { id: S.uid(), title: 'Notes sur ' + c.book.title, html: '', bookId: c.id, bookTitle: c.book.title };
  if (cur !== c) return;
  notes.hidden = false;
  await openText(t, notes, async () => { await closeText(); notes.hidden = true; });
}
$('b-write').onclick = () => {
  if (!cur?.d) return;
  if (!notes.hidden) { closeText().then(() => { notes.hidden = true; }); return; }
  if (!EDITABLE.includes(cur.book.kind)) return openNotes();
  look.hidden = true; wmenu.hidden = !wmenu.hidden;
  wmenu.innerHTML = '<button id="w-notes">Prendre des notes à côté<small>Le document reste affiché</small></button><button id="w-copy">Modifier une copie du document<small>L’original n’est pas touché</small></button>';
  $('w-notes').onclick = () => { wmenu.hidden = true; openNotes(); };
  $('w-copy').onclick = async () => {
    const d = document.createElement('div');
    d.append(cur.d.html());
    if (d.innerHTML.length > 3e6) return toast('Ce document est trop long pour être modifié ici.');
    const id = S.uid(), now = Date.now();
    await S.saveText({ id, title: cur.book.title, html: d.innerHTML, updated: now, created: now, bookId: '', bookTitle: '' });
    location.hash = 'texte-' + id;
  };
};
let picked = '';
document.addEventListener('selectionchange', () => {
  const s = getSelection();
  picked = cur?.d && s.rangeCount && !s.isCollapsed && sc.contains(s.anchorNode) ? s.toString().replace(/\s+/g, ' ').trim() : '';
  $('quote').hidden = !picked;
});
$('quote').addEventListener('pointerdown', e => e.preventDefault());
$('quote').onclick = async () => {
  const t = picked, w = cur.pdf ? `p. ${pos().ch + 1}` : '';
  getSelection().removeAllRanges();
  await openNotes();
  insertQuote(t, w);
};
