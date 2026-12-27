import * as S from './store.js';
import { describe, esc } from './formats.js';
import { openBook, closeBook } from './reader.js';
import { openText, closeText } from './editor.js';
import { toast, hideToast } from './ui.js';

const $ = id => document.getElementById(id);
const LABEL = { pdf: 'PDF', epub: 'EPUB', docx: 'Word', odt: 'ODT', rtf: 'RTF', fb2: 'FB2', md: 'Markdown', html: 'Page web', csv: 'Tableau', txt: 'Texte', code: 'Texte' };
const COLORS = [['#c81e3a', '#fff'], ['#1f4fa3', '#fff'], ['#0f6b5c', '#fff'], ['#f28c28', '#1d1a2b'], ['#5b2a86', '#fff'], ['#f4a6b7', '#1d1a2b'], ['#423a78', '#ffd02e'], ['#8fc7e8', '#1d1a2b']];
const hidden = new Set();
let view = 'livres';

const cover = b => {
  if (/^data:image\/jpeg;base64,[\w+/=]+$/.test(b.cover || '')) return `<div class="cover img"><img src="${b.cover}" alt="" loading="lazy"></div>`;
  let h = 0;
  for (const c of b.title) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [c, k] = COLORS[h % COLORS.length];
  return `<div class="cover" style="--c:${c};--k:${k}"><span>${esc(b.title)}</span><small>${esc(b.author || LABEL[b.kind] || '')}</small></div>`;
};
const pct = b => Math.round((b.progress || 0) * 100);
const when = t => new Date(t).toLocaleDateString('fr', { day: 'numeric', month: 'long', year: 'numeric' });

let drawing = 0;
async function library() {
  const n = ++drawing;
  const [books, texts] = await Promise.all([S.all('books'), S.all('texts')]);
  if (n !== drawing) return;
  const q = $('filter').value.trim().toLowerCase(), shelf = $('shelf');
  const ok = x => !hidden.has(x.id) && (!q || `${x.title} ${x.author || ''} ${x.bookTitle || ''}`.toLowerCase().includes(q));
  for (const v of ['livres', 'textes']) $('tab-' + v).toggleAttribute('aria-current', v === view);
  const last = books.filter(b => !hidden.has(b.id)).sort((a, b) => (b.opened || 0) - (a.opened || 0) || b.added - a.added)[0];
  $('resume').innerHTML = last ? `${cover(last)}<div class="txtcol"><h2>${esc(last.title)}</h2><p>${esc([last.author, pct(last) === 100 ? 'terminé' : last.progress ? `lu à ${pct(last)} %` : 'pas encore commencé'].filter(Boolean).join(', '))}</p><a class="solid" href="#livre-${last.id}">${pct(last) === 100 ? 'Ouvrir' : last.progress ? 'Reprendre la lecture' : 'Commencer la lecture'}</a></div>` : '';
  if (view === 'livres') {
    const l = books.filter(ok).sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
    shelf.innerHTML = l.length ? `<ul class="books">${l.map(b => `<li><a href="#livre-${b.id}">${cover(b)}<strong>${esc(b.title)}</strong></a><div class="meta">${esc(LABEL[b.kind] || 'Texte')}${b.sample ? ', exemple' : ''}</div><div class="gauge" role="img" aria-label="Lu à ${pct(b)} %"><i style="width:${pct(b)}%"></i></div><button class="del" data-del="books" data-id="${b.id}" aria-label="Retirer ${esc(b.title)}">Retirer</button></li>`).join('')}</ul>`
      + (q ? '' : `<p class="formats">Formats lus : PDF, EPUB, Word (.docx), ODT, RTF, FB2, Markdown, HTML, CSV, TXT et tout autre fichier de texte. Vos livres restent dans ce navigateur, sur cet appareil : gardez vos fichiers d’origine.</p>`)
      : q ? '<div class="empty"><h2>Aucun titre ne correspond</h2><p>Essayez un autre mot.</p></div>'
      : '<div class="empty"><h2>Votre étagère est vide</h2><p>Ajoutez des PDF, EPUB, documents Word ou fichiers texte. Vous pouvez aussi les glisser ici.</p><button class="solid" data-add>Ajouter des fichiers</button></div>';
  } else {
    const l = texts.filter(ok).sort((a, b) => b.updated - a.updated);
    const peek = h => new DOMParser().parseFromString(h.slice(0, 1500).replace(/<\/(p|h\d|li|blockquote|div)>/g, '$& '), 'text/html').body.textContent.trim().slice(0, 160);
    shelf.innerHTML = l.length ? `<ul class="list">${l.map(t => `<li><a href="#texte-${esc(t.id)}"><strong>${esc(t.title || 'Sans titre')}</strong><p>${esc(peek(t.html))}</p><span class="meta">Modifié le ${when(t.updated)}</span></a><button class="del" data-del="texts" data-id="${esc(t.id)}" aria-label="Supprimer ${esc(t.title || 'Sans titre')}">Supprimer</button></li>`).join('')}</ul>`
      : `<div class="empty"><h2>${q ? 'Aucun texte ne correspond' : 'Vous n’avez encore rien écrit'}</h2><p>${q ? 'Essayez un autre mot.' : 'Commencez une page blanche, ou ouvrez un livre et prenez des notes à côté.'}</p>${q ? '' : '<button class="solid" data-write>Écrire un texte</button>'}</div>`;
  }
}

// ---- ajout ----
async function add(list) {
  const files = [...list], bad = [];
  let done = 0;
  for (const [i, f] of files.entries()) {
    toast(files.length > 1 ? `Ajout ${i + 1} sur ${files.length}…` : 'Ajout en cours…', '', null, 0);
    try {
      const buf = await f.arrayBuffer(), m = await describe(f.name, buf), id = S.uid();
      try { await S.put('files', { id, buf }); await S.put('books', { id, ...m, name: f.name, added: Date.now() }); }
      catch { await S.del('files', id).catch(() => {}); throw new Error('n’a pas été ajouté : l’espace de stockage du navigateur est plein'); }
      done++;
    } catch (e) { console.warn(e); bad.push(`« ${f.name} » ${/^(est|n’|ne) ?/.test(e.message) ? e.message : 'n’a pas pu être lu'}.`); }
    library();
  }
  view = 'livres';
  if (bad.length) toast(bad.slice(0, 3).join(' ') + (bad.length > 3 ? ` Et ${bad.length - 3} autres.` : ''), '', null, 12000);
  else if (!S.durable) toast('Ce navigateur bloque le stockage : vos livres disparaîtront à la fermeture.', '', null, 12000);
  else if (done) toast(done > 1 ? `${done} documents ajoutés.` : 'Document ajouté.');
  if (/^#(livre|texte)-|^#textes/.test(location.hash)) location.hash = 'livres'; else library();
}
$('add').onclick = () => $('files').click();
$('files').onchange = e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) add(l); };
let depth = 0;
const isFile = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (isFile(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (isFile(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => isFile(e) && e.preventDefault());
addEventListener('drop', e => { if (!isFile(e)) return; e.preventDefault(); depth = 0; $('drop').hidden = true; add(e.dataTransfer.files); });

// ---- actions ----
const write = () => { location.hash = 'texte-' + S.uid(); };
$('write').onclick = write;
$('filter').oninput = library;
$('shelf').onclick = e => {
  if (e.target.closest('[data-add]')) return $('files').click();
  if (e.target.closest('[data-write]')) return write();
  const b = e.target.closest('[data-del]');
  if (!b) return;
  const { id, del } = b.dataset;
  hidden.add(id); library();
  const t = setTimeout(async () => {
    if (del === 'texts') await S.removeText(id); else { await S.del('books', id); await S.del('files', id); }
    hidden.delete(id);
  }, 7000);
  toast(del === 'texts' ? 'Texte supprimé.' : 'Document retiré.', 'Annuler', () => { clearTimeout(t); hidden.delete(id); library(); }, 6500);
};
S.onTexts(() => { if (!$('library').hidden && view === 'textes') library(); });

// ---- pages ----
async function route() {
  const [, kind, id] = location.hash.match(/^#(livre|texte)-([\w-]+)$/) || [];
  hideToast();
  await closeBook(); await closeText();
  $('library').hidden = !!kind; $('writer').hidden = kind !== 'texte';
  if (kind === 'livre') return openBook(id);
  if (kind === 'texte') {
    const t = await S.get('texts', id) || { id, title: '', html: '' };
    await openText(t, $('writer'), () => { location.hash = 'textes'; });
    if (!t.updated) $('ed-title').focus();
    return;
  }
  view = location.hash === '#textes' ? 'textes' : 'livres';
  library();
}
let chain = Promise.resolve();
const go = () => { chain = chain.then(route).catch(e => console.error(e)); };
addEventListener('hashchange', go);

// Exemple au premier lancement : trois fables de La Fontaine (domaine public).
const FABLES = `La Cigale et la Fourmi|La Cigale, ayant chanté/Tout l'été,/Se trouva fort dépourvue/Quand la bise fut venue./Pas un seul petit morceau/De mouche ou de vermisseau./Elle alla crier famine/Chez la Fourmi sa voisine,/La priant de lui prêter/Quelque grain pour subsister/Jusqu'à la saison nouvelle./« Je vous paierai, lui dit-elle,/Avant l'août, foi d'animal,/Intérêt et principal. »/La Fourmi n'est pas prêteuse ;/C'est là son moindre défaut./« Que faisiez-vous au temps chaud ?/Dit-elle à cette emprunteuse./— Nuit et jour à tout venant/Je chantais, ne vous déplaise./— Vous chantiez ? j'en suis fort aise :/Eh bien ! dansez maintenant. »
Le Corbeau et le Renard|Maître Corbeau, sur un arbre perché,/Tenait en son bec un fromage./Maître Renard, par l'odeur alléché,/Lui tint à peu près ce langage :/« Hé ! bonjour, Monsieur du Corbeau./Que vous êtes joli ! que vous me semblez beau !/Sans mentir, si votre ramage/Se rapporte à votre plumage,/Vous êtes le Phénix des hôtes de ces bois. »/À ces mots le Corbeau ne se sent pas de joie ;/Et pour montrer sa belle voix,/Il ouvre un large bec, laisse tomber sa proie./Le Renard s'en saisit, et dit : « Mon bon Monsieur,/Apprenez que tout flatteur/Vit aux dépens de celui qui l'écoute :/Cette leçon vaut bien un fromage, sans doute. »/Le Corbeau, honteux et confus,/Jura, mais un peu tard, qu'on ne l'y prendrait plus.
La Grenouille qui se veut faire aussi grosse que le Bœuf|Une Grenouille vit un Bœuf/Qui lui sembla de belle taille./Elle, qui n'était pas grosse en tout comme un œuf,/Envieuse, s'étend, et s'enfle, et se travaille,/Pour égaler l'animal en grosseur,/Disant : « Regardez bien, ma sœur ;/Est-ce assez ? dites-moi ; n'y suis-je point encore ?/— Nenni. — M'y voici donc ? — Point du tout. — M'y voilà ?/— Vous n'en approchez point. » La chétive pécore/S'enfla si bien qu'elle creva./Le monde est plein de gens qui ne sont pas plus sages :/Tout bourgeois veut bâtir comme les grands seigneurs,/Tout petit prince a des ambassadeurs,/Tout marquis veut avoir des pages.`;
if (!S.pref.get('accueil', false)) {
  S.pref.set('accueil', true);
  if (!(await S.all('books')).length) {
    const md = FABLES.split('\n').map(f => { const [t, v] = f.split('|'); return `## ${t}\n\n${v.split('/').join('  \n')}\n`; }).join('\n');
    await S.put('files', { id: 'fables', buf: new TextEncoder().encode(md).buffer });
    await S.put('books', { id: 'fables', kind: 'md', title: 'Trois fables', author: 'Jean de La Fontaine', cover: '', name: 'fables.md', added: Date.now(), sample: true });
  }
}
go();
S.initCloud();
