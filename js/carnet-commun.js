// Carnet « voyage sur mesure » en direct : ce qui sert à la fois
//   - à l'appli de Raph (cellulaire) qui publie le carnet,
//   - à la page du client (carnet.html) qui le lit,
// Aucun service payant : GitHub (gratuit) garde les fichiers, chiffrés.
//
// Comment seul le client peut voir son carnet :
//   Le carnet et ses photos sont chiffrés (AES-256, le même chiffrement que les banques)
//   avec une clé tirée au hasard. Cette clé est seulement dans le lien du client,
//   après le « # » : un navigateur n'envoie jamais cette partie à internet.
//   Sur GitHub, il n'y a donc que du charabia illisible.

// Où sont publiés les carnets chiffrés : la branche « carnets » d'un dossier public à part (appli-voyage-carnets).
import { DEPOT_CARNETS, DEPOT_PUBLIC } from './marque.js';
// Avant le 2026-12-01, les carnets étaient dans une branche du dossier de l'appli : on y regarde encore au besoin.
export { DEPOT_CARNETS, DEPOT_PUBLIC as ANCIEN_DEPOT_CARNETS };
export const BRANCHE_CARNETS = 'carnets';
// Le petit service gratuit (sans compte) par lequel les choix du client reviennent à Raph.
// Ce qui y passe est chiffré avec la même clé : illisible pour tout le monde sauf Raph.
export const RELAIS = 'https://ntfy.sh';

export const HEURE_PAR_DEFAUT = 19;
export const FUSEAU_PAR_DEFAUT = 'America/Toronto'; // heure de Montréal

const subtil = () => globalThis.crypto.subtle;

// ---------- Petits outils ----------
export function enBase64Url(octets) {
  const o = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
  let s = '';
  for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode(...o.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function deBase64Url(t) {
  const b = String(t).replace(/-/g, '+').replace(/_/g, '/');
  const s = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  const o = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
  return o;
}
export const idCourt = () => enBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(9))); // 12 caractères

// ---------- Chiffrement ----------
export const nouvelleCle = () => enBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(32)));

const clesImportees = new Map();
function importer(cle) {
  if (!clesImportees.has(cle)) clesImportees.set(cle, subtil().importKey('raw', deBase64Url(cle), 'AES-GCM', false, ['encrypt', 'decrypt']));
  return clesImportees.get(cle);
}

// Renvoie [12 octets au hasard][données chiffrées].
export async function chiffrer(cle, octets) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await subtil().encrypt({ name: 'AES-GCM', iv }, await importer(cle), octets));
  const tout = new Uint8Array(12 + c.length);
  tout.set(iv);
  tout.set(c, 12);
  return tout;
}
export async function dechiffrer(cle, tout) {
  const o = tout instanceof Uint8Array ? tout : new Uint8Array(tout);
  return new Uint8Array(await subtil().decrypt({ name: 'AES-GCM', iv: o.subarray(0, 12) }, await importer(cle), o.subarray(12)));
}
export const chiffrerJson = async (cle, objet) => chiffrer(cle, new TextEncoder().encode(JSON.stringify(objet)));
export const dechiffrerJson = async (cle, octets) => JSON.parse(new TextDecoder().decode(await dechiffrer(cle, octets)));

// ---------- Demandes du site (lien public) ----------
// Le formulaire public ferme chaque demande avec la clé PUBLIQUE de Raph (comme une boîte aux lettres :
// tout le monde peut y glisser une lettre, seul Raph a la clé pour l'ouvrir). La clé privée qui ouvre
// est seulement dans le dossier privé de Raph sur GitHub, jamais dans le code public.
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const versAes = (privee, publique, usage) => subtil().deriveKey({ name: 'ECDH', public: publique }, privee, { name: 'AES-GCM', length: 256 }, false, [usage]);
export async function sceller(clePublique, objet) {
  const pub = await subtil().importKey('jwk', clePublique, ECDH, false, []);
  const eph = await subtil().generateKey(ECDH, true, ['deriveKey']);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const c = await subtil().encrypt({ name: 'AES-GCM', iv }, await versAes(eph.privateKey, pub, 'encrypt'), new TextEncoder().encode(JSON.stringify(objet)));
  return `S1.${enBase64Url(await subtil().exportKey('raw', eph.publicKey))}.${enBase64Url(iv)}.${enBase64Url(c)}`;
}
export const estScelle = (t) => typeof t === 'string' && t.startsWith('S1.');
export async function desceller(clePrivee, texte) {
  const [, e, iv, c] = String(texte).split('.');
  const priv = await subtil().importKey('jwk', clePrivee, ECDH, false, ['deriveKey']);
  const eph = await subtil().importKey('raw', deBase64Url(e), ECDH, false, []);
  const o = await subtil().decrypt({ name: 'AES-GCM', iv: deBase64Url(iv) }, await versAes(priv, eph, 'decrypt'), deBase64Url(c));
  return JSON.parse(new TextDecoder().decode(o));
}

// Le « canal » où le client dépose ses choix. On ne peut pas le deviner sans la clé.
export async function canalChoix(id, cle) {
  const h = new Uint8Array(await subtil().digest('SHA-256', new TextEncoder().encode(`choix|${id}|${cle}`)));
  return `pv${[...h.subarray(0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

// Le canal où un formulaire de demande dépose la demande du client (chiffrée avec la clé de son lien).
export async function canalDemande(id, cle) {
  const h = new Uint8Array(await subtil().digest('SHA-256', new TextEncoder().encode(`demande|${id}|${cle}`)));
  return `pd${[...h.subarray(0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

// Le relais n'accepte que des messages de 4 Ko : au-delà, il en fait une pièce jointe qui disparaît
// après 3 h (et la demande serait perdue). Un long envoi part donc en morceaux « AV1~groupe~i~n~texte ».
const MORCEAU = 3500;
export async function deposerRelais(canal, texte, essais = 3) {
  const groupe = idCourt();
  const n = Math.max(1, Math.ceil(texte.length / MORCEAU));
  for (let i = 0; i < n; i++) {
    const corps = n === 1 ? texte : `AV1~${groupe}~${i}~${n}~${texte.slice(i * MORCEAU, (i + 1) * MORCEAU)}`;
    let ok = false;
    for (let k = 0; k < essais && !ok; k++) {
      try { ok = (await fetch(`${RELAIS}/${canal}`, { method: 'POST', body: corps })).ok; } catch (_) { ok = false; }
      if (!ok && k < essais - 1) await new Promise((r) => setTimeout(r, 800 * (k + 1)));
    }
    if (!ok) return false;
  }
  return true;
}
// Lit tout ce que le relais garde pour ce canal (12 h) et recolle les morceaux.
// Retourne [{ id, time, message }] ; lance une erreur si le relais ne répond pas.
export async function lireRelais(canal) {
  const rep = await fetch(`${RELAIS}/${canal}/json?poll=1&since=all`, { cache: 'no-store' });
  if (!rep.ok) throw new Error(`relais ${rep.status}`);
  const sortie = [];
  const groupes = new Map();
  for (const ligne of (await rep.text()).split('\n')) {
    let m; try { m = JSON.parse(ligne); } catch (_) { continue; }
    if (m?.event !== 'message' || typeof m.message !== 'string' || !m.message) continue;
    const p = /^AV1~([\w-]{1,40})~(\d{1,3})~(\d{1,3})~(.*)$/s.exec(m.message);
    if (!p) { sortie.push({ id: m.id, time: m.time, message: m.message }); continue; }
    const g = groupes.get(p[1]) || { id: p[1], time: m.time, n: +p[3], parts: [] };
    g.parts[+p[2]] = p[4];
    groupes.set(p[1], g);
  }
  for (const g of groupes.values()) {
    if (g.n > 0 && g.n <= 50 && g.parts.filter((x) => x !== undefined).length === g.n) sortie.push({ id: g.id, time: g.time, message: g.parts.join('') });
  }
  return sortie.sort((a, b) => (a.time || 0) - (b.time || 0));
}

// ---------- Adresses des fichiers publiés ----------
export const cheminPublic = (id, fichier = 'c') => `carnets/${id}/${fichier}.bin`;
export const urlPublique = (id, fichier = 'c', depot = DEPOT_CARNETS) => `https://raw.githubusercontent.com/${depot}/${BRANCHE_CARNETS}/${cheminPublic(id, fichier)}`;

// Lien à donner au client : il ouvre sa propre petite appli « Mon voyage » (séparée de l'appli de Raph).
// La clé est après le « # » : elle ne quitte jamais son téléphone.
export function lienClient(base, id, cle) {
  return `${base.replace(/[^/]*$/, '')}carnet.html?c=${encodeURIComponent(id)}#${cle}`;
}

// ---------- Heures et fuseaux ----------
function partiesLocales(date, fuseau) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).filter((x) => x.type !== 'literal').map((x) => [x.type, +x.value]));
  return p;
}
function decalage(date, fuseau) {
  const p = partiesLocales(date, fuseau);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}
// L'instant où il est « a/m/j h:00 » dans ce fuseau.
function instantLocal(a, m, j, h, fuseau) {
  const devine = Date.UTC(a, m - 1, j, h, 0, 0);
  let t = devine - decalage(new Date(devine), fuseau);
  t = devine - decalage(new Date(t), fuseau); // une 2e fois pour les changements d'heure
  return new Date(t);
}

// Livraison d'aujourd'hui (dans le fuseau du client), même si elle est déjà passée.
export function livraisonDuJour(maintenant, heure = HEURE_PAR_DEFAUT, fuseau = FUSEAU_PAR_DEFAUT) {
  const p = partiesLocales(maintenant, fuseau);
  return instantLocal(p.year, p.month, p.day, heure, fuseau);
}

// Prochaine livraison après « apres » : ce soir à 19 h, ou demain si 19 h est passé.
export function prochaineLivraison(apres, heure = HEURE_PAR_DEFAUT, fuseau = FUSEAU_PAR_DEFAUT) {
  const t = livraisonDuJour(apres, heure, fuseau);
  if (t > apres) return t;
  const demain = new Date(apres.getTime() + 24 * 3600 * 1000);
  return livraisonDuJour(demain, heure, fuseau);
}

export const formatHeure = (h) => `${h} h`;

// Une date lisible dans le fuseau du client (« mardi 14 novembre »).
export function dateLongue(date, fuseau = FUSEAU_PAR_DEFAUT, langue = 'fr-CA') {
  return new Date(date).toLocaleDateString(langue, { timeZone: fuseau, weekday: 'long', day: 'numeric', month: 'long' });
}
export function jourLocal(date, fuseau = FUSEAU_PAR_DEFAUT) {
  const p = partiesLocales(new Date(date), fuseau);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

// ---------- Les choix du soir ----------
// Chaque soir, le client choisit 1 hôtel, 1 resto et 1 activité parmi les trouvailles de Raph.
export const GROUPES_CHOIX = {
  dormir: { cats: ['hebergement'], titre: 'Où dormir', court: 'Hôtel', ico: 'bed-double' },
  manger: { cats: ['restos'], titre: 'Où manger', court: 'Resto', ico: 'utensils' },
  faire: { cats: ['visites', 'experiences', 'sport', 'nuit'], titre: 'Activités', court: 'Activité', ico: 'sparkles' },
  // Les bars : avec les activités, sauf si Raph leur donne leur propre section dans les réglages du client.
  sortir: { cats: ['nuit'], titre: 'Où sortir', court: 'Bar', ico: 'martini' },
};
export const groupeDeCategorie = (cat) => Object.keys(GROUPES_CHOIX).find((g) => GROUPES_CHOIX[g].cats.includes(cat)) || 'savoir';

// Tous les choix du client, soir par soir : [{ quand, groupe, itemId }] (itemId = 'aucun' s'il n'a rien aimé).
// Jusqu'à 2 choix par groupe (ex. : un resto pour le dîner, un pour le souper). Ancien format : un seul id.
export const MAX_CHOIX = 2;
export const listeChoix = (v) => (Array.isArray(v) ? v : v ? [v] : []);
export function choixRetenus(carnet) {
  const soirs = carnet?.choix?.soirs || {};
  return Object.keys(soirs).sort().flatMap((quand) => Object.keys(GROUPES_CHOIX).flatMap((g) => listeChoix(soirs[quand][g]).map((itemId) => ({ quand, groupe: g, itemId }))));
}
// Les endroits choisis par le client : ils doivent être dans son voyage, à 100 %.
export function endroitsChoisis(carnet) {
  const ids = new Set();
  for (const r of choixRetenus(carnet)) {
    const it = carnet.items?.find((i) => i.id === r.itemId);
    if (it) ids.add(it.endroitId);
  }
  return ids;
}

// ---------- L'envoi automatique, selon les réglages du client ----------
// Raph sauvegarde ses endroits pendant le repérage ; ils attendent dans une file, dans l'ordre.
// À chaque envoi (19 h par défaut, les jours choisis), on prend les suivants de la file :
// tant d'hôtels, tant de restos, tant d'activités (3 par défaut). Le reste part aux envois suivants.
// Un endroit déjà envoyé ne bouge plus jamais.
export const QUOTAS_DEFAUT = { dormir: 3, manger: 3, faire: 3, sortir: 0 };
export const TOUS_LES_JOURS = [0, 1, 2, 3, 4, 5, 6]; // 0 = dimanche
export const NOMS_JOURS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

export function reglagesEnvoi(c) {
  const jours = (c?.envoi?.jours || []).filter((j) => TOUS_LES_JOURS.includes(j));
  return {
    quotas: { ...QUOTAS_DEFAUT, ...(c?.envoi?.quotas || {}) },
    jours: jours.length ? jours : TOUS_LES_JOURS,
    heure: c?.heure ?? HEURE_PAR_DEFAUT,
    fuseau: c?.fuseau || FUSEAU_PAR_DEFAUT,
  };
}
// Le groupe d'un endroit pour ce client (les bars ont leur section seulement si Raph l'a demandé).
export function groupePour(cat, quotas = QUOTAS_DEFAUT) {
  if (cat === 'nuit' && quotas.sortir > 0) return 'sortir';
  return groupeDeCategorie(cat);
}
// Envoyé = son heure est passée. Un endroit sans heure attend dans la réserve.
export const estEnvoye = (i, maintenant = Date.now()) => !!i.livraison && new Date(i.livraison).getTime() <= +maintenant;

// Les prochaines heures d'envoi, en sautant les jours non choisis.
export function prochainsEnvois(apres, reglages, combien) {
  const liste = [];
  let t = new Date(apres);
  for (let k = 0; liste.length < combien && k < 400; k++) {
    const l = prochaineLivraison(t, reglages.heure, reglages.fuseau);
    const p = partiesLocales(l, reglages.fuseau);
    if (reglages.jours.includes(new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay())) liste.push(l);
    t = new Date(l.getTime() + 60000);
  }
  return liste;
}

// Les hôtels : seulement au premier envoi (le client choisit où dormir une fois), sauf si Raph le change.
export const hotelsPremierSoir = (c) => c?.envoi?.hotelsTousLesSoirs !== true;

// Le « meilleur » endroit d'abord : coup de cœur, confort, photos, description.
export function scoreEndroit(e) {
  if (!e) return 0;
  return (e.coupDeCoeur ? 10 : 0) + (Number(e.confort) || 0) + Math.min(e.photos?.length || 0, 4) * 1.5 + ((e.description || '').trim().length > 30 ? 1.5 : 0);
}

// Un endroit qui vient d'entrer dans la file prend sa place selon sa qualité, parmi ceux pas encore planifiés
// de son groupe. Les déplacements faits à la main par Raph (plus tôt / plus tard) restent tels quels.
function placerNouveaux(c, catDe, scoreDe, quotas, maintenant) {
  for (const i of c.items.filter((x) => !x.place)) {
    i.place = true;
    if (estEnvoye(i, maintenant)) continue;
    const g = groupePour(catDe(i), quotas);
    const s = scoreDe(i);
    const autres = c.items.filter((x) => x !== i && x.place && !estEnvoye(x, maintenant) && groupePour(catDe(x), quotas) === g);
    const devant = autres.find((x) => scoreDe(x) < s);
    if (!devant) continue;
    c.items.splice(c.items.indexOf(i), 1);
    c.items.splice(c.items.indexOf(devant), 0, i);
  }
}

// Ce que contient le prochain envoi : 1er soir = hôtels + restos + activités ; ensuite restos + activités.
export function quotasDuSoir(c, dejaHotel) {
  const r = reglagesEnvoi(c);
  return hotelsPremierSoir(c) && dejaHotel ? { ...r.quotas, dormir: 0 } : r.quotas;
}

// Donne à chaque endroit pas encore envoyé son heure d'envoi. catDe(item) → catégorie de l'endroit.
// scoreDe(item) → qualité (facultatif) : les meilleurs partent en premier.
export function planifier(c, catDe, maintenant = new Date(), scoreDe = null) {
  const r = reglagesEnvoi(c);
  if (scoreDe) placerNouveaux(c, catDe, scoreDe, r.quotas, maintenant);
  const parGroupe = {};
  const savoir = [];
  let hotelEnvoye = false;
  for (const i of c.items) {
    const g = groupePour(catDe(i), r.quotas);
    if (estEnvoye(i, maintenant)) { if (g === 'dormir') hotelEnvoye = true; continue; }
    if (g === 'savoir') savoir.push(i); else (parGroupe[g] ||= []).push(i);
  }
  const unSeulSoir = (g) => g === 'dormir' && hotelsPremierSoir(c);
  let besoin = 1;
  for (const [g, liste] of Object.entries(parGroupe)) if (r.quotas[g] > 0 && !unSeulSoir(g)) besoin = Math.max(besoin, Math.ceil(liste.length / r.quotas[g]));
  const envois = prochainsEnvois(maintenant, r, Math.min(besoin, 120));
  for (const [g, liste] of Object.entries(parGroupe)) {
    const q = r.quotas[g];
    if (unSeulSoir(g)) {
      // Les hôtels partent tous au premier envoi ; les autres restent de côté (Raph peut les envoyer).
      liste.forEach((i, k) => { i.livraison = !hotelEnvoye && k < q && envois[0] ? envois[0].toISOString() : null; });
      continue;
    }
    liste.forEach((i, k) => { i.livraison = q > 0 && envois[Math.floor(k / q)] ? envois[Math.floor(k / q)].toISOString() : null; });
  }
  for (const i of savoir) i.livraison = envois[0] ? envois[0].toISOString() : null;
  return envois;
}
