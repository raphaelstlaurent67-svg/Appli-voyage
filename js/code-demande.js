// Transforme la fiche d'un client en un lien court (et l'inverse).
// Rien n'est envoyé sur internet : toutes les réponses sont dans le lien lui-même.

// Les envies proposées au client. Les premières correspondent aux catégories de l'appli,
// pour que le Studio compare « voulu » et « prévu » dans le voyage.
export const ENVIES = [
  ['visites', 'Culture et visites', 'landmark', 'Temples, musées, quartiers historiques'],
  ['restos', 'Gastronomie', 'utensils', 'Bons restos, cuisine de rue, marchés'],
  ['experiences', 'Expériences locales', 'sparkles', 'Cours, spectacles, rencontres avec les gens du coin'],
  ['sport', 'Sport et aventure', 'dumbbell', 'Randonnée, plongée, surf, vélo'],
  ['nuit', 'Vie nocturne', 'martini', 'Bars, terrasses sur les toits, musique live'],
  ['nature', 'Nature et plein air', 'mountain-snow', 'Parcs, montagnes, animaux, plages sauvages'],
  ['detente', 'Détente', 'sun', 'Plage, spa, sources chaudes, journées tranquilles'],
];

// Occasion du voyage, rythme et budget (facultatifs). [clé, français, anglais, icône]
// L'occasion est la première chose qu'une agence de luxe demande : une lune de miel ne se planifie pas comme un voyage entre amis.
export const OCCASIONS = [
  ['lune', 'Lune de miel', 'Honeymoon', 'heart'],
  ['couple', 'Anniversaire', 'Anniversary', 'wine'],
  ['fete', 'Grande fête', 'Big celebration', 'gift'],
  ['famille', 'En famille', 'Family trip', 'baby'],
  ['amis', 'Entre amis', 'With friends', 'users'],
  ['solo', 'En solo', 'Solo trip', 'user'],
];
export const RYTHMES = [
  ['doux', 'Tranquille', 'Relaxed', 'Une ou deux activités par jour, du temps libre', 'One or two things a day, free time'],
  ['equilibre', 'Équilibré', 'Balanced', 'Un bon mélange de découvertes et de repos', 'A good mix of discovery and rest'],
  ['rempli', 'Bien rempli', 'Full', 'Voir le plus de choses possible', 'See as much as possible'],
];
// Budget par personne, vols compris, en dollars canadiens.
export const BUDGETS = [
  ['b1', 'Moins de 2 500 $', 'Under $2,500'],
  ['b2', '2 500 à 5 000 $', '$2,500 to $5,000'],
  ['b3', '5 000 à 10 000 $', '$5,000 to $10,000'],
  ['b4', '10 000 $ et plus', '$10,000 and up'],
  ['inconnu', 'Je ne sais pas encore', 'Not sure yet'],
];
// Nom français d'un choix (pour l'appli et le Studio de Raph).
export const nomChoix = (liste, cle) => liste.find(([k]) => k === cle)?.[1] || '';

const versBase64Url = (octets) => {
  let s = '';
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const depuisBase64Url = (t) => {
  const s = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4));
  const o = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
  return o;
};

async function transformer(octets, flux) {
  const rep = new Response(new Blob([octets]).stream().pipeThrough(flux));
  return new Uint8Array(await rep.arrayBuffer());
}

export async function encoder(demande) {
  const brut = new TextEncoder().encode(JSON.stringify(demande));
  if (typeof CompressionStream === 'undefined') return `j${versBase64Url(brut)}`;
  return `z${versBase64Url(await transformer(brut, new CompressionStream('deflate-raw')))}`;
}

export async function decoder(code) {
  const t = String(code || '').trim();
  const octets = depuisBase64Url(t.slice(1));
  const brut = t[0] === 'z' ? await transformer(octets, new DecompressionStream('deflate-raw')) : octets;
  const d = JSON.parse(new TextDecoder().decode(brut));
  if (!d || d.f !== 'demande') throw new Error('Ce lien ne contient pas de demande.');
  return nettoyer(d);
}

// Une demande vient d'un inconnu : chaque champ reprend sa forme attendue
// (un nombre reste un nombre, un texte reste un texte) avant d'être affiché.
const NOMBRES = ['v', 'duree', 'adultes', 'enfants', 'voyageurs'];
const nombre = (x) => (Number.isFinite(Number(x)) ? Math.max(0, Math.min(9999, Math.round(Number(x)))) : 0);
const texte = (x) => (x == null ? '' : typeof x === 'object' ? '' : String(x).slice(0, 4000));
const objet = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const liste = (x) => (Array.isArray(x) ? x.slice(0, 50) : []);
function nettoyer(d) {
  const o = {};
  for (const [k, val] of Object.entries(d)) {
    // « __proto__ » dans un lien trafiqué changerait la forme de l'objet : on l'ignore.
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (NOMBRES.includes(k)) o[k] = val == null || val === '' ? val : nombre(val);
    else if (k === 'pays') o.pays = liste(val).map((p) => Object.fromEntries(Object.entries(objet(p)).map(([a, b]) => [a, texte(b)])));
    else if (k === 'regions') o.regions = liste(val).map(texte);
    else if (k === 'envies') o.envies = Object.fromEntries(Object.entries(objet(val)).map(([a, b]) => [a, nombre(b)]).filter(([, b]) => b > 0));
    else if (k === 'idees') o.idees = Object.fromEntries(Object.entries(objet(val)).map(([a, b]) => [a, liste(b).map(texte)]));
    else if (val && typeof val === 'object') o[k] = Array.isArray(val) ? liste(val).map(texte) : Object.fromEntries(Object.entries(val).map(([a, b]) => [a, texte(b)]));
    else if (typeof val === 'boolean') o[k] = val;
    else o[k] = texte(val);
  }
  o.f = 'demande';
  return o;
}

// Retrouve le code dans un lien complet ou dans un message collé.
export function extraireCode(texte) {
  const m = String(texte || '').match(/#\/demande\/([zj][A-Za-z0-9_-]+)/) || String(texte || '').match(/\b([zj][A-Za-z0-9_-]{40,})\b/);
  return m ? m[1] : null;
}

// Nombre de nuits entre deux dates (aaaa-mm-jj).
export function nuits(debut, fin) {
  if (!debut || !fin) return 0;
  return Math.max(0, Math.round((new Date(`${fin}T12:00:00`) - new Date(`${debut}T12:00:00`)) / 864e5));
}
