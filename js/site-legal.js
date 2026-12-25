// Page « Politique de confidentialité » (site/confidentialite.html).
// Le texte est écrit dans la page, en français et en anglais ; ce fichier ne fait que choisir la langue
// et remplir le nom de la marque, la personne responsable et la façon de nous joindre.

import './clavier.js';
import { icone } from './icones.js';
import { MARQUE } from './marque.js';
import { CONTACT, QUI_JE_SUIS } from './contact.js';

const RESPONSABLE = QUI_JE_SUIS.nom || 'Raphaël St-Laurent';
const JOINDRE = {
  fr: CONTACT.courriel
    ? `Pour toute question sur vos renseignements : ${CONTACT.courriel}.`
    : 'Pour toute question sur vos renseignements, répondez simplement à notre message, ou écrivez-nous dans le champ « Précisions » du formulaire de demande.',
  en: CONTACT.courriel
    ? `For any question about your information: ${CONTACT.courriel}.`
    : 'For any question about your information, simply reply to our message, or write to us in the “Additional details” field of the request form.',
};
const ACCUEIL = { fr: 'Retour à l’accueil', en: 'Back to home' };
const TITRE = { fr: 'Politique de confidentialité', en: 'Privacy policy' };

let langue = 'fr';
try {
  const q = new URLSearchParams(location.search).get('lang');
  langue = q === 'en' || q === 'fr' ? q : localStorage.getItem('langueSite') || (/^fr/i.test(navigator.language || 'fr') ? 'fr' : 'en');
} catch (_) { /* rien */ }

document.querySelectorAll('[data-marque]').forEach((el) => { el.textContent = MARQUE; });
document.querySelectorAll('[data-responsable]').forEach((el) => { el.textContent = RESPONSABLE; });
document.querySelectorAll('[data-joindre-fr]').forEach((el) => { el.textContent = JOINDRE.fr; });
document.querySelectorAll('[data-joindre-en]').forEach((el) => { el.textContent = JOINDRE.en; });
document.querySelectorAll('[data-ico]').forEach((el) => { el.innerHTML = icone(el.dataset.ico, { taille: 17, epaisseur: 2.2 }); });

function afficher() {
  document.documentElement.lang = langue;
  document.title = `${TITRE[langue]} · ${MARQUE}`;
  document.querySelectorAll('[data-accueil]').forEach((el) => { el.textContent = ACCUEIL[langue]; });
  document.querySelectorAll('[data-langue]').forEach((b) => { b.classList.toggle('choisi', b.dataset.langue === langue); b.setAttribute('aria-pressed', b.dataset.langue === langue); });
}
document.querySelectorAll('[data-langue]').forEach((b) => {
  b.onclick = () => { langue = b.dataset.langue; try { localStorage.setItem('langueSite', langue); } catch (_) { /* rien */ } afficher(); };
});
afficher();
