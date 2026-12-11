// Menu « clic droit » (ordinateur) et « appui long » (écran tactile), pour le Studio et l'appli.
// Inspiré de Linear, Notion et des règles d'Apple : actions les plus utiles en haut, petits groupes
// séparés, « Supprimer » toujours en bas et en rouge, raccourci clavier affiché à droite.
// Clavier : flèches pour se déplacer, Entrée pour choisir, Échap pour fermer.
// Maj + clic droit garde le menu habituel du navigateur (copier, inspecter…).

import { icone } from './icones.js';
import { vibrer } from './premium.js';

let ouvert = null; // { el, avant, fermer }

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// items : [{ texte, ico, action, raccourci, danger, coche }, '-', …]. Les items null ou false sont ignorés.
export function ouvrirMenu(x, y, items, { titre = '', sous = '' } = {}) {
  fermerMenu(false);
  const liste = items.filter(Boolean);
  // Pas deux séparateurs de suite, ni au début, ni à la fin.
  const propre = liste.filter((it, k) => it !== '-' || (k > 0 && liste[k - 1] !== '-' && k < liste.length - 1));
  if (!propre.some((it) => it !== '-')) return;
  const avant = document.activeElement;
  const el = document.createElement('div');
  el.className = 'menu-ctx';
  el.setAttribute('role', 'menu');
  el.innerHTML = `
    ${titre ? `<div class="menu-ctx-titre"><b>${esc(titre)}</b>${sous ? `<small>${esc(sous)}</small>` : ''}</div>` : ''}
    ${propre.map((it, k) => (it === '-' ? '<div class="menu-ctx-sep" role="separator"></div>' : `
      <button type="button" role="menuitem" class="menu-ctx-item ${it.danger ? 'danger' : ''}" data-k="${k}" ${it.desactive ? 'disabled' : ''}>
        <span class="menu-ctx-ico">${it.coche ? icone('check', { taille: 15 }) : it.ico ? icone(it.ico, { taille: 15 }) : ''}</span>
        <span class="menu-ctx-texte">${esc(it.texte)}</span>
        ${it.raccourci ? `<kbd>${esc(it.raccourci)}</kbd>` : ''}
      </button>`)).join('')}`;
  document.body.appendChild(el);

  // Position : à côté du pointeur, jamais hors de l'écran (on retourne le menu s'il le faut).
  const r = el.getBoundingClientRect();
  const marge = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let gauche = x + 2;
  let haut = y + 2;
  if (gauche + r.width > vw - marge) gauche = Math.max(marge, x - r.width - 2);
  if (haut + r.height > vh - marge) haut = Math.max(marge, Math.min(y - r.height - 2, vh - r.height - marge));
  el.style.left = `${gauche}px`;
  el.style.top = `${haut}px`;
  el.style.transformOrigin = `${x - gauche}px ${y - haut}px`;
  requestAnimationFrame(() => el.classList.add('visible'));

  const boutons = [...el.querySelectorAll('.menu-ctx-item:not([disabled])')];
  const fermer = (rendreFocus = true) => {
    if (ouvert?.el !== el) return;
    ouvert = null;
    el.classList.remove('visible');
    el.classList.add('sortie');
    setTimeout(() => el.remove(), 120);
    document.removeEventListener('pointerdown', dehors, true);
    document.removeEventListener('keydown', clavier, true);
    window.removeEventListener('blur', fermerSimple);
    window.removeEventListener('resize', fermerSimple);
    document.removeEventListener('scroll', fermerSimple, true);
    if (rendreFocus && avant && document.contains(avant)) try { avant.focus({ preventScroll: true }); } catch (_) { /* rien */ }
  };
  const fermerSimple = () => fermer();
  const dehors = (ev) => { if (!el.contains(ev.target)) fermer(false); };
  const clavier = (ev) => {
    const i = boutons.indexOf(document.activeElement);
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fermer(); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); boutons[(i + 1) % boutons.length]?.focus(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); boutons[(i - 1 + boutons.length) % boutons.length]?.focus(); }
    else if (ev.key === 'Home') { ev.preventDefault(); boutons[0]?.focus(); }
    else if (ev.key === 'End') { ev.preventDefault(); boutons[boutons.length - 1]?.focus(); }
    else if (ev.key === 'Tab') { ev.preventDefault(); boutons[(i + (ev.shiftKey ? -1 : 1) + boutons.length) % boutons.length]?.focus(); }
  };
  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('.menu-ctx-item');
    if (!b || b.disabled) return;
    const it = propre[+b.dataset.k];
    fermer(false);
    try { const r2 = it.action?.(); if (r2?.catch) r2.catch(() => {}); } catch (_) { /* rien */ }
  });
  el.addEventListener('contextmenu', (ev) => ev.preventDefault());
  el.addEventListener('pointermove', (ev) => { const b = ev.target.closest('.menu-ctx-item:not([disabled])'); if (b && document.activeElement !== b) b.focus({ preventScroll: true }); });
  ouvert = { el, fermer };
  setTimeout(() => {
    document.addEventListener('pointerdown', dehors, true);
    document.addEventListener('keydown', clavier, true);
    window.addEventListener('blur', fermerSimple);
    window.addEventListener('resize', fermerSimple);
    document.addEventListener('scroll', fermerSimple, true);
  }, 0);
  // Au clavier (touche Menu ou Maj+F10), le premier choix est prêt ; à la souris, rien n'est surligné.
  if (x === 0 && y === 0) boutons[0]?.focus();
  return el;
}

export function fermerMenu(rendreFocus = true) { ouvert?.fermer(rendreFocus); }
export const menuOuvert = () => !!ouvert;

// Branche un menu sur tous les éléments qui correspondent au sélecteur (même ceux ajoutés plus tard).
// fabrique(el, ev) renvoie { items, titre, sous } ou un tableau d'items (ou null : menu du navigateur).
// On peut appeler plusieurs fois sur la même racine : l'élément le plus proche du clic gagne
// (un endroit dans une journée ouvre le menu de l'endroit, pas celui de la journée).
const registres = new WeakMap();
export function brancherMenu(racine, selecteur, fabrique, { toucher = true } = {}) {
  let reg = registres.get(racine);
  if (reg) {
    // Même sélecteur rebranché (page redessinée) : la nouvelle version remplace l'ancienne.
    const k = reg.liste.findIndex(([sel]) => sel === selecteur);
    if (k >= 0) reg.liste[k] = [selecteur, fabrique]; else reg.liste.push([selecteur, fabrique]);
    if (toucher) reg.toucher = true;
    return;
  }
  reg = { liste: [[selecteur, fabrique]], toucher };
  registres.set(racine, reg);

  const trouver = (cible) => {
    for (let n = cible; n && n !== document; n = n.parentElement) {
      for (const [sel, fab] of reg.liste) if (n.matches?.(sel)) return [n, fab];
      if (n === racine) break;
    }
    return null;
  };
  const ouvrirPour = (el, fab, x, y, cible = el) => {
    const r = fab(el, cible);
    if (!r) return false;
    const conf = Array.isArray(r) ? { items: r } : r;
    el.classList.add('menu-cible');
    const m = ouvrirMenu(x, y, conf.items, conf);
    if (!m) { el.classList.remove('menu-cible'); return false; }
    const enlever = new MutationObserver(() => { if (!document.contains(m)) { el.classList.remove('menu-cible'); enlever.disconnect(); } });
    enlever.observe(document.body, { childList: true });
    return true;
  };
  racine.addEventListener('contextmenu', (ev) => {
    if (ev.shiftKey || ev.defaultPrevented) return;
    // Dans un champ texte, on garde le menu du navigateur (copier, coller…).
    if (ev.target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
    const t = trouver(ev.target);
    if (!t) return;
    // Touche « Menu » du clavier : pas de position de souris, on ouvre sous l'élément.
    let { clientX: x, clientY: y } = ev;
    const auClavier = !x && !y;
    if (auClavier) { const r = t[0].getBoundingClientRect(); x = r.left + 16; y = r.top + Math.min(r.height, 40); }
    if (ouvrirPour(t[0], t[1], x, y, ev.target)) {
      ev.preventDefault();
      if (auClavier) ouvert?.el.querySelector('.menu-ctx-item:not([disabled])')?.focus();
    }
  });
  // Le bouton « ⋯ » d'une ligne ouvre le même menu.
  racine.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-menu]');
    if (!b || !racine.contains(b)) return;
    const t = trouver(b);
    if (!t) return;
    ev.preventDefault(); ev.stopPropagation();
    if (ouvert && t[0].classList.contains('menu-cible')) { fermerMenu(); return; }
    const r = b.getBoundingClientRect();
    ouvrirPour(t[0], t[1], r.right - 4, r.bottom + 2);
  });
  // Appui long (écran tactile).
  let minuterie = null;
  let depart = null;
  let declenche = false;
  racine.addEventListener('touchstart', (ev) => {
    if (!reg.toucher || ev.menuPris || ev.touches.length > 1 || ev.target.closest('input, textarea, select, [data-menu]')) return;
    const t = trouver(ev.target);
    if (!t) return;
    ev.menuPris = true; // une racine plus haute ne lance pas un deuxième menu
    declenche = false;
    depart = { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    clearTimeout(minuterie);
    minuterie = setTimeout(() => {
      minuterie = null;
      if (ouvrirPour(t[0], t[1], depart.x, depart.y, ev.target)) { declenche = true; vibrer('moyen'); try { window.getSelection()?.removeAllRanges(); } catch (_) { /* rien */ } }
    }, 480);
  }, { passive: true });
  const annuler = () => { clearTimeout(minuterie); minuterie = null; };
  racine.addEventListener('touchmove', (ev) => {
    if (!minuterie || !depart) return;
    const t = ev.touches[0];
    if (Math.hypot(t.clientX - depart.x, t.clientY - depart.y) > 10) annuler();
  }, { passive: true });
  racine.addEventListener('touchend', (ev) => { annuler(); if (declenche && ev.cancelable) ev.preventDefault(); }, { passive: false });
  racine.addEventListener('touchcancel', annuler);
  racine.addEventListener('click', (ev) => { if (declenche) { ev.preventDefault(); ev.stopPropagation(); declenche = false; } }, true);
}

// Bouton « ⋯ » à mettre dans une ligne ou une tuile.
export const boutonMenu = (titre = 'Plus d’actions') => `<button type="button" class="btn-menu" data-menu aria-label="${esc(titre)}" title="${esc(titre)}">${icone('ellipsis', { taille: 17 })}</button>`;

// Copier du texte, avec un plan B si le navigateur refuse.
export async function copier(texte) {
  try { await navigator.clipboard.writeText(texte); return true; } catch (_) { /* plan B */ }
  try {
    const t = document.createElement('textarea');
    t.value = texte; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  } catch (_) { return false; }
}
