const el = document.getElementById('toast');
let t = 0;
export function toast(msg, action, fn, ms = 6000) {
  clearTimeout(t);
  el.replaceChildren(Object.assign(document.createElement('span'), { textContent: msg }));
  if (action) { const b = document.createElement('button'); b.textContent = action; b.onclick = () => { el.hidden = true; fn(); }; el.append(b); }
  el.hidden = false;
  if (ms) t = setTimeout(() => { el.hidden = true; }, ms);
}
export const hideToast = () => { clearTimeout(t); el.hidden = true; };
const dlg = document.getElementById('ask'), inp = document.getElementById('ask-in');
export const askPass = wrong => new Promise(res => {
  document.getElementById('ask-text').textContent = wrong ? 'Mot de passe incorrect. Réessayez :' : 'Ce PDF est protégé. Entrez son mot de passe :';
  inp.value = ''; dlg.returnValue = '';
  dlg.onclose = () => { const v = inp.value; inp.value = ''; res(dlg.returnValue === 'ok' ? v : null); };
  dlg.showModal(); inp.focus();
});
inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); dlg.close('ok'); } });
