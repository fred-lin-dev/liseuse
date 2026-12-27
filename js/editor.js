// Mode écriture : un seul éditeur, affiché en plein écran ou à côté du livre.
import * as S from './store.js';
import { clean, esc, loadZip } from './formats.js';
import { toast } from './ui.js';

let cur = null, dirty = false, timer = 0, host = null, last = null;
document.execCommand('defaultParagraphSeparator', false, 'p');
const btn = (cmd, label, inner) => `<button class="ic" type="button" data-cmd="${cmd}" aria-label="${label}" title="${label}">${inner}</button>`;
const ed = document.createElement('div');
ed.className = 'ed';
ed.innerHTML = `<div class="tools">
  <button class="ic" id="ed-close" type="button" aria-label="Fermer l’écriture" title="Fermer"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
  ${btn('h2', 'Titre', 'T')}${btn('bold', 'Gras', 'G')}${btn('italic', 'Italique', '<i>I</i>')}
  ${btn('insertUnorderedList', 'Liste', '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>')}
  ${btn('blockquote', 'Citation', '«\u202f»')}
  ${btn('undo', 'Annuler', '<svg viewBox="0 0 24 24"><path d="M8 5L4 9l4 4M4 9h10a6 6 0 010 12h-3"/></svg>')}${btn('redo', 'Rétablir', '<svg viewBox="0 0 24 24"><path d="M16 5l4 4-4 4M20 9H10a6 6 0 000 12h3"/></svg>')}
  <span class="sp"></span>
  <select id="ed-export" aria-label="Exporter le texte"><option value="">Exporter</option><option value="docx">Word (.docx)</option><option value="txt">Texte (.txt)</option><option value="md">Markdown (.md)</option></select>
</div>
<div class="sheet"><div class="paper"><input id="ed-title" placeholder="Titre" aria-label="Titre du texte" autocomplete="off"><div class="body" id="ed-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Texte"></div></div></div>
<div class="stat"><span id="ed-count"></span><span id="ed-state" role="status"></span></div>`;
const $ = s => ed.querySelector(s), body = $('#ed-body'), title = $('#ed-title');

const plain = () => body.innerText.replace(/\u00a0/g, ' ').trim();
function stats() {
  const t = plain(), n = t ? t.split(/\s+/).length : 0;
  $('#ed-count').textContent = `${n.toLocaleString('fr')} mot${n > 1 ? 's' : ''}, ${t.length.toLocaleString('fr')} caractère${t.length > 1 ? 's' : ''}`;
  body.classList.toggle('void', !t && !body.querySelector('li,img,blockquote,h2'));
}
function state(err) {
  if (!cur) return;
  $('#ed-state').textContent = err ? 'Non enregistré : l’espace de stockage est plein ou bloqué' : dirty ? 'Enregistrement…' : !cur.updated ? '' :
    { local: S.durable ? 'Enregistré sur cet appareil' : 'Gardé jusqu’à la fermeture de la page', busy: 'Enregistrement…', cloud: 'Enregistré sur votre compte' }[S.cloudState(cur.id)];
}
function changed() { dirty = true; stats(); state(); clearTimeout(timer); timer = setTimeout(flush, 600); }
export async function flush() {
  clearTimeout(timer);
  if (!cur || !dirty) return;
  dirty = false;
  const t = cur;
  t.title = title.value.trim(); t.html = body.innerHTML; t.updated = Math.max(Date.now(), (t.updated || 0) + 1); t.created ||= t.updated;
  try { await S.saveText({ ...t }); if (cur === t) state(); } catch { dirty = true; state(true); }
}
function fill() {
  title.value = cur.title || '';
  body.replaceChildren(clean(cur.html || ''));
  if (!body.firstChild) body.innerHTML = '<p><br></p>';
  last = null; stats(); state();
}
export async function openText(t, where, onClose) {
  await flush();
  cur = { ...t }; dirty = false; host = where;
  host.replaceChildren(ed);
  $('#ed-close').onclick = onClose;
  $('#ed-close path').setAttribute('d', where.id === 'notes' ? 'M6 6l12 12M18 6L6 18' : 'M15 5l-7 7 7 7');
  fill();
  $('.sheet').scrollTop = 0;
}
export async function closeText() { await flush(); cur = null; host?.replaceChildren(); host = null; }
export const current = () => cur;

export function insertQuote(text, source) {
  const q = document.createElement('blockquote'), p = document.createElement('p');
  q.textContent = `« ${text} »` + (source ? ` (${source})` : '');
  p.append(document.createElement('br'));
  const empty = !plain() && !body.querySelector('img');
  if (empty) body.replaceChildren(q, p);
  else {
    let at = last && body.contains(last.startContainer) ? last.startContainer : null;
    while (at && at.parentNode !== body) at = at.parentNode;
    if (at) at.after(q, p); else body.append(q, p);
  }
  last = document.createRange(); last.setStart(p, 0); last.collapse(true);
  if (matchMedia('(pointer:fine)').matches) { body.focus({ preventScroll: true }); const s = getSelection(); s.removeAllRanges(); s.addRange(last); }
  p.scrollIntoView({ block: 'center' });
  changed();
}

body.addEventListener('input', changed);
title.addEventListener('input', changed);
title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } });
document.addEventListener('selectionchange', () => { const s = getSelection(); if (s.rangeCount && body.contains(s.anchorNode)) last = s.getRangeAt(0).cloneRange(); });
body.addEventListener('paste', e => {
  const h = e.clipboardData.getData('text/html');
  e.preventDefault();
  if (h) { const d = document.createElement('div'); d.append(clean(h)); d.querySelectorAll('img:not([src^="data:"])').forEach(i => i.remove()); document.execCommand('insertHTML', false, d.innerHTML); }
  else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
});
$('.tools').addEventListener('pointerdown', e => { if (e.target.closest('[data-cmd]')) e.preventDefault(); });
$('.tools').addEventListener('click', e => {
  const c = e.target.closest('[data-cmd]')?.dataset.cmd;
  if (!c) return;
  if (document.activeElement !== body) { body.focus(); if (last) { const s = getSelection(); s.removeAllRanges(); s.addRange(last); } }
  if (c === 'h2' || c === 'blockquote') {
    let n = getSelection().anchorNode;
    while (n && n !== body && n.nodeName.toLowerCase() !== c) n = n.parentNode;
    const on = n && n !== body;
    if (on && c === 'blockquote') document.execCommand('outdent');
    if (!on || c === 'h2' || body.contains(n)) document.execCommand('formatBlock', false, on ? 'p' : c);
  } else document.execCommand(c);
  changed();
});
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
S.onTexts(async id => {
  if (cur && !dirty && (!id || id === cur.id)) { const t = await S.get('texts', cur.id); if (t && cur && !dirty && t.id === cur.id && t.updated > cur.updated) { cur = { ...t }; fill(); } }
  state();
});

// ---- export ----
const BL = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|TR)$/;
function blocks() { // [{type, runs:[{t,b,i}]}]
  const out = [];
  let c = null;
  const go = (n, f) => {
    if (n.nodeType === 3) { const t = n.data.replace(/\s+/g, ' '); if (!c && !t.trim()) return; c ??= (out.push({ type: f.type, runs: [] }), out.at(-1)); c.runs.push({ t, b: f.b, i: f.i }); return; }
    if (n.nodeName === 'BR') { c?.runs.push({ t: '\n' }); return; }
    if (n.nodeType !== 1) return;
    const N = n.nodeName, g = { ...f }, bl = BL.test(N);
    if (/^(B|STRONG)$/.test(N)) g.b = 1;
    if (/^(I|EM)$/.test(N)) g.i = 1;
    if (/^H\d$/.test(N)) g.type = 'h'; else if (N === 'LI') g.type = 'li'; else if (N === 'BLOCKQUOTE') g.type = 'q';
    if (bl) c = null;
    n.childNodes.forEach(k => go(k, g));
    if (bl) c = null; else if (/^T[DH]$/.test(N)) c?.runs.push({ t: '\t' });
  };
  body.childNodes.forEach(n => go(n, { type: 'p' }));
  return out.filter(b => b.runs.some(r => r.t.trim()));
}
async function docx(name) {
  const Z = new (await loadZip())(), W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const x = s => esc(s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''));
  const run = (r, h) => `<w:r><w:rPr>${r.b || h ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}${h ? `<w:sz w:val="${h}"/>` : ''}</w:rPr>${r.t.split('\n').map(t => `<w:t xml:space="preserve">${x(t)}</w:t>`).join('<w:br/>')}</w:r>`;
  const P = (b) => {
    const ind = b.type === 'q' || b.type === 'li' ? '<w:ind w:left="567"/>' : '';
    const runs = b.type === 'li' ? [{ t: '• ' }, ...b.runs] : b.type === 'q' ? b.runs.map(r => ({ ...r, i: 1 })) : b.runs;
    return `<w:p><w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/>${ind}</w:pPr>${runs.map(r => run(r, b.type === 'h' ? 30 : 0)).join('')}</w:p>`;
  };
  Z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  Z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  Z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body><w:p><w:pPr><w:spacing w:after="240"/></w:pPr>${run({ t: name }, 40)}</w:p>${blocks().map(P).join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return Z.generateAsync({ type: 'blob' });
}
const line = (b, md) => b.runs.map(r => { const t = r.t, k = t.trim(); return md && k && (r.b || r.i) ? t.replace(k, () => (r.b ? '**' : '') + (r.i ? '*' : '') + k + (r.i ? '*' : '') + (r.b ? '**' : '')) : t; }).join('').trim();
$('#ed-export').addEventListener('change', async e => {
  const f = e.target.value, name = title.value.trim() || 'Sans titre';
  e.target.value = '';
  if (!f) return;
  const md = f === 'md', pre = { h: md ? '## ' : '', li: '- ', q: md ? '> ' : '', p: '' };
  const filename = name.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 100) + '.' + f;
  try {
    const data = f === 'docx' ? await docx(name) : (md ? '# ' : '') + name + '\n\n' + blocks().map((b, i, a) => pre[b.type] + (b.type === 'q' ? line(b, md).replace(/\n/g, '\n' + pre.q) : line(b, md)) + (b.type === 'li' && a[i + 1]?.type === 'li' ? '\n' : '\n\n')).join('').trimEnd() + '\n';
    if (window.claude?.use) {
      const d = await claude.use('downloads');
      if (!d) return toast('L’export n’est pas disponible ici.');
      await d.save({ filename, data });
    } else {
      const a = document.createElement('a');
      const type = f === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain;charset=utf-8';
      a.href = URL.createObjectURL(new Blob([data], { type })); a.download = filename; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
  } catch (x) { if (x.code !== 'declined') toast('L’export n’a pas abouti. Réessayez dans un instant.'); }
});
