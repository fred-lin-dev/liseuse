// Ouverture des formats. Tout sauf le PDF devient un « flux » : des chapitres HTML nettoyés.
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const V = new URL('../vendor/', import.meta.url).href;
const libs = {};
const lib = (file, name) => libs[file] ??= new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = V + file;
  s.onload = () => res(window[name]);
  s.onerror = () => { delete libs[file]; rej(new Error('Un composant de lecture ne s’est pas chargé. Vérifiez la connexion et réessayez.')); };
  document.head.append(s);
});
export const loadZip = () => lib('jszip.js', 'JSZip');

const KINDS = {
  pdf: 'pdf', epub: 'epub', docx: 'docx', odt: 'odt', rtf: 'rtf', fb2: 'fb2',
  md: 'md', markdown: 'md', html: 'html', htm: 'html', xhtml: 'html', csv: 'csv', tsv: 'csv', txt: 'txt', text: 'txt', '': 'txt',
};
const NO = {
  doc: 'l’ancien format Word (.doc) : enregistrez-le en .docx', mobi: 'le format Kindle : convertissez-le en EPUB',
  azw: 'le format Kindle : convertissez-le en EPUB', azw3: 'le format Kindle : convertissez-le en EPUB',
  pages: 'le format Pages : exportez-le en PDF ou EPUB', zip: 'une archive : extrayez d’abord les fichiers',
};
export const EDITABLE = ['docx', 'odt', 'rtf', 'md', 'html', 'txt', 'code'];

export function detect(name, buf) {
  const ext = (name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
  if (NO[ext]) throw new Error('n’est pas lisible ici, c’est ' + NO[ext]);
  const head = new Uint8Array(buf, 0, Math.min(4096, buf.byteLength));
  if (!head.length) throw new Error('est vide');
  if (String.fromCharCode(...head.slice(0, 1024)).includes('%PDF-')) return 'pdf';
  if (KINDS[ext] && KINDS[ext] !== 'pdf') return KINDS[ext];
  const utf16 = (head[0] === 255 && head[1] === 254) || (head[0] === 254 && head[1] === 255);
  if (ext === 'pdf' || (!utf16 && head.includes(0))) throw new Error('n’est pas un fichier texte lisible');
  return 'code'; // tout autre fichier texte : json, xml, log, srt, code…
}

export function decode(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 255 && b[1] === 254) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 254 && b[1] === 255) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

// Aucune image distante : seules les images contenues dans le document sont gardées.
DOMPurify.addHook('uponSanitizeAttribute', (n, a) => { if (n.nodeName === 'IMG' && a.attrName === 'src' && !/^data:image\//i.test(a.attrValue)) a.keepAttr = false; });
export const clean = html => DOMPurify.sanitize(html, {
  RETURN_DOM_FRAGMENT: true,
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea', 'dialog', 'audio', 'video', 'title'],
  FORBID_ATTR: ['style', 'class', 'name', 'color', 'bgcolor', 'width', 'height', 'align', 'face', 'size', 'background', 'srcset', 'autofocus', 'tabindex'],
});
const inert = html => new DOMParser().parseFromString(html, 'text/html');

// ---- texte brut ----
function txtHtml(s) {
  s = s.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const lines = s.split('\n').filter(l => l.trim());
  const full = lines.filter(l => l.length > 50 && l.length < 82).length;
  const wrapped = lines.length > 20 && full / lines.length > .5 && !lines.some(l => l.length > 120);
  const head = /^(chapitre|chapter|livre|partie|part|acte|sc[èe]ne|prologue|[ée]pilogue|pr[ée]face|introduction|conclusion)\b.{0,70}$/i;
  return s.split(/\n[ \t]*\n+/).filter(p => p.trim()).map(p => {
    const t = p.trim();
    if (!t.includes('\n') && head.test(t)) return `<h2>${esc(t)}</h2>`;
    return wrapped && !/^ {4}/m.test(p) ? `<p>${esc(t.replace(/\s*\n\s*/g, ' '))}</p>` : `<p>${esc(p.replace(/^\n+|\s+$/g, '')).replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
}
function codeHtml(s) {
  const l = s.replace(/\r\n?/g, '\n').split('\n');
  let h = '';
  for (let i = 0; i < l.length; i += 200) h += '<pre>' + esc(l.slice(i, i + 200).join('\n')) + '\n</pre>';
  return h;
}
function csvHtml(s) {
  s = s.replace(/^\uFEFF/, '');
  const first = s.split('\n', 1)[0];
  const sep = ['\t', ';', ',', '|'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [[]];
  let c = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const x = s[i];
    if (q) { if (x === '"') { if (s[i + 1] === '"') { c += x; i++; } else q = false; } else c += x; }
    else if (x === '"' && !c) q = true;
    else if (x === sep) { rows.at(-1).push(c); c = ''; }
    else if (x === '\n') { rows.at(-1).push(c.replace(/\r$/, '')); c = ''; rows.push([]); }
    else c += x;
  }
  if (c || rows.at(-1).length) rows.at(-1).push(c); else rows.pop();
  const tr = (r, t) => '<tr>' + r.map(v => `<${t}>${esc(v)}</${t}>`).join('') + '</tr>';
  const [h = [], ...rest] = rows;
  let out = '';
  for (let i = 0; i < Math.max(1, rest.length); i += 200) out += `<table>${tr(h, 'th')}${rest.slice(i, i + 200).map(r => tr(r, 'td')).join('')}</table>`;
  return out;
}

// ---- RTF ----
function rtfHtml(buf) {
  const s = new TextDecoder('latin1').decode(buf);
  if (!s.startsWith('{\\rtf')) return txtHtml(decode(buf));
  let dec = new TextDecoder('windows-1252');
  const cp = s.match(/\\ansicpg(\d+)/)?.[1];
  try { if (cp) dec = new TextDecoder({ 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' }[cp] || 'windows-' + cp); } catch {}
  const drop = /^(fonttbl|colortbl|stylesheet|info|pict|header[lrf]?|footer[lrf]?|themedata|datastore|listtable|listoverridetable|generator|xmlnstbl|fldinst|object)$/;
  const sym = { emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•', tab: '\t', line: '\n', cell: '\t' };
  let st = { b: 0, i: 0, skip: false, uc: 1 }, para = '', out = '', bytes = [], eat = 0;
  const stack = [];
  const add = t => { if (st.skip || !t) return; let h = esc(t).replace(/\n/g, '<br>'); if (st.i) h = `<i>${h}</i>`; if (st.b) h = `<b>${h}</b>`; para += h; };
  const flush = () => { if (bytes.length) { add(dec.decode(new Uint8Array(bytes))); bytes = []; } };
  const end = () => { if (para.trim()) out += `<p>${para}</p>\n`; para = ''; };
  for (const m of s.matchAll(/\\([a-z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)/g)) {
    if (m[3]) { if (eat) eat--; else bytes.push(parseInt(m[3], 16)); continue; }
    flush();
    if (m[6]) { const t = m[6].slice(eat); eat = Math.max(0, eat - m[6].length); add(t); continue; }
    if (m[5] === '{') { stack.push({ ...st }); eat = 0; }
    else if (m[5]) { st = stack.pop() || st; eat = 0; }
    else if (m[4]) { if (m[4] === '*') st.skip = true; else if (m[4] === '~') add('\u00a0'); else if (m[4] === '_') add('-'); else if ('\\{}'.includes(m[4])) add(m[4]); else if (/[\r\n]/.test(m[4])) end(); }
    else {
      const w = m[1], n = m[2];
      if (drop.test(w)) st.skip = true;
      else if (w === 'u' && n) { add(String.fromCharCode(+n & 0xffff)); eat = st.uc; }
      else if (w === 'uc') st.uc = +n;
      else if (w === 'b' || w === 'i') st[w] = n !== '0';
      else if (w === 'plain') st.b = st.i = 0;
      else if (w === 'par' || w === 'sect' || w === 'page' || w === 'row') { if (!st.skip) end(); }
      else if (sym[w]) add(sym[w]);
    }
  }
  flush(); end();
  return out;
}

// ---- ODT et FB2 (XML) ----
const b64 = async f => 'data:image/' + ({ jpg: 'jpeg', svg: 'svg+xml' }[f.name.split('.').pop().toLowerCase()] || f.name.split('.').pop().toLowerCase()) + ';base64,' + await f.async('base64');
async function odtHtml(buf) {
  const zip = await (await loadZip()).loadAsync(buf);
  const x = new DOMParser().parseFromString(await zip.file('content.xml').async('string'), 'application/xml');
  const strong = {}, ital = {}, pics = {};
  for (const s of x.getElementsByTagName('style:style')) {
    const p = s.getElementsByTagName('style:text-properties')[0], n = s.getAttribute('style:name');
    if (p?.getAttribute('fo:font-weight') === 'bold') strong[n] = 1;
    if (p?.getAttribute('fo:font-style') === 'italic') ital[n] = 1;
  }
  for (const i of x.getElementsByTagName('draw:image')) { const h = i.getAttribute('xlink:href'), f = h && zip.file(h.replace(/^\.\//, '')); if (f) pics[h] = await b64(f); }
  const walk = n => {
    if (n.nodeType === 3) return esc(n.data);
    if (n.nodeType !== 1) return '';
    const k = [...n.childNodes].map(walk).join('');
    switch (n.nodeName) {
      case 'text:h': { const l = Math.min(4, +n.getAttribute('text:outline-level') || 1); return `<h${l}>${k}</h${l}>`; }
      case 'text:p': return `<p>${k}</p>`;
      case 'text:span': { const s = n.getAttribute('text:style-name'); return (strong[s] ? '<b>' : '') + (ital[s] ? '<i>' : '') + k + (ital[s] ? '</i>' : '') + (strong[s] ? '</b>' : ''); }
      case 'text:a': return `<a href="${esc(n.getAttribute('xlink:href') || '')}">${k}</a>`;
      case 'text:list': return `<ul>${k}</ul>`;
      case 'text:list-item': return `<li>${k}</li>`;
      case 'table:table': return `<table>${k}</table>`;
      case 'table:table-row': return `<tr>${k}</tr>`;
      case 'table:table-cell': return `<td>${k}</td>`;
      case 'text:line-break': return '<br>';
      case 'text:tab': return ' ';
      case 'text:s': return '\u00a0'.repeat(+n.getAttribute('text:c') || 1);
      case 'draw:image': return pics[n.getAttribute('xlink:href')] ? `<img src="${pics[n.getAttribute('xlink:href')]}">` : '';
      case 'text:tracked-changes': case 'office:annotation': case 'text:sequence-decls': case 'svg:title': case 'svg:desc': return '';
    }
    return k;
  };
  return walk(x.getElementsByTagName('office:text')[0]);
}
function fb2(buf) {
  const enc = new TextDecoder('latin1').decode(buf.slice(0, 200)).match(/encoding=["']([\w-]+)/)?.[1];
  let s;
  try { s = enc ? new TextDecoder(enc).decode(buf) : decode(buf); } catch { s = decode(buf); }
  const x = new DOMParser().parseFromString(s, 'application/xml');
  if (x.querySelector('parsererror')) throw new Error('est abîmé et ne peut pas être lu');
  const bin = {};
  for (const b of x.querySelectorAll('binary')) bin[b.id || b.getAttribute('id')] = `data:${b.getAttribute('content-type') || 'image/jpeg'};base64,${b.textContent.replace(/\s/g, '')}`;
  const pic = n => { const h = [...(n?.attributes || [])].find(a => a.localName === 'href')?.value.slice(1); return bin[h]; };
  const walk = (n, d = 1) => {
    if (n.nodeType === 3) return esc(n.data);
    if (n.nodeType !== 1) return '';
    const k = [...n.childNodes].map(c => walk(c, n.nodeName === 'section' ? d + 1 : d)).join(''), h = Math.min(4, d);
    const tag = { p: 'p', emphasis: 'em', strong: 'strong', epigraph: 'blockquote', cite: 'blockquote', poem: 'blockquote', stanza: 'p', subtitle: 'h4', table: 'table', tr: 'tr', td: 'td', th: 'th', sup: 'sup', sub: 'sub', code: 'code' }[n.nodeName];
    if (n.nodeName === 'title') return `<h${h}>${esc([...n.children].map(c => c.textContent.trim()).join(' '))}</h${h}>`;
    if (n.nodeName === 'image') return pic(n) ? `<img src="${pic(n)}">` : '';
    if (n.nodeName === 'v') return k + '<br>';
    if (n.nodeName === 'empty-line') return '<br>';
    return tag ? `<${tag}>${k}</${tag}>` : k;
  };
  const q = p => x.querySelector('title-info ' + p)?.textContent.trim() || '';
  return { html: [...x.querySelectorAll('body')].map(b => walk(b)).join(''), title: q('book-title'), author: [q('author first-name'), q('author last-name')].filter(Boolean).join(' '), cover: pic(x.querySelector('coverpage image')) };
}

// ---- découpage d'un HTML unique en parties ----
function flow(html, extra = {}) {
  const d = inert(html);
  let root = d.body;
  while (root.children.length === 1 && /^(DIV|MAIN|ARTICLE|SECTION)$/.test(root.firstElementChild.nodeName) && root.textContent.trim() === root.firstElementChild.textContent.trim()) root = root.firstElementChild;
  const toc = [], parts = [''];
  let size = 0, n = 0;
  for (const el of [...root.childNodes]) {
    const len = el.textContent.length, h = /^H[1-3]$/.test(el.nodeName);
    if (size && ((h && size > 25000) || size + len > 90000)) { parts.push(''); size = 0; }
    if (el.nodeType === 1) for (const t of [el, ...el.querySelectorAll('h1,h2,h3,h4')]) if (/^H[1-4]$/.test(t.nodeName) && t.textContent.trim()) {
      t.id ||= 'titre-' + n++;
      toc.push({ label: t.textContent.trim().replace(/\s+/g, ' ').slice(0, 140), ch: parts.length - 1, id: t.id, depth: +t.nodeName[1] - 1 });
    }
    parts[parts.length - 1] += el.nodeType === 1 ? el.outerHTML : el.nodeType === 3 ? esc(el.data) : '';
    size += len;
  }
  return { n: parts.length, sizes: parts.map(p => p.length || 1), toc, chapter: async i => clean(parts[i]), find: id => parts.findIndex(p => p.includes(`id="${id}"`)), html: () => clean(root.innerHTML), title: d.title, ...extra };
}

// ---- EPUB ----
const join = (base, rel) => {
  const out = base.split('/').slice(0, -1);
  for (const p of rel.split('/')) p === '..' ? out.pop() : p !== '.' && p && out.push(p);
  return out.join('/');
};
const unuri = s => { try { return decodeURIComponent(s); } catch { return s; } };
async function epub(buf) {
  let zip;
  try { zip = await (await loadZip()).loadAsync(buf); } catch (e) { if (/composant/.test(e.message)) throw e; throw new Error('est abîmé et ne peut pas être ouvert'); }
  const names = Object.fromEntries(Object.keys(zip.files).map(k => [k.toLowerCase(), k]));
  const file = p => zip.file(p) || zip.file(names[p.toLowerCase()] || '');
  const text = async p => (await file(p)?.async('string') || '').replace(/^\uFEFF/, '');
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  if (/<(\w+:)?CipherReference[^>]+\.x?html?["']/i.test(await text('META-INF/encryption.xml'))) throw new Error('est protégé par un verrou numérique (DRM) : seul le lecteur du vendeur peut l’ouvrir');
  const T = (n, t) => [...n.getElementsByTagNameNS('*', t)];
  const opfPath = T(xml(await text('META-INF/container.xml')), 'rootfile')[0]?.getAttribute('full-path') || Object.keys(zip.files).find(k => /\.opf$/i.test(k));
  if (!opfPath) throw new Error('n’est pas un EPUB valide');
  const opf = xml(await text(opfPath));
  const items = {};
  for (const i of T(opf, 'item')) items[i.id || i.getAttribute('id')] = { path: join(opfPath, unuri(i.getAttribute('href') || '')), type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' };
  const spine = T(opf, 'itemref').map(r => items[r.getAttribute('idref')]).filter(i => i && file(i.path)).map(i => i.path);
  if (!spine.length) throw new Error('ne contient aucun chapitre lisible');
  const at = p => { const l = p.toLowerCase(); return spine.findIndex(s => s.toLowerCase() === l); };

  let toc = [];
  const push = (label, href, from, depth) => { const [p, id] = (href || '').split('#'), ch = at(join(from, unuri(p))); if (ch >= 0 && label) toc.push({ label: label.trim().replace(/\s+/g, ' '), ch, id: id && unuri(id), depth }); };
  const nav = Object.values(items).find(i => /\bnav\b/.test(i.props)), ncx = Object.values(items).find(i => /ncx/.test(i.type));
  if (nav) {
    const d = inert(await text(nav.path)), el = [...d.querySelectorAll('nav')].find(n => (n.getAttribute('epub:type') || '').includes('toc')) || d.querySelector('nav');
    for (const a of el?.querySelectorAll('a[href]') || []) { let k = 0, p = a.parentElement; while (p && p !== el) { if (p.nodeName === 'OL') k++; p = p.parentElement; } push(a.textContent, a.getAttribute('href'), nav.path, Math.max(0, k - 1)); }
  }
  if (!toc.length && ncx) {
    const walk = (n, k) => { for (const p of [...n.children].filter(c => c.localName === 'navPoint')) { push(T(p, 'text')[0]?.textContent, T(p, 'content')[0]?.getAttribute('src'), ncx.path, k); walk(p, k + 1); } };
    const m = T(xml(await text(ncx.path)), 'navMap')[0];
    if (m) walk(m, 0);
  }
  const urls = {};
  const url = async p => { if (!file(p)) return ''; const ext = p.split('.').pop().toLowerCase(); return urls[p] ??= URL.createObjectURL(new Blob([await file(p).async('arraybuffer')], { type: 'image/' + ({ jpg: 'jpeg', svg: 'svg+xml' }[ext] || ext) })); };
  const coverId = T(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const ci = Object.values(items).find(i => /cover-image/.test(i.props)) || (items[coverId]?.type.startsWith('image') ? items[coverId] : null) || Object.values(items).find(i => i.type.startsWith('image/') && /cover|couv/i.test(i.path));
  return {
    n: spine.length, sizes: spine.map(p => file(p)._data?.uncompressedSize || 1), toc,
    title: T(opf, 'title')[0]?.textContent.trim(), author: T(opf, 'creator').map(c => c.textContent.trim()).join(', '),
    cover: ci && file(ci.path) ? await url(ci.path) : '',
    async chapter(i, bare) {
      const from = spine[i];
      const src = (await text(from)).replace(/<(?!(?:br|hr|img|col|link|meta|input|area|base|wbr|source)\b)([a-zA-Z][\w:-]*)((?:\s[^<>]*?)?)\/>/g, '<$1$2></$1>');
      const d = inert(src);
      for (const e of d.querySelectorAll('img,image')) {
        const h = e.getAttribute('src') || e.getAttribute('xlink:href') || e.getAttribute('href');
        for (const a of ['src', 'xlink:href', 'href']) e.removeAttribute(a);
        if (h && !/^\w+:/.test(h)) e.setAttribute('data-src', join(from, unuri(h)));
      }
      for (const a of d.querySelectorAll('a[href]')) { const h = a.getAttribute('href'); if (!/^\w+:/.test(h)) { const [p, id] = h.split('#'); a.setAttribute('data-go', JSON.stringify([p ? at(join(from, unuri(p))) : i, id ? unuri(id) : ''])); a.setAttribute('href', '#'); } }
      const f = clean(d.body.innerHTML);
      if (!bare) for (const e of f.querySelectorAll('[data-src]')) { const u = await url(e.dataset.src); if (u) e.setAttribute(e.nodeName.toLowerCase() === 'img' ? 'src' : 'href', u); else e.remove(); }
      return f;
    },
    close() { Object.values(urls).forEach(u => URL.revokeObjectURL(u)); },
  };
}

// ---- PDF ----
let pdfjs, res;
async function openPdf(buf, askPass) {
  try { pdfjs ??= await import(V + 'pdf.js'); } catch { throw new Error('Le lecteur PDF ne s’est pas chargé. Vérifiez la connexion et réessayez.'); }
  pdfjs.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.js';
  const data = async name => {
    res ??= fetch(V + 'pdf-ressources.json').then(r => r.json());
    const b = (await res)[name];
    if (!b) throw new Error(name);
    return Uint8Array.from(atob(b), c => c.charCodeAt(0));
  };
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf.slice(0)), isEvalSupported: false, useWorkerFetch: false,
    cMapUrl: 'x/', standardFontDataUrl: 'x/',
    CMapReaderFactory: class { async fetch({ name }) { return { cMapData: await data(name + '.bcmap'), isCompressed: true }; } },
    StandardFontDataFactory: class { fetch({ filename }) { return data(filename); } },
  });
  let refused = false;
  if (askPass) task.onPassword = async (go, why) => { const p = await askPass(why === 2); if (p == null) { refused = true; task.destroy(); } else go(p); };
  try { return { pdf: await task.promise, pdfjs }; }
  catch (e) {
    if (refused || e.name === 'PasswordException') throw Object.assign(new Error('est protégé par un mot de passe'), { pass: true });
    throw new Error('est abîmé et ne peut pas être ouvert');
  }
}

export async function open(kind, buf, askPass) {
  switch (kind) {
    case 'pdf': return openPdf(buf, askPass);
    case 'epub': return epub(buf);
    case 'docx': { const m = await lib('mammoth.js', 'mammoth'); try { return flow((await m.convertToHtml({ arrayBuffer: buf })).value); } catch { throw new Error('est abîmé et ne peut pas être ouvert'); } }
    case 'odt': try { return flow(await odtHtml(buf)); } catch { throw new Error('est abîmé et ne peut pas être ouvert'); }
    case 'rtf': return flow(rtfHtml(buf));
    case 'fb2': { const { html, ...m } = fb2(buf); return flow(html, m); }
    case 'md': return flow((await lib('marked.js', 'marked')).parse(decode(buf).replace(/^\uFEFF/, '').replace(/^---\n[\s\S]*?\n---\n/, '')));
    case 'html': return flow(decode(buf));
    case 'csv': return flow(csvHtml(decode(buf)));
    case 'code': return flow(codeHtml(decode(buf)));
    default: return flow(txtHtml(decode(buf)));
  }
}

const shrink = src => new Promise(r => {
  const i = new Image();
  i.onload = () => { const c = document.createElement('canvas'), k = Math.min(1, 440 / i.width); c.width = i.width * k; c.height = i.height * k; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); try { x.drawImage(i, 0, 0, c.width, c.height); r(c.toDataURL('image/jpeg', .82)); } catch { r(''); } };
  i.onerror = () => r('');
  i.src = src;
});
export async function describe(name, buf) {
  const kind = detect(name, buf), m = { kind, title: name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim() || name, author: '', cover: '' };
  let d;
  try { d = await open(kind, buf); } catch (e) { if (e.pass) return m; throw e; }
  if (kind === 'pdf') {
    const { info = {} } = await d.pdf.getMetadata().catch(() => ({}));
    if (info.Title?.trim().length > 3 && !/untitled|sans titre|anonymous|microsoft|\.\w{3,4}$/i.test(info.Title)) m.title = info.Title.trim();
    if (info.Author && !/anonymous|unspecified/i.test(info.Author)) m.author = info.Author.trim();
    try {
      const p = await d.pdf.getPage(1), w = p.getViewport({ scale: 1 }).width, v = p.getViewport({ scale: 440 / w }), c = document.createElement('canvas');
      c.width = v.width; c.height = v.height;
      await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
      m.cover = c.toDataURL('image/jpeg', .82);
    } catch {}
    d.pdf.destroy();
  } else {
    if (['epub', 'fb2', 'html'].includes(kind) && d.title?.trim()) m.title = d.title.trim();
    m.author = d.author || '';
    if (d.cover) m.cover = await shrink(d.cover);
    d.close?.();
  }
  return m;
}
