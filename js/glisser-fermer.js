// Glisser une feuille vers le bas pour la fermer (comme sur iPhone).
// Le doigt la suit, le fond s'éclaircit en même temps ; on la lâche : elle se ferme si on l'a
// assez descendue ou lancée vite, sinon elle remonte en douceur. Vers le haut, elle résiste un peu.
// Ne s'active que si la feuille est en haut de son défilement (sinon on fait défiler normalement).

export function glisserPourFermer(panneau, fermer, { fond = null, poignee = null } = {}) {
  if (!panneau) return;
  let debutY = null;
  let dy = 0;
  let dernier = { y: 0, t: 0 };
  let vitesse = 0;
  let actif = false;
  const hauteur = () => panneau.getBoundingClientRect().height || 1;
  const enHaut = (cible) => panneau.scrollTop <= 0 || (poignee && cible.closest(poignee));

  panneau.addEventListener('touchstart', (ev) => {
    if (ev.touches.length > 1 || !enHaut(ev.target) || ev.target.closest('input, textarea, select, .defile, [data-pas-glisser]')) { debutY = null; return; }
    debutY = ev.touches[0].clientY;
    dy = 0; vitesse = 0; actif = false;
    dernier = { y: debutY, t: performance.now() };
  }, { passive: true });

  panneau.addEventListener('touchmove', (ev) => {
    if (debutY == null) return;
    const y = ev.touches[0].clientY;
    dy = y - debutY;
    const t = performance.now();
    if (t > dernier.t) vitesse = (y - dernier.y) / (t - dernier.t); // px par ms
    dernier = { y, t };
    if (!actif) {
      // On ne prend la main que si le geste va clairement vers le bas.
      if (dy < 6) { if (dy < -6) debutY = null; return; }
      actif = true;
      panneau.style.transition = 'none';
      if (fond) fond.style.transition = 'none';
    }
    const decal = dy > 0 ? dy : -Math.sqrt(-dy) * 2; // résiste vers le haut
    panneau.style.transform = `translateY(${decal}px)`;
    if (fond) fond.style.opacity = String(Math.max(0, 1 - Math.max(0, dy) / hauteur()));
    if (ev.cancelable) ev.preventDefault();
  }, { passive: false });

  const relacher = () => {
    if (debutY == null) return;
    debutY = null;
    if (!actif) return;
    actif = false;
    // Où la feuille irait avec son élan (environ 120 ms), comme dans les applis natives.
    const projete = dy + vitesse * 120;
    if (projete > hauteur() * 0.35 || (vitesse > 0.6 && dy > 24)) {
      const reste = Math.max(0.12, Math.min(0.26, (hauteur() - dy) / Math.max(1, vitesse * 1000)));
      panneau.style.transition = `transform ${reste}s cubic-bezier(.32,.72,0,1)`;
      panneau.style.transform = 'translateY(105%)';
      if (fond) { fond.style.transition = `opacity ${reste}s`; fond.style.opacity = '0'; }
      setTimeout(() => fermer(true), reste * 1000);
      return;
    }
    panneau.style.transition = 'transform .32s cubic-bezier(.32,.72,0,1)';
    panneau.style.transform = '';
    if (fond) { fond.style.transition = 'opacity .32s'; fond.style.opacity = ''; }
  };
  panneau.addEventListener('touchend', relacher);
  panneau.addEventListener('touchcancel', relacher);
}
