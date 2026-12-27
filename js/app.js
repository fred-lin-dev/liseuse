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
// ---- classement : état de lecture, favoris, collections ----
const STATES = { lire: 'À lire', encours: 'En cours', lu: 'Lu' };
const stateOf = b => b.status || (b.progress >= .995 ? 'lu' : b.opened ? 'encours' : 'lire');
const cols = () => S.pref.get('collections', []);
const setCols = l => S.pref.set('collections', l.sort((a, b) => a.name.localeCompare(b.name, 'fr')));
const TESTS = { tous: () => true, encours: b => stateOf(b) === 'encours', lire: b => stateOf(b) === 'lire', lu: b => stateOf(b) === 'lu', favoris: b => b.fav };
const NAMES = { tous: 'Tous', encours: 'En cours', lire: 'À lire', lu: 'Lus', favoris: 'Favoris' };
let filter = S.pref.get('filtre', 'tous');
const colOf = f => cols().find(c => 'c-' + c.id === f);
const inFilter = f => TESTS[f] || (b => b.cols?.includes(f.slice(2)));
const setFilter = f => { filter = f; S.pref.set('filtre', f); };
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.500 9.700l5.900-.8z"/></svg>';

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
  const mine = books.filter(b => !hidden.has(b.id)).sort((a, b) => (b.opened || 0) - (a.opened || 0) || b.added - a.added);
  const last = mine.find(b => stateOf(b) !== 'lu') || mine[0];
  if (!TESTS[filter] && !colOf(filter)) setFilter('tous');
  const focus = document.activeElement?.dataset?.key;
  chips(mine);
  $('resume').innerHTML = last ? `${cover(last)}<div class="txtcol"><h2>${esc(last.title)}</h2><p>${esc([last.author, stateOf(last) === 'lu' ? 'terminé' : last.progress ? `lu à ${pct(last)} %` : 'pas encore commencé'].filter(Boolean).join(', '))}</p><a class="solid" href="#livre-${last.id}">${stateOf(last) === 'lu' ? 'Ouvrir' : last.progress ? 'Reprendre la lecture' : 'Commencer la lecture'}</a></div>` : '';
  if (view === 'livres') {
    const l = books.filter(b => ok(b) && inFilter(filter)(b)).sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
    shelf.innerHTML = l.length ? `<ul class="books">${l.map(b => `<li><a href="#livre-${b.id}">${cover(b)}<strong>${esc(b.title)}</strong></a><div class="meta">${esc(LABEL[b.kind] || 'Texte')}, ${STATES[stateOf(b)].toLowerCase()}${b.sample ? ' (exemple)' : ''}</div><div class="gauge" role="img" aria-label="Lu à ${pct(b)} %"><i style="width:${pct(b)}%"></i></div><button class="star" data-fav="${b.id}" data-key="f${b.id}" aria-pressed="${!!b.fav}" aria-label="Favori : ${esc(b.title)}">${STAR}</button><button class="more" data-more="${b.id}" data-key="m${b.id}" aria-label="Classer ${esc(b.title)}">Classer</button></li>`).join('')}</ul>`
      + (q || filter !== 'tous' ? '' : `<p class="formats">Formats lus : PDF, EPUB, Word (.docx), ODT, RTF, FB2, Markdown, HTML, CSV, TXT et tout autre fichier de texte. Vos livres restent dans ce navigateur, sur cet appareil : gardez vos fichiers d’origine.</p>`)
      : q ? '<div class="empty"><h2>Aucun titre ne correspond</h2><p>Essayez un autre mot.</p></div>'
      : mine.length ? `<div class="empty"><h2>${{ encours: 'Aucune lecture en cours', lire: 'Rien à lire pour l’instant', lu: 'Aucun livre terminé', favoris: 'Aucun favori' }[filter] || 'Cette collection est vide'}</h2><p>${{ favoris: 'Touchez l’étoile sur la couverture d’un livre pour le retrouver ici.' }[filter] || (colOf(filter) ? 'Choisissez les livres à y mettre.' : 'Pour changer l’état d’un livre, touchez « Classer » sous sa couverture.')}</p>${colOf(filter) ? '<button class="solid" data-editcol>Choisir des livres</button>' : ''}</div>`
      : '<div class="empty"><h2>Votre étagère est vide</h2><p>Ajoutez des PDF, EPUB, documents Word ou fichiers texte. Vous pouvez aussi les glisser ici.</p><button class="solid" data-add>Ajouter des fichiers</button></div>';
    if (focus) shelf.querySelector(`[data-key="${focus}"]`)?.focus({ preventScroll: true });
  } else {
    const l = texts.filter(ok).sort((a, b) => b.updated - a.updated);
    const peek = h => new DOMParser().parseFromString(h.slice(0, 1500).replace(/<\/(p|h\d|li|blockquote|div)>/g, '$& '), 'text/html').body.textContent.trim().slice(0, 160);
    shelf.innerHTML = l.length ? `<ul class="list">${l.map(t => `<li><a href="#texte-${esc(t.id)}"><strong>${esc(t.title || 'Sans titre')}</strong><p>${esc(peek(t.html))}</p><span class="meta">Modifié le ${when(t.updated)}</span></a><button class="del" data-del="texts" data-id="${esc(t.id)}" aria-label="Supprimer ${esc(t.title || 'Sans titre')}">Supprimer</button></li>`).join('')}</ul>`
      : `<div class="empty"><h2>${q ? 'Aucun texte ne correspond' : 'Vous n’avez encore rien écrit'}</h2><p>${q ? 'Essayez un autre mot.' : 'Commencez une page blanche, ou ouvrez un livre et prenez des notes à côté.'}</p>${q ? '' : '<button class="solid" data-write>Écrire un texte</button>'}</div>`;
  }
}

function chips(books) {
  const box = $('chips'), n = f => books.filter(inFilter(f)).length;
  box.hidden = view !== 'livres' || !books.length;
  const chip = (f, name) => `<button data-f="${esc(f)}" aria-pressed="${f === filter}">${esc(name)} <span>${n(f)}</span></button>`;
  box.innerHTML = `<div class="chips">${Object.entries(NAMES).map(([f, t]) => chip(f, t)).join('')}${cols().map(c => chip('c-' + c.id, c.name)).join('')}<button data-newcol class="new">+ Collection</button></div>`
    + (colOf(filter) ? `<div class="colbar"><h2>${esc(colOf(filter).name)}</h2><button class="del" data-editcol>Modifier la collection</button></div>` : '');
}
$('chips').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.f) {
    const x = $('chips').querySelector('.chips').scrollLeft;
    setFilter(b.dataset.f);
    library().then(() => { const r = $('chips').querySelector('.chips'); r.scrollLeft = x; r.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true }); });
  } else editCol('newcol' in b.dataset ? null : colOf(filter));
};

const sheet = $('sheet');
sheet.addEventListener('click', e => { // toucher à côté ferme
  const r = sheet.getBoundingClientRect();
  if (e.target.closest('[data-x]') || (e.target === sheet && e.detail && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom))) sheet.close();
});
const top = t => `<div class="sh"><h2>${esc(t)}</h2><button type="button" class="ic" data-x aria-label="Fermer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
const tick = (name, value, label, on) => `<label class="tick"><input type="checkbox" name="${name}" value="${esc(value)}"${on ? ' checked' : ''}><span>${esc(label)}</span></label>`;
async function change(id, fn) { const b = await S.get('books', id); if (!b) return; fn(b); await S.put('books', b); await library(); return b; }
function newCol(name) {
  const same = cols().find(c => c.name.toLowerCase() === name.toLowerCase());
  if (same) return same;
  const c = { id: S.uid(), name };
  setCols([...cols(), c]);
  return c;
}

// Fiche d'un livre : chaque choix est enregistré tout de suite.
async function classify(id) {
  const b = await S.get('books', id);
  if (!b) return;
  const draw = b => {
    sheet.innerHTML = `${top(b.title)}<div class="seg full" role="group" aria-label="État de lecture">${Object.entries(STATES).map(([k, t]) => `<button type="button" data-st="${k}" aria-pressed="${stateOf(b) === k}">${t}</button>`).join('')}</div>
      ${tick('fav', '1', 'Favori', b.fav)}<h3>Collections</h3>${cols().map(c => tick('col', c.id, c.name, b.cols?.includes(c.id))).join('')}
      <form class="newcol"><input id="col-in" maxlength="60" placeholder="Nouvelle collection" aria-label="Nom de la nouvelle collection" autocomplete="off"><button class="line">Créer</button></form>
      <button type="button" class="del" data-rm>Retirer ce livre de la liseuse</button>`;
  };
  draw(b);
  sheet.onchange = async e => {
    const t = e.target;
    if (t.name === 'fav') await change(id, b => { b.fav = t.checked; });
    if (t.name === 'col') await change(id, b => { b.cols = (b.cols || []).filter(c => c !== t.value).concat(t.checked ? t.value : []); });
  };
  sheet.onsubmit = async e => {
    e.preventDefault();
    const name = $('col-in').value.trim();
    if (!name) return $('col-in').focus();
    const c = newCol(name);
    draw(await change(id, b => { b.cols = [...new Set([...(b.cols || []), c.id])]; }));
  };
  sheet.onclick = async e => {
    const st = e.target.closest('[data-st]')?.dataset.st;
    if (st) { await change(id, b => { b.status = st; }); sheet.querySelectorAll('[data-st]').forEach(x => x.setAttribute('aria-pressed', x.dataset.st === st)); }
    if (e.target.closest('[data-rm]')) { sheet.close(); remove('books', id); }
  };
  sheet.showModal();
}

// Création ou modification d'une collection : son nom et ses livres.
async function editCol(c) {
  const books = (await S.all('books')).filter(b => !hidden.has(b.id)).sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  sheet.innerHTML = `${top(c ? 'Modifier la collection' : 'Nouvelle collection')}<form><input id="col-name" maxlength="60" placeholder="Nom, par exemple Romans" aria-label="Nom de la collection" autocomplete="off" value="${esc(c?.name || '')}"><h3>Livres</h3><div class="picks">${books.map(b => tick('pick', b.id, b.title, c && b.cols?.includes(c.id))).join('')}</div><div class="acts">${c ? '<button type="button" class="del" data-delcol>Supprimer la collection</button>' : ''}<button class="solid">${c ? 'Enregistrer' : 'Créer'}</button></div></form>`;
  sheet.onchange = null;
  sheet.onsubmit = async e => {
    e.preventDefault();
    const name = $('col-name').value.trim();
    if (!name) return $('col-name').focus();
    const picks = new Set([...sheet.querySelectorAll('[name=pick]:checked')].map(i => i.value));
    const fresh = !c && !cols().some(x => x.name.toLowerCase() === name.toLowerCase());
    if (c) setCols(cols().map(x => x.id === c.id ? { ...x, name } : x));
    const { id } = c || newCol(name);
    for (const { id: bid } of books) {
      const b = await S.get('books', bid);
      if (!b) continue;
      const on = picks.has(bid), was = !!b.cols?.includes(id);
      if (on === was || (!on && !c && !fresh)) continue; // nom déjà pris : on complète la collection existante
      b.cols = (b.cols || []).filter(x => x !== id).concat(on ? id : []);
      await S.put('books', b);
    }
    sheet.close(); setFilter('c-' + id); library();
  };
  sheet.onclick = e => {
    if (!e.target.closest('[data-delcol]')) return;
    sheet.close();
    setCols(cols().filter(x => x.id !== c.id)); setFilter('tous'); library();
    toast('Collection supprimée. Vos livres sont toujours là.', 'Annuler', () => { setCols([...cols(), c]); setFilter('c-' + c.id); library(); });
  };
  sheet.showModal();
  if (c || !matchMedia('(pointer:fine)').matches) sheet.querySelector('[data-x]').focus(); else $('col-name').focus();
}

// ---- ajout ----
async function add(list) {
  const files = [...list], bad = [];
  let done = 0;
  for (const [i, f] of files.entries()) {
    toast(files.length > 1 ? `Ajout ${i + 1} sur ${files.length}…` : 'Ajout en cours…', '', null, 0);
    try {
      const buf = await f.arrayBuffer(), m = await describe(f.name, buf), id = S.uid();
      try { await S.put('files', { id, buf }); await S.put('books', { id, ...m, name: f.name, added: Date.now(), cols: colOf(filter) ? [colOf(filter).id] : [] }); }
      catch { await S.del('files', id).catch(() => {}); throw new Error('n’a pas été ajouté : l’espace de stockage du navigateur est plein'); }
      done++;
    } catch (e) { console.warn(e); bad.push(`« ${f.name} » ${/^(est|n’|ne) ?/.test(e.message) ? e.message : 'n’a pas pu être lu'}.`); }
    library();
  }
  view = 'livres';
  if (!colOf(filter)) setFilter('tous');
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
  if (e.target.closest('[data-editcol]')) return editCol(colOf(filter));
  const b = e.target.closest('[data-del],[data-fav],[data-more]');
  if (!b) return;
  if (b.dataset.fav) return change(b.dataset.fav, x => { x.fav = !x.fav; });
  if (b.dataset.more) return classify(b.dataset.more);
  remove(b.dataset.del, b.dataset.id);
};
function remove(del, id) {
  hidden.add(id); library();
  const t = setTimeout(async () => {
    if (del === 'texts') await S.removeText(id); else { await S.del('books', id); await S.del('files', id); }
    hidden.delete(id);
  }, 7000);
  toast(del === 'texts' ? 'Texte supprimé.' : 'Document retiré.', 'Annuler', () => { clearTimeout(t); hidden.delete(id); library(); }, 6500);
}
S.onTexts(() => { if (!$('library').hidden && view === 'textes') library(); });

// ---- pages ----
async function route() {
  const [, kind, id] = location.hash.match(/^#(livre|texte)-([\w-]+)$/) || [];
  hideToast();
  await closeBook(); await closeText();
  if (sheet.open) sheet.close();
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
