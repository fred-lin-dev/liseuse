// Installe la copie hors ligne de l'application.
import { toast } from './ui.js';
if ('serviceWorker' in navigator) {
  const first = !navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => { if (first) toast('Prête : la liseuse fonctionne maintenant sans connexion.'); })
    .catch(e => { console.warn(e); if (first) toast('La copie hors ligne n’a pas pu être préparée. Rechargez la page avec une bonne connexion.', '', null, 12000); });
}
