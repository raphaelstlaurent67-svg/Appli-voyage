// Les petits détails « premium », partagés par toutes les applis (téléphone, Studio, formulaire, page client).
// 1. Toujours savoir ce qui vient de se passer (message + Annuler).  2. Du mouvement.  3. Des vibrations dosées.
// 6. Une petite mascotte pour les écrans vides.  7. Des pires moments soignés (plus d'internet).

export const reduit = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- 3. Vibrations ----------
// Android : navigator.vibrate. iPhone (Safari 17.4 à iOS 26.4) : le petit « clic » d'un interrupteur
// <input switch> touché pendant un vrai toucher. Sur les iPhone plus récents, le web ne peut plus vibrer :
// rien ne se passe, sans erreur.
// Dosage : leger = choix fréquents (puces, tuiles) ; moyen = changer de page, ouvrir un menu ;
// fort = action importante (supprimer) ; succes = c'est fait ; erreur = il manque quelque chose.
const MOTIFS = { leger: 6, moyen: 12, fort: 22, succes: [10, 70, 16], erreur: [18, 60, 18, 60, 18] };
const COUPS_IOS = { leger: 1, moyen: 1, fort: 1, succes: 2, erreur: 3 };
let dernier = 0;
function coupIos() {
  try {
    const l = document.createElement('label');
    l.setAttribute('aria-hidden', 'true');
    l.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    const i = document.createElement('input');
    i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1;
    l.append(i); document.body.append(l);
    l.click();
    setTimeout(() => l.remove(), 50);
  } catch (_) { /* rien */ }
}
export function vibrer(type = 'leger') {
  try { if (localStorage.getItem('av-vibrations') === 'non') return; } catch (_) { /* rien */ }
  const maintenant = Date.now();
  if (maintenant - dernier < 40) return; // jamais deux vibrations collées
  dernier = maintenant;
  const motif = MOTIFS[type] ?? MOTIFS.leger;
  if (typeof navigator.vibrate === 'function') { try { navigator.vibrate(motif); } catch (_) { /* rien */ } return; }
  if (!/iP(hone|ad|od)/.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent))) return;
  const n = COUPS_IOS[type] || 1;
  for (let k = 0; k < n; k++) setTimeout(coupIos, k * 90);
}

// Vibration légère automatique sur les choix qu'on touche souvent, et moyenne sur les onglets.
// data-vibre="aucune|leger|moyen|fort" sur un élément change le dosage.
export function vibrationsAuToucher({ legers = '', moyens = '' } = {}) {
  const LEGERS = `.puce, .tuile, .onglet-cat, .chip, [role=switch], input[type=checkbox], input[type=radio], .choix, .pastille${legers ? `, ${legers}` : ''}`;
  const MOYENS = `.nav a, .onglets-page a${moyens ? `, ${moyens}` : ''}`;
  document.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    const cible = ev.target.closest('[data-vibre]');
    if (cible) { if (cible.dataset.vibre !== 'aucune') vibrer(cible.dataset.vibre || 'leger'); return; }
    if (ev.target.closest(MOYENS)) vibrer('moyen');
    else if (ev.target.closest(LEGERS)) vibrer('leger');
  }, true);
}

// ---------- 1. Message temporaire (avec « Annuler ») ----------
// toast('Endroit supprimé', { annuler: () => …, ton: 'ok' | 'erreur', duree })
// Avec annuler : le message reste 5 s, avec une barre qui se vide, comme Gmail.
export function creerToast(el, { texteAnnuler = 'Annuler' } = {}) {
  let minuterie = null; let quandFini = null;
  const cacher = () => { el.classList.remove('visible', 'avec-action'); clearTimeout(minuterie); };
  function toast(message, { annuler = null, ton = '', duree = 0, html = false, quandExpire = null } = {}) {
    // Un message précédent qui attendait « Annuler » : on le termine pour de vrai.
    if (quandFini) { const f = quandFini; quandFini = null; f(); }
    clearTimeout(minuterie);
    el.classList.remove('ok', 'erreur', 'avec-action');
    el.innerHTML = '';
    const texte = document.createElement('span');
    texte.className = 'toast-texte';
    if (html) texte.innerHTML = message; else texte.textContent = message;
    if (ton === 'ok') el.insertAdjacentHTML('afterbegin', '<svg class="toast-coche" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>');
    if (ton === 'erreur') el.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>');
    el.append(texte);
    const temps = duree || (annuler ? 5000 : ton === 'erreur' ? 4000 : 2600);
    if (ton) el.classList.add(ton);
    if (annuler) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'toast-annuler'; b.textContent = texteAnnuler;
      b.onclick = (ev) => { ev.stopPropagation(); quandFini = null; cacher(); vibrer('moyen'); annuler(); };
      const barre = document.createElement('i');
      barre.className = 'toast-barre'; barre.style.animationDuration = `${temps}ms`;
      el.append(b, barre);
      el.classList.add('avec-action');
      quandFini = quandExpire;
    } else quandFini = null;
    if (ton === 'ok') vibrer('succes');
    else if (ton === 'erreur') vibrer('erreur');
    void el.offsetWidth;
    el.classList.add('visible');
    minuterie = setTimeout(() => { cacher(); if (quandFini) { const f = quandFini; quandFini = null; f(); } }, temps);
  }
  toast.cacher = cacher;
  return toast;
}

// ---------- 2. Le bouton qui se transforme en coche ----------
// occupe(bouton) : petite roue qui tourne. fini(bouton) : la coche se dessine, puis le bouton revient.
export function occupe(bouton) {
  if (!bouton || bouton.classList.contains('bt-occupe')) return;
  bouton.dataset.avant = bouton.innerHTML;
  bouton.style.minWidth = `${bouton.offsetWidth}px`;
  bouton.classList.add('bt-occupe');
  bouton.disabled = true;
  bouton.innerHTML = '<i class="bt-roue" aria-hidden="true"></i>';
}
export function fini(bouton, { garder = false } = {}) {
  if (!bouton) return Promise.resolve();
  if (!bouton.dataset.avant) bouton.dataset.avant = bouton.innerHTML;
  bouton.classList.remove('bt-occupe');
  bouton.classList.add('bt-fini');
  bouton.disabled = true;
  bouton.innerHTML = '<svg class="bt-coche" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  vibrer('succes');
  return new Promise((ok) => setTimeout(() => {
    if (!garder) rendre(bouton);
    ok();
  }, reduit() ? 250 : 650));
}
export function rendre(bouton) {
  if (!bouton || bouton.dataset.avant == null) return;
  bouton.innerHTML = bouton.dataset.avant;
  delete bouton.dataset.avant;
  bouton.classList.remove('bt-occupe', 'bt-fini');
  bouton.style.minWidth = '';
  bouton.disabled = false;
}

// ---------- 2. Les listes qui arrivent en douceur ----------
// Les éléments apparaissent un par un (les 12 premiers), seulement à la première ouverture de la page.
export function cascade(elements, { pas = 28, max = 12 } = {}) {
  if (reduit()) return;
  [...elements].slice(0, max).forEach((el, k) => {
    el.classList.add('cascade');
    el.style.animationDelay = `${k * pas}ms`;
    el.addEventListener('animationend', () => { el.classList.remove('cascade'); el.style.animationDelay = ''; }, { once: true });
  });
}

// ---------- 7. Plus d'internet ----------
// Une bande discrète en haut : ce qui se passe, et que rien n'est perdu. Puis « De retour en ligne ».
export function surveillerConnexion({ hors = 'Pas d’internet', detail = '', retour = 'De retour en ligne', quandRetour = null } = {}) {
  const bande = document.createElement('div');
  bande.className = 'bande-reseau';
  bande.setAttribute('role', 'status');
  bande.hidden = true;
  document.body.append(bande);
  let minuterie = null;
  const montrer = (enLigne) => {
    clearTimeout(minuterie);
    bande.classList.toggle('en-ligne', enLigne);
    bande.innerHTML = enLigne
      ? `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg><b>${retour}</b>`
      : `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/><path d="M5 12.86a10 10 0 0 1 5.17-2.69"/><path d="M19 12.86a10 10 0 0 0-2.01-1.44"/><path d="M2 8.82a15 15 0 0 1 4.18-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="m2 2 20 20"/></svg><span><b>${hors}</b>${detail ? ` <small>${detail}</small>` : ''}</span>`;
    bande.hidden = false;
    void bande.offsetWidth; // la bande part bien d'en haut (sinon elle apparaît d'un coup)
    bande.classList.add('visible');
    document.documentElement.classList.toggle('hors-ligne', !enLigne);
    if (enLigne) minuterie = setTimeout(() => { bande.classList.remove('visible'); setTimeout(() => { bande.hidden = true; }, 300); }, 2200);
  };
  window.addEventListener('offline', () => { montrer(false); vibrer('moyen'); });
  window.addEventListener('online', () => { montrer(true); if (quandRetour) quandRetour(); });
  if (navigator.onLine === false) montrer(false);
}

// ---------- 6. La mascotte : une petite valise de voyage ----------
// Humeurs : attend (liste vide), cherche (aucun résultat), dort (pas d'internet), fete (c'est envoyé), oups (erreur).
export function mascotte(humeur = 'attend', taille = 96) {
  const yeux = {
    attend: '<circle cx="40" cy="58" r="3.4" class="m-oeil"/><circle cx="60" cy="58" r="3.4" class="m-oeil"/>',
    cherche: '<circle cx="43" cy="56" r="3.4" class="m-oeil"/><circle cx="63" cy="56" r="3.4" class="m-oeil"/>',
    dort: '<path d="M35 58q5 4 10 0M55 58q5 4 10 0" class="m-trait"/>',
    fete: '<path d="M35 59q5-6 10 0M55 59q5-6 10 0" class="m-trait"/>',
    oups: '<circle cx="40" cy="58" r="3.4" class="m-oeil"/><circle cx="60" cy="58" r="3.4" class="m-oeil"/>',
  }[humeur] || '';
  const bouche = {
    attend: '<path d="M45 67q5 4 10 0" class="m-trait"/>',
    cherche: '<path d="M48 68h8" class="m-trait"/>',
    dort: '<path d="M47 68q3 2 6 0" class="m-trait"/>',
    fete: '<path d="M43 66q7 8 14 0z" class="m-bouche"/>',
    oups: '<ellipse cx="50" cy="69" rx="3.5" ry="4" class="m-bouche"/>',
  }[humeur] || '';
  const extra = {
    cherche: '<g class="m-loupe"><circle cx="80" cy="74" r="9" class="m-verre"/><path d="m86.5 80.5 7 7" class="m-trait m-epais"/></g>',
    dort: '<g class="m-zzz"><text x="74" y="34">z</text><text x="82" y="24">z</text></g>',
    fete: '<g class="m-confettis"><path d="M14 30l4 4M88 22l-3 5M20 14l2 5M82 40l5-1M10 46l5 1"/></g>',
    oups: '<path d="M76 40c0-4 6-4 6 0 0 3-3 3-3 6" class="m-trait"/><circle cx="79" cy="51" r="1.4" class="m-oeil"/>',
  }[humeur] || '';
  return `<svg class="mascotte m-${humeur}" viewBox="0 0 100 100" width="${taille}" height="${taille}" aria-hidden="true">
    <ellipse cx="50" cy="93" rx="26" ry="3.5" class="m-ombre"/>
    <g class="m-corps">
      <path d="M40 30v-6a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v6" class="m-poignee"/>
      <rect x="22" y="30" width="56" height="56" rx="14" class="m-valise"/>
      <path d="M22 44h56" class="m-sangle"/>
      <circle cx="68" cy="78" r="4.5" class="m-autocollant"/>
      <rect x="27" y="74" width="12" height="7" rx="2" class="m-etiquette"/>
      ${yeux}
      <circle cx="33" cy="66" r="3" class="m-joue"/><circle cx="67" cy="66" r="3" class="m-joue"/>
      ${bouche}
    </g>
    ${extra}
  </svg>`;
}
