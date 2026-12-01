// Recherche rapide (Ctrl+K), comme Linear ou Superhuman : on tape quelques lettres et on va
// n'importe où (un client, un voyage, une page) ou on lance une action. Flèches + Entrée, Échap ferme.

import { icone } from './icones.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const simple = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

let ouverte = null;
export const paletteOuverte = () => !!ouverte;
export function fermerPalette() { ouverte?.(); }

// entrees() : [{ groupe, titre, sous, ico, action, mots, raccourci, vide }] ; « vide » = montré sans rien taper.
export function ouvrirPalette(entrees, { placeholder = 'Chercher un client, un voyage, une page…' } = {}) {
  if (ouverte) { fermerPalette(); return; }
  const avant = document.activeElement;
  const toutes = entrees();
  const fond = document.createElement('div');
  fond.className = 'palette-fond';
  fond.innerHTML = `
    <div class="palette" role="dialog" aria-modal="true" aria-label="Recherche rapide">
      <label class="palette-champ">${icone('search', { taille: 18 })}<input type="text" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false" aria-label="Rechercher"><kbd>Échap</kbd></label>
      <ul class="palette-liste" role="listbox"></ul>
      <div class="palette-pied"><span><kbd>↑</kbd> <kbd>↓</kbd> se déplacer</span><span><kbd>Entrée</kbd> ouvrir</span><span><kbd>Ctrl</kbd> <kbd>K</kbd> ouvrir ou fermer</span></div>
    </div>`;
  document.body.appendChild(fond);
  const champ = fond.querySelector('input');
  const liste = fond.querySelector('.palette-liste');
  let resultats = [];
  let actif = 0;

  const filtrer = (q) => {
    const mots = simple(q).split(/\s+/).filter(Boolean);
    if (!mots.length) return toutes.filter((e) => e.vide);
    return toutes.map((e) => {
      const titre = simple(e.titre);
      const tout = `${titre} ${simple(e.sous)} ${simple(e.mots)}`;
      if (!mots.every((m) => tout.includes(m))) return null;
      const score = (titre.startsWith(mots[0]) ? 30 : 0) + (titre.split(/\s+/).some((w) => w.startsWith(mots[0])) ? 15 : 0) + (titre.includes(mots[0]) ? 5 : 0) + (e.poids || 0);
      return { e, score };
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 40).map((x) => x.e);
  };
  const dessiner = () => {
    resultats = filtrer(champ.value);
    actif = Math.min(actif, Math.max(0, resultats.length - 1));
    let groupe = null;
    liste.innerHTML = resultats.map((e, k) => {
      const tete = e.groupe !== groupe ? `<li class="palette-groupe" role="presentation">${esc(e.groupe)}</li>` : '';
      groupe = e.groupe;
      return `${tete}<li class="palette-item ${k === actif ? 'actif' : ''}" role="option" data-k="${k}" aria-selected="${k === actif}">
        <span class="ico">${icone(e.ico || 'arrow-right', { taille: 15 })}</span>
        <span class="txt"><b>${esc(e.titre)}</b>${e.sous ? `<small>${esc(e.sous)}</small>` : ''}</span>
        ${e.raccourci ? `<kbd>${esc(e.raccourci)}</kbd>` : ''}
      </li>`;
    }).join('') || `<li class="palette-vide">Rien trouvé pour « ${esc(champ.value)} »</li>`;
  };
  const surligner = () => {
    liste.querySelectorAll('.palette-item').forEach((li) => { const on = +li.dataset.k === actif; li.classList.toggle('actif', on); li.setAttribute('aria-selected', on); if (on) li.scrollIntoView({ block: 'nearest' }); });
  };
  const fermer = (rendreFocus = true) => {
    if (!fond.isConnected) return;
    fond.remove();
    ouverte = null;
    document.removeEventListener('keydown', clavier, true);
    if (rendreFocus && avant && document.contains(avant)) try { avant.focus({ preventScroll: true }); } catch (_) { /* rien */ }
  };
  const choisir = (k) => { const e = resultats[k]; if (!e) return; fermer(false); setTimeout(() => e.action(), 0); };
  const clavier = (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fermer(); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); actif = (actif + 1) % Math.max(1, resultats.length); surligner(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); actif = (actif - 1 + resultats.length) % Math.max(1, resultats.length); surligner(); }
    else if (ev.key === 'Enter') { ev.preventDefault(); choisir(actif); }
  };
  champ.addEventListener('input', () => { actif = 0; dessiner(); });
  liste.addEventListener('pointermove', (ev) => { const li = ev.target.closest('.palette-item'); if (li && +li.dataset.k !== actif) { actif = +li.dataset.k; surligner(); } });
  liste.addEventListener('click', (ev) => { const li = ev.target.closest('.palette-item'); if (li) choisir(+li.dataset.k); });
  fond.addEventListener('pointerdown', (ev) => { if (ev.target === fond) fermer(); });
  document.addEventListener('keydown', clavier, true);
  ouverte = fermer;
  dessiner();
  champ.focus();
}
