// Page « Qui je suis » (site/qui.html). Tout se remplit dans js/contact.js : QUI_JE_SUIS et CONTACT.
// Ce qui est vide n'apparaît tout simplement pas.

import './clavier.js';
import { icone } from './icones.js';
import { MARQUE } from './marque.js';
import { CONTACT, QUI_JE_SUIS as Q } from './contact.js';

const TXT = {
  fr: { surtitre: 'Qui je suis', cta: 'Demander mon voyage', ctaCourt: 'Commencer', appeler: 'Appeler', texto: 'Texto', accueil: 'Retour à l’accueil', confid: 'Confidentialité' },
  en: { surtitre: 'About me', cta: 'Plan my trip', ctaCourt: 'Start', appeler: 'Call', texto: 'Text', accueil: 'Back to home', confid: 'Privacy' },
};

let langue = 'fr';
try { langue = localStorage.getItem('langueSite') || (/^fr/i.test(navigator.language || 'fr') ? 'fr' : 'en'); } catch (_) { /* rien */ }
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Les deux langues l'une par-dessus l'autre : rien ne bouge quand on change de langue.
const deux = (fr, en, bloc = false) => `<span class="bi${bloc ? ' bloc' : ''}"><span lang="fr">${esc(fr)}</span><span lang="en">${esc(en || fr)}</span></span>`;
const paragraphes = (t) => String(t || '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
const chiffres = (t) => String(t || '').replace(/[^\d+]/g, '');

function remplir() {
  document.querySelectorAll('[data-t]').forEach((el) => { el.innerHTML = deux(TXT.fr[el.dataset.t], TXT.en[el.dataset.t], el.tagName === 'P'); });
  document.querySelectorAll('[data-marque]').forEach((el) => { el.textContent = MARQUE; });
  const nom = Q.nom || '';
  document.getElementById('qui-nom').textContent = nom;
  const role = document.getElementById('qui-role');
  if (Q.role) role.innerHTML = deux(Q.role, Q.roleEn); else role.remove();

  // Photo, ou les initiales en attendant.
  const cadre = document.getElementById('qui-photo');
  if (Q.photo) {
    const img = new Image();
    img.src = Q.photo; img.alt = nom; img.decoding = 'async';
    img.onerror = () => { cadre.classList.add('initiales'); cadre.textContent = initiales(nom); };
    cadre.append(img);
  } else {
    cadre.classList.add('initiales');
    cadre.textContent = initiales(nom);
  }

  const fr = paragraphes(Q.histoire);
  const en = paragraphes(Q.histoireEn);
  const histoire = document.getElementById('qui-histoire');
  if (fr.length) histoire.innerHTML = fr.map((p, i) => `<p>${deux(p, en.length ? en[i] || '' : p, true)}</p>`).join('');
  else histoire.remove();

  const lignes = [];
  if (CONTACT.cell) {
    const tel = chiffres(CONTACT.cell);
    lignes.push(`<li>${icone('phone', { taille: 18 })}<a href="tel:${esc(tel)}">${esc(CONTACT.cell)}</a><a class="qui-texto" href="sms:${esc(tel)}">${icone('message-circle', { taille: 16 })}${deux(TXT.fr.texto, TXT.en.texto)}</a></li>`);
  }
  if (CONTACT.courriel) lignes.push(`<li>${icone('mail', { taille: 18 })}<a href="mailto:${esc(CONTACT.courriel)}">${esc(CONTACT.courriel)}</a></li>`);
  const contact = document.getElementById('qui-contact');
  if (lignes.length) contact.innerHTML = lignes.join(''); else contact.remove();
}

const initiales = (nom) => nom.split(/[\s-]+/).filter(Boolean).map((m) => m[0]).slice(0, 2).join('').toUpperCase();

function afficher() {
  document.documentElement.lang = langue;
  document.title = `${TXT[langue].surtitre} · ${MARQUE}`;
  document.querySelectorAll('[data-demande]').forEach((el) => { el.href = `../demande.html?lang=${langue}`; });
  document.querySelectorAll('[data-langue]').forEach((b) => { b.classList.toggle('choisi', b.dataset.langue === langue); b.setAttribute('aria-pressed', b.dataset.langue === langue); });
}

remplir();
document.querySelectorAll('[data-ico]').forEach((el) => {
  const marque = el.classList.contains('marque-ico');
  el.innerHTML = icone(el.dataset.ico, { taille: marque ? 17 : 18, epaisseur: marque ? 2.2 : 2 });
});
document.querySelectorAll('[data-langue]').forEach((b) => {
  b.onclick = () => { langue = b.dataset.langue; try { localStorage.setItem('langueSite', langue); } catch (_) { /* rien */ } afficher(); };
});
afficher();
