# Ma liseuse

Application web installable pour lire ses PDF, EPUB, Word (.docx), ODT, RTF, FB2, Markdown, HTML, CSV et fichiers texte, et pour écrire, même sans connexion.

Les livres et les textes restent dans le navigateur de l'appareil. Rien n'est envoyé dans ce dépôt ni ailleurs.

## Installer

Ouvrir l'adresse du site une fois avec du réseau, attendre le message « Prête », puis :

- iPhone : Safari, Partager, « Sur l'écran d'accueil »
- Android : Chrome, menu ⋮, « Installer l'application »

Ajouter ensuite les livres depuis l'application installée.

## Modifier

Pas d'étape de compilation. Après chaque changement d'un fichier, changer `VERSION` en haut de `sw.js` (et la liste `FILES` si un fichier est ajouté ou retiré), sinon les appareils gardent l'ancienne version.

## Composants tiers

Dans `vendor/` : PDF.js 4.10.38, JSZip 3.10.1, DOMPurify 3.5.0, marked 15.0.12, mammoth 1.9.0. Dans `fonts/` : Literata et Instrument Sans (licence SIL OFL).
