// Studio : générateur de voyages et suivi des contributeurs.
// Utilisé par Raph seulement, surtout sur l'ordinateur. Les endroits viennent du fichier
// de sauvegarde du cellulaire (Mes données > Importer). Tout reste sur cet appareil.

import './clavier.js';
import { TAXONOMIE, TAUX_PAR_DEFAUT, typeAJour } from './taxonomie.js';
import { rouvrirALAccueil } from './accueil.js';
import * as db from './db.js';
import { icone, iconeCat } from './icones.js';
import * as sync from './sync.js';
import * as pwa from './installer.js';
import { ENVIES, decoder, extraireCode, nuits, OCCASIONS, RYTHMES, BUDGETS, nomChoix } from './code-demande.js';
import { distanceM } from './exif.js';
import * as verif from './verification.js';
import { lienClient, formatHeure, choixRetenus, endroitsChoisis, GROUPES_CHOIX, estEnvoye } from './carnet-commun.js';
import * as carnets from './carnets.js';
import { DEPOT_DONNEES, DEPOT_CARNETS } from './marque.js';
import * as aVenir from './a-venir.js';
import * as liensDemande from './liens-demande.js';
import { avecEssai, estEssai, ENDROITS_ESSAI } from './essai.js';
import { brancherMenu, boutonMenu, fermerMenu, menuOuvert, copier } from './menu-contextuel.js';
import { ouvrirPalette, paletteOuverte } from './palette.js';
import * as premium from './premium.js';

const etat = { endroits: [], voyages: [], contributeurs: [], paiements: [], carnets: [], liens: [], taux: { ...TAUX_PAR_DEFAUT }, regles: null };
const urlsPhotos = new Map();
const app = document.getElementById('app');
const side = document.getElementById('side');
const modale = document.getElementById('modale');

// Les éclaireurs : des gens de confiance qui partent repérer une ville. Le voyage (vol, hébergement)
// est payé, plus un cachet par mission terminée (modifiable dans Éclaireurs > Règles).
const REGLES_DEFAUT = {
  cachetMission: 1000,
  // Une ville complète : 60 restos, 30 hébergements, 30 activités, 20 bars et 10 trajets (150).
  // Les trajets en plus remplacent les bars qui manquent ; un trajet complexe compte pour 2.
  cibles: { restos: 60, hebergement: 30, activites: 30, bars: 20, trajets: 10 },
};
const STATUTS_MISSION = { prevue: 'Prévue', en_cours: 'En cours', terminee: 'Terminée' };

const GROUPES_VILLE = [
  ['restos', 'Restos', ['restos']],
  ['hebergement', 'Hébergement', ['hebergement']],
  ['activites', 'Activités', ['visites', 'experiences', 'sport']],
  ['bars', 'Bars', ['nuit']],
  ['trajets', 'Trajets', ['trajets']],
];
const groupeDe = (cat) => GROUPES_VILLE.find(([, , cats]) => cats.includes(cat))?.[0] || '';
// Progrès d'une ville à partir des endroits (acceptés) d'un contributeur.
function progresVille(endroits, cibles) {
  const n = { restos: 0, hebergement: 0, activites: 0, bars: 0, trajets: 0 };
  for (const e of endroits) { const g = groupeDe(e.categorie); if (g) n[g] += g === 'trajets' && e.complexe ? 2 : 1; }
  const remplace = Math.min(Math.max(0, cibles.bars - n.bars), Math.max(0, n.trajets - cibles.trajets));
  const compte = { ...n, bars: n.bars + remplace, trajets: n.trajets - remplace };
  const total = GROUPES_VILLE.reduce((t, [k]) => t + cibles[k], 0);
  const fait = GROUPES_VILLE.reduce((t, [k]) => t + Math.min(compte[k], cibles[k]), 0);
  return {
    compte, remplace, progres: total ? fait / total : 0, complete: fait >= total,
    manque: GROUPES_VILLE.filter(([k]) => compte[k] < cibles[k]).map(([k, nom]) => `${nom} ${compte[k]}/${cibles[k]}`),
  };
}

// ---------- Petits outils ----------
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sansAccents = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const uniques = (l) => [...new Set(l.filter(Boolean))];
const trier = (l) => [...l].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
const categorie = (e) => TAXONOMIE[e?.categorie] || TAXONOMIE.autre;
const endroit = (id) => etat.endroits.find((e) => e.id === id) || (estEssai(id) ? ENDROITS_ESSAI.find((e) => e.id === id) : undefined);
const pluriel = (n, mot, motPluriel = `${mot}s`) => `${n} ${n > 1 ? motPluriel : mot}`;
const nombre = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const dateCourte = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const aujourdhui = () => new Date().toISOString().slice(0, 10);

// Message en bas : toast('…'), toast('…', { ton: 'ok' | 'erreur' }), toast('…', { annuler: () => … }).
const toast = premium.creerToast(document.getElementById('toast'));

function enCAD(montant, devise) {
  const m = nombre(montant);
  const t = etat.taux[devise];
  return m && t ? m * t : null;
}
const formatCAD = (v) => `${Math.round(v || 0).toLocaleString('fr-CA')} $`;
// Ce qu'un voyage rapporte vraiment : prix moins les coûts, et le taux horaire.
function rentabilite(v) {
  const prix = nombre(v.prixVente);
  const couts = nombre(v.coutEclaireur) + nombre(v.coutAutres);
  const heures = nombre(v.heures);
  const profit = prix - couts;
  return { prix, couts, heures, profit, marge: prix ? Math.round((profit / prix) * 100) : 0, parHeure: heures ? profit / heures : 0 };
}
const formatArgent = (v) => `${(Math.round((v || 0) * 100) / 100).toLocaleString('fr-CA', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })} $`;
const dollars = (n) => (n ? '$'.repeat(n) : '');
const pct = (n) => `${(+n || 0).toLocaleString('fr-CA', { maximumFractionDigits: 2 })} %`;

function dateDuJour(v, index, options = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (!v.dateDebut) return '';
  const d = new Date(`${v.dateDebut}T12:00:00`);
  d.setDate(d.getDate() + index);
  return d.toLocaleDateString('fr-CA', options);
}

function lienWeb(v) {
  const t = String(v || '').trim();
  return !t ? '' : /^https?:\/\//i.test(t) ? t : `https://${t}`;
}
function lienCarte(e) {
  if (e.lienMaps) return lienWeb(e.lienMaps);
  if (e.lat && e.lng) return `https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lng}`;
  const q = [e.nom, e.adresse, e.ville, e.pays].filter(Boolean).join(', ');
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : '';
}

async function urlPhoto(id) {
  if (/^https?:/.test(id)) return id;
  if (urlsPhotos.has(id)) return urlsPhotos.get(id);
  const p = await db.lire('photos', id);
  if (!p) return '';
  const url = URL.createObjectURL(p.blob);
  urlsPhotos.set(id, url);
  return url;
}
async function afficherPhotos(racine) {
  for (const img of racine.querySelectorAll('img[data-photo]')) {
    const url = await urlPhoto(img.dataset.photo);
    if (url) img.src = url; else img.remove();
  }
}

// ---------- Données ----------
async function charger() {
  etat.endroits = (await db.tous('endroits')).map(typeAJour);
  etat.voyages = await db.tous('voyages');
  etat.contributeurs = await db.tous('contributeurs');
  etat.paiements = await db.tous('paiements');
  etat.carnets = await db.tous('carnets');
  etat.liens = (await db.tous('liens')).filter((l) => !l.efface);
  etat.taux = { ...TAUX_PAR_DEFAUT, ...(await db.lireReglage('taux', {})) };
  etat.regles = { ...REGLES_DEFAUT, ...(await db.lireReglage('reglesContrib', {})) };
  // Ancien réglage par défaut (10 %) jugé beaucoup trop haut : on passe à 1 %.
  etat.regles.cibles = { ...REGLES_DEFAUT.cibles, ...(etat.regles.cibles || {}) };
  await nettoyerOrphelins();
  await integrerChoixClients();
  await clientsPourVoyages();
}

// ---------- Un client = la même fiche sur le cell et dans le Studio ----------
// Le client (son « carnet ») existe des deux côtés. Son voyage du Studio y est relié (carnetId).
// Supprimé d'un côté = supprimé de l'autre, avec ses voyages : rien ne revient tout seul.
const nomDuClient = (c) => String(c?.client?.nom || c?.client?.prenom || '').trim() || 'Client sans nom';
const voyagesDuClient = (c) => etat.voyages.filter((v) => v.carnetId === c.id).sort((a, b) => (b.creeLe || '').localeCompare(a.creeLe || ''));
const clientDuVoyage = (v) => (v?.carnetId ? etat.carnets.find((c) => c.id === v.carnetId) : null);

// Le client a été supprimé (sur le cell ou ici) : ses voyages partent aussi.
async function nettoyerOrphelins() {
  let change = false;
  for (const v of [...etat.voyages]) {
    if (!v.carnetId) continue;
    const c = await db.lireBrut('carnets', v.carnetId);
    if (c && !c.efface) continue;
    await db.effacerAvecTrace('voyages', v.id);
    etat.voyages = etat.voyages.filter((x) => x.id !== v.id);
    change = true;
  }
  if (change) sync.marquer(sync.cheminStudio('voyages'));
}

// Crée la fiche client (sur le cell aussi) d'un voyage qui a un client mais pas encore de fiche.
async function creerClientPour(v, { ville = '', pays = '' } = {}) {
  const nom = String(v.client || v.demande?.nom || '').trim();
  const c = carnets.nouveauCarnet({ prenom: nom.split(/\s+/)[0] || '', ville: ville || v.etapes?.[0]?.ville || '', pays: pays || v.etapes?.[0]?.pays || v.demande?.pays?.[0]?.nom || '' });
  if (nom) c.client.nom = nom;
  if (v.demande?.courriel) c.client.courriel = v.demande.courriel;
  if (v.demande?.telephone) c.client.tel = v.demande.telephone;
  if (v.lienId) c.lienId = v.lienId;
  await db.ecrire('carnets', c);
  etat.carnets.push(c);
  sync.marquer(sync.cheminCarnet(c.id));
  v.carnetId = c.id;
  return c;
}
async function clientsPourVoyages() {
  let change = false;
  for (const v of etat.voyages) {
    if (v.modele || v.carnetId || !(String(v.client || '').trim() || v.demande)) continue;
    await creerClientPour(v);
    v.modifieLe = new Date().toISOString();
    await db.ecrire('voyages', v);
    change = true;
  }
  if (change) sync.marquer(sync.cheminStudio('voyages'));
}

// Supprime le client partout (cell + Studio) : sa fiche, ses voyages, sa demande, sa page en ligne.
async function supprimerClient(c, { voyages = etat.voyages, liens = etat.liens } = {}) {
  await db.effacerAvecTrace('carnets', c.id);
  etat.carnets = etat.carnets.filter((x) => x.id !== c.id);
  sync.marquer(sync.cheminCarnet(c.id));
  for (const v of voyages.filter((x) => x.carnetId === c.id)) await effacerEt('voyages', v.id);
  for (const l of liens.filter((x) => x.carnetId === c.id || x.id === c.lienId)) await liensDemande.oublierLien(l.id);
  etat.liens = (await db.tous('liens')).filter((l) => !l.efface);
  carnets.retirerPage(c.id);
}

// Archiver : le deal est fini, tout est gardé. Ressortir : il revient dans « En cours ».
async function archiverClient(c, archiver) {
  c.actif = !archiver;
  c.modifieLe = new Date().toISOString();
  await db.ecrire('carnets', c);
  etat.carnets = etat.carnets.filter((x) => x.id !== c.id).concat(c);
  sync.marquer(sync.cheminCarnet(c.id));
}
const nomCle = (nom) => String(nom || '').trim().split(/\s+/)[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// ---------- Voyages sur mesure : les choix du client entrent dans son voyage ----------
// Chaque endroit choisi par le client (son hôtel, son resto, son activité du soir) est mis
// dans son voyage du Studio, à 100 %, et verrouillé. Raph le place ensuite dans le bon jour
// et ajoute ce qu'il veut autour. Si le client change d'avis, l'ancien choix est retiré.
const voyageDuCarnet = (c) => voyagesDuClient(c)[0];
async function integrerChoixClients() {
  for (const c of etat.carnets) {
    // Les choix faits pendant l'essai de Montréal ne vont pas dans son vrai voyage.
    const voulus = new Set([...endroitsChoisis(c)].filter((x) => !estEssai(x)));
    let v = voyageDuCarnet(c);
    let change = false;
    // Le client a déjà rempli le formulaire : son voyage sur mesure s'attache à ce voyage-là.
    if (!v && c.lienId) {
      v = etat.voyages.find((x) => !x.carnetId && !x.modele && x.lienId === c.lienId);
      if (v) { v.carnetId = c.id; change = true; }
    }
    if (!v && c.client?.prenom) {
      v = etat.voyages.find((x) => !x.carnetId && !x.modele && x.demande && nomCle(x.client) === nomCle(c.client.prenom));
      if (v) { v.carnetId = c.id; change = true; }
    }
    // Un client archivé sans voyage reste tel quel. Un client en cours a toujours son voyage ici.
    if (!v && !c.actif) continue;
    // Pays pas écrit dans le voyage sur mesure : on prend celui de ses endroits.
    const paysEndroits = c.items.map((i) => endroit(i.endroitId)?.pays).filter(Boolean);
    const paysC = c.pays || paysEndroits.sort((a, b) => paysEndroits.filter((x) => x === b).length - paysEndroits.filter((x) => x === a).length)[0] || '';
    if (v && paysC) for (const e of v.etapes || []) if (!e.pays && e.ville === c.ville) { e.pays = paysC; change = true; synchroniserJours(v); }
    if (!v && c.lienId) {
      // Client créé à partir de sa demande (sur le cell) : son voyage part de la demande.
      const l = etat.liens.find((x) => x.id === c.lienId);
      let d = null;
      try { d = l?.code ? await decoder(l.code) : null; } catch (_) { d = null; }
      if (d) { v = await creerDepuisDemande(d); v.carnetId = c.id; v.lienId = c.lienId; change = true; }
    }
    if (!v) {
      v = nouveauVoyage();
      const nom = nomDuClient(c);
      Object.assign(v, { titre: `Voyage de ${nom}${c.ville ? `, ${c.ville}` : c.pays ? `, ${c.pays}` : ''}`, client: c.client?.nom || c.client?.prenom || '', carnetId: c.id });
      v.etapes = [{ id: db.nouvelId(), pays: paysC, ville: c.ville || '', jours: Math.max(2, new Set(c.items.map((i) => i.livraison)).size) }];
      synchroniserJours(v);
      change = true;
    }
    if (!v.jours.length) { v.etapes.push({ id: db.nouvelId(), pays: paysC, ville: c.ville || '', jours: 2 }); synchroniserJours(v); }
    // Retirer les anciens choix que le client a changés.
    for (const j of v.jours) {
      const avant = j.items.length;
      j.items = j.items.filter((it) => !it.choixClient || voulus.has(it.endroitId));
      if (j.items.length !== avant) change = true;
    }
    // Ajouter les nouveaux, dans le jour le moins rempli. Déjà dans le voyage : on le verrouille.
    for (const endroitId of voulus) {
      const deja = v.jours.flatMap((j) => j.items).find((it) => it.endroitId === endroitId);
      if (deja) { if (!deja.choixClient) { deja.choixClient = true; change = true; } continue; }
      const jour = [...v.jours].sort((a, b) => a.items.length - b.items.length)[0];
      const item = c.items.find((i) => i.endroitId === endroitId);
      jour.items.push({ id: db.nouvelId(), endroitId, noteClient: item?.mot || '', choixClient: true });
      change = true;
    }
    if (change) {
      v.modifieLe = new Date().toISOString();
      await db.ecrire('voyages', v);
      etat.voyages = etat.voyages.filter((x) => x.id !== v.id).concat(v);
      marquerEnvoi('voyages', v);
    }
  }
}

// Meilleur ordre pour une journée : on part de l'hôtel (ou du premier endroit) et on va
// chaque fois au plus proche. Les endroits sans position GPS restent à la fin.
function meilleurOrdre(items) {
  const pos = (it) => { const e = endroit(it.endroitId); return e?.lat ? { lat: +e.lat, lng: +e.lng } : null; };
  const avec = items.filter(pos);
  const sans = items.filter((it) => !pos(it));
  if (avec.length < 3) return items;
  const depart = avec.find((it) => endroit(it.endroitId)?.categorie === 'hebergement') || avec[0];
  const ordre = [depart];
  const reste = avec.filter((it) => it !== depart);
  while (reste.length) {
    const ici = pos(ordre[ordre.length - 1]);
    reste.sort((a, b) => distanceM(ici, pos(a)) - distanceM(ici, pos(b)));
    ordre.push(reste.shift());
  }
  return [...ordre, ...sans];
}

async function sauver(magasin, objet) {
  objet.modifieLe = new Date().toISOString();
  await db.ecrire(magasin, objet);
  etat[magasin] = etat[magasin].filter((x) => x.id !== objet.id).concat(objet);
  marquerEnvoi(magasin, objet);
}

// Envoi automatique vers le dossier GitHub privé (copie de sauvegarde du Studio).
function marquerEnvoi(magasin, objet) {
  if (magasin === 'endroits') sync.marquer(sync.cheminEndroit(objet));
  else if (['voyages', 'contributeurs', 'paiements'].includes(magasin)) sync.marquer(sync.cheminStudio(magasin));
  else if (magasin === 'carnets') sync.marquer(sync.cheminCarnet(objet.id));
}
// Supprimer pour de bon : une petite trace « effacée » empêche la chose de revenir à la prochaine synchro.
async function effacerEt(magasin, id) {
  if (['voyages', 'contributeurs', 'paiements', 'carnets'].includes(magasin)) await db.effacerAvecTrace(magasin, id);
  else await db.effacer(magasin, id);
  etat[magasin] = etat[magasin].filter((x) => x.id !== id);
  marquerEnvoi(magasin, { id });
}

// Un endroit est utilisable dans les voyages s'il est à Raph, ou accepté.
const utilisable = (e) => !e.contributeurId || e.statut === 'accepte';
const endroitsUtilisables = () => etat.endroits.filter(utilisable);
const aValider = () => etat.endroits.filter((e) => e.contributeurId && e.statut === 'en_attente');

function nouveauVoyage() {
  return {
    id: db.nouvelId(), titre: 'Nouveau voyage', client: '', dateDebut: '', voyageurs: 2, style: 'moyen',
    prixVente: '', introClient: '', notesPrivees: '', modele: false, vendu: false, venduLe: '',
    etapes: [], jours: [], creeLe: new Date().toISOString(),
  };
}

function dupliquer(v) {
  const copie = structuredClone(v);
  Object.assign(copie, { id: db.nouvelId(), titre: v.modele ? v.titre : `${v.titre} (copie)`, modele: false, vendu: false, venduLe: '', client: '', creeLe: new Date().toISOString() });
  return copie;
}

// Les jours viennent des étapes : une étape de 3 jours à Kyoto = 3 jours dans le voyage.
// Quand on raccourcit une étape, les endroits des jours retirés vont dans son dernier jour.
function synchroniserJours(v) {
  const anciens = v.jours || [];
  const nouveaux = [];
  for (const et of v.etapes) {
    const n = Math.max(1, Math.min(60, parseInt(et.jours, 10) || 1));
    et.jours = n;
    const ceux = [];
    for (let r = 0; r < n; r++) {
      ceux.push(anciens.find((x) => x.etapeId === et.id && x.rang === r) || { id: db.nouvelId(), etapeId: et.id, rang: r, titre: '', items: [] });
    }
    for (const j of anciens) if (j.etapeId === et.id && j.rang >= n) ceux[n - 1].items.push(...j.items);
    nouveaux.push(...ceux);
  }
  v.jours = nouveaux;
}

const etapeDe = (v, jour) => v.etapes.find((et) => et.id === jour.etapeId) || {};
const itineraire = (v) => v.etapes.map((et) => et.ville || et.pays).filter(Boolean).join(' → ');
const nbEndroits = (v) => v.jours.reduce((n, j) => n + j.items.length, 0);
const photoCouverture = (v) => {
  for (const j of v.jours) for (const it of j.items) { const e = endroit(it.endroitId); if (e?.photos?.length) return e.photos[0]; }
  return '';
};

function coutVoyage(v) {
  let total = 0;
  let sansPrix = 0;
  for (const j of v.jours) {
    for (const it of j.items) {
      const e = endroit(it.endroitId);
      const c = e ? enCAD(e.montant, e.devise) : null;
      if (c == null) sansPrix++; else total += c;
    }
  }
  return { total, sansPrix };
}

// ---------- Contributeurs : calculs ----------
function bilanContributeur(c) {
  const r = etat.regles;
  const siens = etat.endroits.filter((e) => e.contributeurId === c.id);
  const acceptes = siens.filter((e) => e.statut === 'accepte');
  const enAttente = siens.filter((e) => e.statut === 'en_attente').length;
  const refuses = siens.filter((e) => e.statut === 'refuse').length;

  // Bonus « ville complète » : voir progresVille.
  const parVille = new Map();
  for (const e of acceptes) {
    const cle = `${e.pays}|${e.ville}`;
    if (!parVille.has(cle)) parVille.set(cle, { pays: e.pays, ville: e.ville, endroits: [] });
    parVille.get(cle).endroits.push(e);
  }
  const villes = [...parVille.values()].map((v) => ({ pays: v.pays, ville: v.ville, ...progresVille(v.endroits, r.cibles) })).sort((a, b) => b.progres - a.progres);
  const missions = c.missions || [];
  const terminees = missions.filter((m) => m.statut === 'terminee');
  const gagne = terminees.reduce((n, m) => n + nombre(m.cachet ?? r.cachetMission), 0);
  const frais = missions.reduce((n, m) => n + nombre(m.frais), 0);
  const paye = etat.paiements.filter((p) => p.contributeurId === c.id).reduce((n, p) => n + nombre(p.montant), 0);
  return {
    acceptes: acceptes.length, enAttente, refuses, villes, missions, terminees: terminees.length, frais,
    gagne, paye, du: Math.max(0, Math.round((gagne - paye) * 100) / 100),
  };
}

// ---------- Barre latérale ----------
// Le menu, dans l'ordre.
const MENU = [
  ['#/', 'house', 'Accueil', ''],
  ['#/clients', 'inbox', 'Clients', 'Tous tes clients : lien envoyé, demande reçue, voyage sur mesure en direct.'],
  ['#/contributeurs', 'users', 'Éclaireurs', 'Les gens qui partent repérer pour toi : missions, endroits, ce que tu leur dois.'],
  ['#/ventes', 'banknote', 'Ventes', 'Ce que tes itinéraires ont rapporté.'],
  ['#/donnees', 'folder-open', 'Mes données', 'Importer un fichier d\'éclaireur, garder une copie.'],
];
// « Retour à l'appli » seulement quand le Studio a été ouvert depuis l'appli du cell.
// Ouvert directement sur l'ordi, le Studio est une appli complète : pas de bouton pour en sortir.
const depuisAppli = (() => {
  try {
    if (new URLSearchParams(location.search).get('depuis') === 'appli') sessionStorage.setItem('studioDepuisAppli', '1');
    return sessionStorage.getItem('studioDepuisAppli') === '1';
  } catch (_) { return new URLSearchParams(location.search).get('depuis') === 'appli'; }
})();
function rendreSide() {
  const route = location.hash || '#/';
  const n = aValider().length;
  const actif = (href) => (href === '#/' ? route === '#/' || route === '#' || route.startsWith('#/voyage') || route.startsWith('#/demande') : route.startsWith(href) || (href === '#/contributeurs' && route.startsWith('#/a-valider')) || (href === '#/clients' && route.startsWith('#/fiche')));
  const lienNav = (href, ico, texte, extra = '') => `<a class="navBtn ${actif(href) ? 'on' : ''}" href="${href}">${icone(ico, { taille: 17 })}<span>${texte}</span>${extra}</a>`;
  side.innerHTML = `
    ${depuisAppli ? `<a class="btn ghost sm retour-appli" href="../index.html#/reglages">${icone('chevron-left', { taille: 15 })} Appli</a>` : ''}
    <a class="brand" href="#/">
      <span class="mk">${icone('compass', { taille: 17, epaisseur: 2.2 })}</span>
      <span><b>Studio</b><small>Voyages sur mesure</small></span>
    </a>
    <nav class="sideNav">
      ${MENU.map(([href, ico, nom]) => lienNav(href, ico, nom, href === '#/contributeurs' && n ? `<span class="pastille-n" title="${n} à valider">${n}</span>` : '')).join('')}
    </nav>
    <div class="side-droite">
      <button class="pilule-recherche" id="side-recherche" title="Recherche rapide (Ctrl K)">${icone('search', { taille: 15 })}<span>Rechercher</span><kbd>Ctrl K</kbd></button>
      ${pwa.dejaInstallee() ? '' : `<button class="btn ghost sm" id="side-installer">${icone('download', { taille: 14 })} Installer</button>`}
    </div>`;
  side.querySelector('#side-recherche').onclick = ouvrirRecherche;
  const inst = side.querySelector('#side-installer');
  if (inst) inst.onclick = () => installerAppli('le Studio');
}

// Nouveau voyage : on demande juste le nom (et le client si on le connaît).
function creerVoyage() {
  ouvrirModale('Nouveau voyage', `
    <div class="form-grille">
      <label class="champ large"><span>Nom du voyage</span><input name="titre" required placeholder="Ex. : Montréal en 3 jours"></label>
      <label class="champ large"><span>Pour qui ? <small>le client est créé aussi sur le cell</small></span><input name="client" placeholder="Ex. : Julie Tremblay"></label>
    </div>`, async (val) => {
    const v = nouveauVoyage();
    v.titre = val.titre.trim() || 'Nouveau voyage';
    v.client = val.client.trim();
    if (v.client) await creerClientPour(v);
    await sauver('voyages', v);
    location.hash = `#/voyage/${v.id}`;
    return true;
  }, { ok: 'Créer le voyage' });
}

// ---------- Fenêtre (modale) ----------
function ouvrirModale(titre, corps, quandOk, { ok = 'Enregistrer', danger = false } = {}) {
  modale.innerHTML = `
    <div class="mod-fond" data-fermer></div>
    <form class="mod" role="dialog" aria-modal="true">
      <header class="mod-tete"><h2>${titre}</h2><button type="button" class="ico-btn" data-fermer aria-label="Fermer">${icone('x', { taille: 18 })}</button></header>
      <div class="mod-corps">${corps}</div>
      <footer class="mod-pied"><button type="button" class="btn ghost" data-fermer>Annuler</button><button class="btn ${danger ? 'rouge' : ''}">${ok}</button></footer>
    </form>`;
  modale.hidden = false;
  const form = modale.querySelector('form');
  modale.querySelectorAll('[data-fermer]').forEach((b) => { b.onclick = fermerModale; });
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const valeurs = Object.fromEntries(new FormData(form));
    if ((await quandOk(valeurs, form)) !== false) fermerModale();
  };
  form.querySelector('input, select, textarea')?.focus();
}
function fermerModale() { modale.hidden = true; modale.innerHTML = ''; }
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !modale.hidden) fermerModale(); });

// ---------- Navigation ----------
let carte = null;

async function router() {
  const [, page, id, sous] = (location.hash || '#/').split('/');
  carte = null;
  rendreSide();
  app.classList.toggle('large', page === 'voyage');
  window.scrollTo(0, 0);
  if (page === 'voyage') return pageVoyage(id, sous || 'itineraire');
  if (page === 'client') { location.hash = `#/voyage/${id}/client`; return undefined; }
  if (page === 'contributeurs') return id === 'soumissions' ? (location.hash = '#/a-valider') : pageContributeurs(id || 'apercu');
  if (page === 'a-valider') return pageAValider();
  if (page === 'demande') return pageDemande(id);
  if (page === 'demandes') return pageDemandes();
  if (page === 'carnet') return pageCarnetStudio(id);
  if (page === 'clients') return pageClientsStudio(id === 'archives');
  if (page === 'fiche') return pageFicheClient(id);
  if (page === 'ventes') return pageVentes(id || '30j');
  if (page === 'donnees') return pageDonnees();
  return pageAccueil();
}

const entete = (titre, sousTitre, actions = '') => `
  <div class="head"><h1>${titre}</h1><div class="head-actions">${actions}</div></div>
  ${sousTitre ? `<p class="crumb">${sousTitre}</p>` : '<div class="crumb-vide"></div>'}`;

// Met une appli sur le bureau, ou explique comment faire si le navigateur ne le propose pas.
async function installerAppli(nom) {
  if (await pwa.installer()) return;
  ouvrirModale(`Mettre ${nom} sur ton ordi`, `<p>${esc(pwa.EXPLICATION.fr)}</p><p class="aide" style="margin-top:10px">Si tu vois plutôt « Ouvrir dans Appli de voyage », ferme l'onglet et rouvre-le avec Ctrl+Shift+R : c'est réglé dans la nouvelle version.</p>`, () => true, { ok: 'Compris' });
}

// ---------- Fiche client : la demande remplie par le client ----------
const NOM_STYLE = { eco: 'Économique', moyen: 'Confort', luxe: 'Luxe' };
const jolieDate = (s, opts = { day: 'numeric', month: 'short' }) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString('fr-CA', opts) : '');
const lienFiche = (courriel, langue = '', tel = '', client = '') => {
  const u = new URL('../demande.html', location.href);
  if (client) u.searchParams.set('client', client);
  if (courriel) u.searchParams.set('pour', courriel);
  if (tel) u.searchParams.set('tel', tel.replace(/[^\d+]/g, ''));
  if (langue) u.searchParams.set('lang', langue);
  return u.href;
};
// Durée totale demandée (le client a donné juste la durée, ou ses dates pays par pays).
const joursDemande = (d) => (d.mode === 'total' ? d.duree || 0 : d.pays.reduce((n, p) => n + nuits(p.debut, p.fin), 0));
const langueDemande = (d) => (d.langue === 'en' ? 'en anglais' : '');
// Destination de la demande : ses pays, sinon les régions qui l'attirent (le client n'a pas encore choisi).
const destinationDemande = (d, sep = ' → ') => (d.pays?.length ? d.pays.map((p) => p.nom).join(sep) : d.regions?.length ? `Pas encore décidé, attiré par : ${d.regions.join(', ')}` : 'Destination pas encore décidée');
// « 2 adultes, 1 enfant (4 ans) » (les anciennes demandes n'avaient que le nombre total).
const voyageursDemande = (d) => (d.adultes != null
  ? [pluriel(d.adultes, 'adulte'), d.enfants ? `${pluriel(d.enfants, 'enfant')}${d.agesEnfants?.trim() ? ` (${d.agesEnfants.trim()})` : ''}` : ''].filter(Boolean).join(', ')
  : pluriel(d.voyageurs || 1, 'voyageur'));
const moisDemande = (d) => (d.mois ? new Date(`${d.mois}-15T12:00:00`).toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' }) : '');
function htmlDatesDemande(d, long = false) {
  const opts = long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' };
  if (d.mode === 'total') {
    const n = d.duree || 0;
    return `<ul class="${long ? 'dates-demande' : 'liste-simple'}">
      <li><b>Voyage au complet : ${d.plage ? `${d.plage.replace('-', ' à ')} jours` : n ? pluriel(n, 'jour') : 'durée pas encore décidée'}</b>${long ? '<span>' : ', '}${d.depart ? `départ le ${esc(jolieDate(d.depart, { ...opts, year: 'numeric' }))}` : d.mois ? `départ en ${esc(moisDemande(d))}` : 'date de départ à préciser'}${long ? '</span>' : ''}${long ? `<small>${n >= 7 ? `${Math.round(n / 7 * 10) / 10} sem.` : ''}</small>` : ''}</li>
      <li><b>${esc(destinationDemande(d))}</b>${(d.pays?.length || 0) < 2 ? '' : long ? `<span>${esc(d.repartition?.trim() || 'Il te laisse répartir le temps entre les pays.')}</span>` : d.repartition?.trim() ? `, ${esc(d.repartition.trim())}` : ', répartition libre'}</li>
    </ul>`;
  }
  return `<ul class="${long ? 'dates-demande' : 'liste-simple'}">${d.pays.map((p) => (long
    ? `<li><b>${esc(p.nom)}</b><span>${esc(jolieDate(p.debut, opts))} → ${esc(jolieDate(p.fin, { ...opts, year: 'numeric' }))}</span><small>${pluriel(nuits(p.debut, p.fin), 'nuit')}</small></li>`
    : `<li><b>${esc(p.nom)}</b>, ${esc(jolieDate(p.debut))} → ${esc(jolieDate(p.fin))}, ${pluriel(nuits(p.debut, p.fin), 'nuit')}</li>`)).join('')}</ul>`;
}
const voyageDeDemande = (d) => etat.voyages.find((v) => v.demande && v.demande.envoyeLe === d.envoyeLe && v.demande.nom === d.nom);

// Combien d'endroits de chaque genre sont déjà prévus dans le voyage.
function prevusParCategorie(v) {
  const n = {};
  for (const j of v.jours) for (const it of j.items) { const e = endroit(it.endroitId); if (e) n[e.categorie] = (n[e.categorie] || 0) + 1; }
  return n;
}

function htmlEnvies(d, prevus) {
  const lignes = ENVIES.filter(([k]) => d.envies?.[k]);
  if (!lignes.length) return '<p class="aide">Aucune envie précise cochée.</p>';
  return `<ul class="envies-studio">${lignes.map(([k, nom, ico]) => {
    const voulu = d.envies[k];
    const suivi = prevus && TAXONOMIE[k];
    const fait = suivi ? prevus[k] || 0 : 0;
    return `<li class="${suivi && fait >= voulu ? 'ok' : ''}">${icone(ico, { taille: 15 })}<span>${esc(nom)}</span>
      <b>${suivi ? `${fait} / ${voulu}` : `× ${voulu}`}</b>${suivi ? barre(fait / voulu, fait >= voulu ? 'ok' : '') : ''}${d.idees?.[k]?.length ? `<small class="idees-client">${d.idees[k].map(esc).join(' · ')}</small>` : ''}</li>`;
  }).join('')}</ul>`;
}

function htmlContact(d) {
  return [
    d.courriel ? `<a href="mailto:${esc(d.courriel)}">${icone('mail', { taille: 14 })} ${esc(d.courriel)}</a>` : '',
    d.telephone ? `<a href="tel:${esc(d.telephone.replace(/[^\d+]/g, ''))}">${icone('phone', { taille: 14 })} ${esc(d.telephone)}</a>` : '',
  ].filter(Boolean).join('');
}

const htmlIncontournables = (d) => {
  const inc = (d.pays || []).filter((p) => p.incontournable?.trim());
  const general = d.incontournable?.trim();
  return inc.length || general ? `<ul class="liste-simple">${general ? `<li>${esc(general)}</li>` : ''}${inc.map((p) => `<li><b>${esc(p.nom)} :</b> ${esc(p.incontournable)}</li>`).join('')}</ul>` : '<p class="aide">Rien de précis.</p>';
};

// Occasion, rythme et budget : ce qui change le plus la première proposition.
const htmlProfilDemande = (d) => {
  const l = [
    d.occasion ? ['Occasion', nomChoix(OCCASIONS, d.occasion)] : null,
    d.rythme ? ['Rythme', nomChoix(RYTHMES, d.rythme)] : null,
    d.budget ? ['Budget', d.budget === 'inconnu' ? 'Ne sait pas encore' : `${nomChoix(BUDGETS, d.budget)} / pers., vols compris`] : null,
  ].filter(Boolean);
  return l.length ? `<p class="mini-titre">Son profil</p><ul class="liste-simple">${l.map(([e, v]) => `<li><b>${esc(e)} :</b> ${esc(v)}</li>`).join('')}</ul>` : '';
};

function htmlDemandeVoyage(v) {
  const d = v.demande;
  return `
    <summary>${icone('inbox', { taille: 16 })}<b>Ce que veut le client</b><span class="aide">${[esc(d.nom), esc(nomChoix(OCCASIONS, d.occasion)), esc(voyageursDemande(d)), esc(NOM_STYLE[d.style] || ''), langueDemande(d), `demande du ${esc(dateCourte(d.envoyeLe))}`].filter(Boolean).join(', ')}</span>${icone('chevron-down', { taille: 16, classe: 'chevron' })}</summary>
    <div class="demande-grille">
      <div><p class="mini-titre">Envies <small>prévu / voulu</small></p>${htmlEnvies(d, prevusParCategorie(v))}</div>
      <div>${htmlProfilDemande(d)}<p class="mini-titre">À voir absolument</p>${htmlIncontournables(d)}
        ${d.message ? `<p class="mini-titre">Son message</p><p class="message-client">${esc(d.message)}</p>` : ''}</div>
      <div><p class="mini-titre">Ses dates</p>${htmlDatesDemande(d)}
        <p class="mini-titre">Le joindre</p><div class="contact-client">${htmlContact(d) || '<span class="aide">—</span>'}</div></div>
    </div>`;
}

async function creerDepuisDemande(d) {
  const v = nouveauVoyage();
  v.titre = `${d.pays.length ? d.pays.map((p) => p.nom).join(', ') : 'Destination à choisir'}, ${d.nom}`.slice(0, 90);
  v.client = d.nom;
  v.dateDebut = d.mode === 'total' ? d.depart || '' : d.pays.map((p) => p.debut).filter(Boolean).sort()[0] || '';
  v.voyageurs = d.voyageurs || 2;
  v.style = NOM_STYLE[d.style] ? d.style : 'moyen';
  // Juste une durée totale : on la partage également entre les pays (Raph ajuste ensuite).
  const n = d.pays.length;
  const parts = d.mode === 'total' ? d.pays.map((_, i) => Math.floor((d.duree || n) / n) + (i < (d.duree || n) % n ? 1 : 0)) : d.pays.map((p) => nuits(p.debut, p.fin));
  v.etapes = d.pays.map((p, i) => ({ id: db.nouvelId(), pays: p.nom, ville: '', jours: Math.max(1, parts[i]) }));
  v.notesPrivees = [
    `Demande reçue le ${dateCourte(d.envoyeLe)}.`,
    d.courriel ? `Courriel : ${d.courriel}` : '',
    d.telephone ? `Téléphone : ${d.telephone}` : '',
    d.langue === 'en' ? 'Le client a rempli la fiche en anglais.' : '',
    `Voyageurs : ${voyageursDemande(d)}.`,
    d.occasion ? `Occasion : ${nomChoix(OCCASIONS, d.occasion)}.` : '',
    d.rythme ? `Rythme : ${nomChoix(RYTHMES, d.rythme)}.` : '',
    d.budget && d.budget !== 'inconnu' ? `Budget : ${nomChoix(BUDGETS, d.budget)} par personne, vols compris.` : '',
    !d.pays.length ? `${destinationDemande(d)}. À toi de lui proposer des pays.` : '',
    d.mode === 'total' && !d.depart && d.mois ? `Départ souhaité : ${moisDemande(d)}.` : '',
    !d.style ? 'Style de voyage pas choisi (Confort mis par défaut).' : '',
    Object.entries(d.idees || {}).filter(([, l]) => l?.length).length ? `Idées cochées : ${Object.values(d.idees).flat().join(', ')}.` : '',
    d.mode === 'total' ? `Durée totale demandée : ${d.plage ? `${d.plage.replace('-', ' à ')} jours` : pluriel(d.duree || 0, 'jour')}, répartie également entre les pays (à ajuster).${d.repartition?.trim() ? ` Sa préférence : ${d.repartition.trim()}` : ''}` : '',
    d.message ? `Message : ${d.message}` : '',
  ].filter(Boolean).join('\n');
  v.demande = d;
  synchroniserJours(v);
  await sauver('voyages', v);
  return v;
}

async function pageDemande(code) {
  app.innerHTML = entete('Demande de voyage', 'Ouverture…');
  let d;
  try { d = await decoder(code); } catch (_) {
    app.innerHTML = `${entete('Demande de voyage', '')}
      <div class="panel vide-bloc">${premium.mascotte('oups', 84)}<b>Ce lien ne fonctionne pas</b><span>Il est peut-être coupé. Demande au client de te renvoyer son message en entier, ou colle-le dans « Fiche client ».</span><a class="btn" href="#/demandes">Aller à Fiche client</a></div>`;
    return;
  }
  const existe = voyageDeDemande(d);
  const total = joursDemande(d);
  app.innerHTML = `
    ${entete(`Demande de ${esc(d.nom)}`, `${esc(destinationDemande(d))}, ${[esc(nomChoix(OCCASIONS, d.occasion)), total ? pluriel(total, 'jour') : '', esc(voyageursDemande(d)), esc(NOM_STYLE[d.style] || ''), langueDemande(d)].filter(Boolean).join(', ')}`,
      existe ? `<a class="btn" href="#/voyage/${esc(existe.id)}">${icone('route', { taille: 15 })} Ouvrir le voyage</a>` : `<button class="btn" id="creer">${icone('plus', { taille: 15 })} Créer le voyage</button>`)}
    ${existe ? `<div class="encart"><span class="rond-ico">${icone('check', { taille: 18 })}</span><div><b>Le voyage existe déjà</b><p>Tu as déjà créé « ${esc(existe.titre)} » à partir de cette demande.</p></div><a class="btn" href="#/voyage/${esc(existe.id)}">Ouvrir</a></div>`
      : `<div class="encart"><span class="rond-ico">${icone('inbox', { taille: 18 })}</span><div><b>Nouvelle demande</b><p>Clique sur « Créer le voyage » : les pays, les jours et les envies du client y seront déjà. Tu n'auras qu'à choisir les villes et les endroits.</p></div><button class="btn" id="creer2">Créer le voyage</button></div>`}
    <div class="grille-2">
      <section class="panel">
        <div class="panel-tete"><h3>Ses dates</h3></div>
        ${htmlDatesDemande(d, true)}
        ${htmlProfilDemande(d)}
        <p class="mini-titre">Le joindre</p><div class="contact-client">${htmlContact(d) || '<span class="aide">—</span>'}</div>
      </section>
      <section class="panel">
        <div class="panel-tete"><h3>Ses envies</h3><span class="aide">nombre de fois pendant le voyage</span></div>
        ${htmlEnvies(d, null)}
        <p class="mini-titre">À voir absolument</p>${htmlIncontournables(d)}
        ${d.message ? `<p class="mini-titre">Son message</p><p class="message-client">${esc(d.message)}</p>` : ''}
      </section>
    </div>`;
  const creer = async () => {
    const deja = voyageDeDemande(d);
    const v = deja || await creerDepuisDemande(d);
    toast(deja ? 'Ce voyage existe déjà' : 'Voyage créé à partir de la demande');
    history.replaceState(null, '', `#/voyage/${v.id}`);
    router();
  };
  app.querySelectorAll('#creer, #creer2').forEach((b) => { b.onclick = creer; });
}

async function pageDemandes() {
  const courriel = await db.lireReglage('courrielFiche', '');
  const telFiche = await db.lireReglage('telFiche', '');
  const recues = etat.voyages.filter((v) => v.demande).sort((a, b) => (b.demande.envoyeLe || '').localeCompare(a.demande.envoyeLe || ''));
  app.innerHTML = `
    ${entete('Fiche client', '')}
    <div class="grille-2">
      <section class="panel">
        <div class="etape-titre"><span class="gros-num">1</span><div><h3>Envoie la fiche au client</h3><p>Copie ce lien et envoie-le par Messenger, texto ou courriel.</p></div></div>
        <label class="champ"><span>Nom du client <small>optionnel : un lien à son nom, déjà rempli avec son nom, qui le salue</small></span><input id="client-fiche" type="text" placeholder="Ex. : Marie Tremblay" autocomplete="off"></label>
        <label class="champ"><span>Ton courriel <small>optionnel : le client pourra te répondre en un clic</small></span><input id="courriel" type="email" value="${esc(courriel)}" placeholder="toi@exemple.com"></label>
        <label class="champ"><span>Ton numéro de cell <small>optionnel : le client pourra te l'envoyer par texto en un clic</small></span><input id="tel-fiche" type="tel" value="${esc(telFiche)}" placeholder="514 555-1234"></label>
        <label class="champ"><span>Langue de la fiche <small>le client peut aussi changer en haut de la fiche</small></span><select id="langue-fiche">
          <option value="">Selon son téléphone (français ou anglais)</option><option value="fr">Français</option><option value="en">English</option>
        </select></label>
        <div class="lien-fiche"><code id="lien">${esc(lienFiche(courriel, '', telFiche))}</code></div>
        <div class="rangee-btn">
          <button class="btn" id="copier">${icone('copy', { taille: 15 })} Copier le lien</button>
          <a class="btn ghost" id="voir" href="${esc(lienFiche(courriel, '', telFiche))}" target="_blank" rel="noopener">${icone('eye', { taille: 15 })} Voir la fiche</a>
          <a class="btn ghost" href="${esc(lienFiche(courriel).replace('demande.html', 'demande.html?installer=1').replace('html?installer=1?', 'html?installer=1&'))}" target="_blank" rel="noopener">${icone('download', { taille: 15 })} Mettre la fiche sur mon ordi</a>
        </div>
      </section>
      <section class="panel">
        <div class="etape-titre"><span class="gros-num">2</span><div><h3>Tu as reçu une réponse ?</h3><p>Clique sur le lien dans le message du client. Ou colle tout son message ici.</p></div></div>
        <label class="champ"><span>Message du client</span><textarea id="colle" rows="4" placeholder="Colle ici le courriel ou le message reçu"></textarea></label>
        <div class="rangee-btn"><button class="btn" id="ouvrir">${icone('inbox', { taille: 15 })} Ouvrir la demande</button></div>
      </section>
    </div>
    <h2 class="titre-section">Demandes reçues <small>${pluriel(recues.length, 'voyage créé', 'voyages créés')} à partir d'une fiche</small></h2>
    ${recues.length ? `<section class="panel"><table class="tableau"><thead><tr><th>Client</th><th>Pays</th><th>Départ</th><th>Reçue le</th><th class="num">Endroits</th></tr></thead><tbody>
      ${recues.map((v) => `<tr class="cliquable" data-ouvrir="${esc(v.id)}"><td><b>${esc(v.client || v.demande.nom)}</b></td><td>${esc(v.demande.pays.length ? v.demande.pays.map((p) => p.nom).join(', ') : v.demande.regions?.join(', ') || 'À décider')}</td><td>${esc(dateCourte(v.dateDebut))}</td><td>${esc(dateCourte(v.demande.envoyeLe))}</td><td class="num">${nbEndroits(v)}</td></tr>`).join('')}
      </tbody></table></section>` : `<div class="panel vide-bloc">${premium.mascotte('attend', 84)}<b>Aucune demande pour l’instant</b><span>Elles arrivent ici toutes seules.</span></div>`}`;
  const champ = app.querySelector('#courriel');
  const langue = app.querySelector('#langue-fiche');
  const champTel = app.querySelector('#tel-fiche');
  const champClient = app.querySelector('#client-fiche');
  const lienActuel = () => lienFiche(champ.value.trim(), langue.value, champTel.value.trim(), champClient.value.trim());
  champTel.oninput = () => maj();
  champTel.onchange = () => db.ecrireReglage('telFiche', champTel.value.trim());
  const maj = () => { const l = lienActuel(); app.querySelector('#lien').textContent = l; app.querySelector('#voir').href = l; };
  champ.oninput = maj;
  champClient.oninput = () => maj();
  langue.onchange = maj;
  champ.onchange = () => db.ecrireReglage('courrielFiche', champ.value.trim());
  // Un nouveau lien unique à chaque Copier : la demande du client arrivera toute seule ici.
  app.querySelector('#copier').onclick = async () => {
    const { lien, url } = liensDemande.preparerLien(new URL('../', location.href).href, { client: champClient.value, pour: champ.value.trim(), tel: champTel.value.trim(), langue: langue.value });
    db.ecrireReglage('courrielFiche', champ.value.trim());
    db.ecrireReglage('telFiche', champTel.value.trim());
    try { await navigator.clipboard.writeText(url); toast(`Nouveau lien copié${lien.client ? ` pour ${lien.client}` : ''}`); } catch (_) { prompt('Copie ce lien :', url); }
    await liensDemande.garderLien(lien);
    etat.liens = (await db.tous('liens')).filter((l) => !l.efface);
  };
  app.querySelector('#ouvrir').onclick = () => {
    const c = extraireCode(app.querySelector('#colle').value);
    if (!c) { toast('Aucune demande trouvée dans ce texte'); return; }
    location.hash = `#/demande/${c}`;
  };
  app.querySelectorAll('[data-ouvrir]').forEach((tr) => { tr.onclick = () => { location.hash = `#/voyage/${tr.dataset.ouvrir}`; }; });
}

// ---------- Vue d'ensemble ----------
function tuileVoyage(v) {
  const photo = photoCouverture(v);
  const { total } = coutVoyage(v);
  return `
    <a class="tile avec-menu" href="#/voyage/${esc(v.id)}" data-voyage="${esc(v.id)}">
      <span class="tile-menu">${boutonMenu()}</span>
      <div class="cv">
        ${photo ? `<img data-photo="${esc(photo)}" alt="">` : `<span class="none">${icone('route', { taille: 30, epaisseur: 1.5 })}</span>`}
        ${v.vendu ? '<span class="badge ok">Vendu</span>' : v.modele ? '<span class="badge">Modèle</span>' : v.client ? `<span class="badge">${esc(v.client)}</span>` : ''}
      </div>
      <div class="tb">
        <div class="tn">${esc(v.titre)}</div>
        <div class="troute">${esc(itineraire(v) || 'Parcours à faire')}</div>
        <div class="stats">
          <div class="stat"><b>${v.jours.length}</b><span>jours</span></div>
          <div class="stat"><b>${nbEndroits(v)}</b><span>endroits</span></div>
          <div class="stat"><b>${total ? formatCAD(total) : '—'}</b><span>coût estimé</span></div>
        </div>
      </div>
    </a>`;
}


// Le projet expliqué en 30 secondes (pour Philippe, un client, un futur contributeur).
// « À faire » : ce qui attend Raph, en un coup d'œil. Rien n'attend : les astuces pour aller vite.
function blocAFaire() {
  const clientsIds = new Set(etat.carnets.map((c) => c.id));
  const demandes = etat.liens.filter((l) => l.code && !(l.carnetId && clientsIds.has(l.carnetId))).length;
  const enCours = etat.carnets.filter((c) => c.actif).length;
  const aVal = aValider().length;
  const du = etat.contributeurs.reduce((n, c) => n + bilanContributeur(c).du, 0);
  const carte = (href, ico, n, texte, sous, chaud) => `<a class="a-faire ${chaud ? 'chaud' : ''}" href="${href}"><span class="a-faire-ico">${icone(ico, { taille: 17 })}</span><span><span class="af-ligne"><b>${n}</b> ${esc(texte)}</span><small>${esc(sous)}</small></span>${icone('chevron-right', { taille: 16 })}</a>`;
  const cartes = [
    demandes && carte('#/clients', 'inbox', demandes, demandes > 1 ? 'demandes à traiter' : 'demande à traiter', 'Créer le client ou supprimer', true),
    enCours && carte('#/clients', 'users', enCours, enCours > 1 ? 'clients en cours' : 'client en cours', 'Leur voyage, leur page, leurs choix'),
    aVal && carte('#/a-valider', 'scan-search', aVal, aVal > 1 ? 'endroits à valider' : 'endroit à valider', 'Envoyés par tes éclaireurs', true),
    du > 0 && carte('#/contributeurs/paiements', 'wallet', formatArgent(du), 'à payer', 'Missions terminées', true),
  ].filter(Boolean);
  if (cartes.length) return `<div class="a-faire-grille">${cartes.join('')}</div>`;
  // L'astuce des raccourcis : seulement les 5 premières fois qu'on ouvre le Studio, ensuite elle ne prend plus de place.
  if (vuesAstuce() > 5) return '';
  return `<div class="astuces">${icone('lightbulb', { taille: 16 })}<span><b>Astuce :</b> <kbd>Ctrl</kbd> <kbd>K</kbd> pour tout trouver, <b>clic droit</b> sur n'importe quoi pour ses actions, <kbd>?</kbd> pour les raccourcis.</span></div>`;
}

function vuesAstuce() {
  try {
    let n = Number(localStorage.getItem('studio-astuce-vues')) || 0;
    if (!sessionStorage.getItem('studio-astuce-comptee')) { n += 1; localStorage.setItem('studio-astuce-vues', String(n)); sessionStorage.setItem('studio-astuce-comptee', '1'); }
    return n;
  } catch (_) { return 0; }
}

function pageAccueil() {
  const tries = [...etat.voyages].sort((a, b) => (b.modifieLe || '').localeCompare(a.modifieLe || ''));
  const modeles = tries.filter((v) => v.modele);
  const clients = tries.filter((v) => !v.modele && clientDuVoyage(v)?.actif !== false);
  const utilisables = endroitsUtilisables();
  const pays = uniques(utilisables.map((e) => e.pays));
  const villes = uniques(utilisables.map((e) => `${e.pays}|${e.ville}`));
  const vendus = etat.voyages.filter((v) => v.vendu);
  const ventes = vendus.reduce((n, v) => n + nombre(v.prixVente), 0);
  app.innerHTML = `
    ${entete('Accueil', '', `<button class="btn ghost" id="nouveau-client-accueil">${icone('user-plus', { taille: 15 })} Nouveau client</button><button class="btn" id="nouveau">${icone('plus', { taille: 15 })} Nouveau voyage</button>`)}
    ${blocAFaire()}
    <div class="kpis kpis-3">
      <div class="kpi"><span>${icone('map-pin', { taille: 15 })} Endroits</span><b>${utilisables.length}</b><small>${pluriel(villes.length, 'ville')}, ${pluriel(pays.length, 'pays', 'pays')}</small></div>
      <div class="kpi"><span>${icone('route', { taille: 15 })} Voyages</span><b>${clients.length}</b><small>${pluriel(modeles.length, 'modèle réutilisable', 'modèles réutilisables')}</small></div>
      <a class="kpi" href="#/ventes"><span>${icone('banknote', { taille: 15 })} Ventes</span><b>${formatCAD(ventes)}</b><small>${pluriel(vendus.length, 'itinéraire vendu', 'itinéraires vendus')}</small></a>
    </div>
    ${etat.endroits.length ? '' : `
      <div class="encart">
        <span class="rond-ico">${icone('upload', { taille: 18 })}</span>
        <div><b>Importer mes endroits</b><p>Branche le cell dans Mes données, ou importe une copie de sauvegarde.</p></div>
        <a class="btn" href="#/donnees">Importer</a>
      </div>`}
    <h2 class="titre-section">Voyages clients</h2>
    <div class="tiles">${clients.map(tuileVoyage).join('') || `<button class="tile tile-vide" id="nouveau2">${icone('plus', { taille: 22 })}<span>Créer ton premier voyage</span></button>`}</div>
    ${modeles.length ? `
      <h2 class="titre-section">Modèles réutilisables</h2>
      <div class="tiles">${modeles.map(tuileVoyage).join('')}</div>` : ''}`;
  app.querySelector('#nouveau').onclick = creerVoyage;
  app.querySelector('#nouveau-client-accueil').onclick = () => formulaireClient();
  const n2 = app.querySelector('#nouveau2');
  if (n2) n2.onclick = creerVoyage;
  afficherPhotos(app);
}

// ---------- Clients : la même liste que sur le cell ----------
// En cours en haut, les demandes reçues à traiter au-dessus, les archivés à part.
const lienPageClient = (c) => carnets.lienApercu(lienClient(new URL('../', location.href).href, c.id, c.cle));
const destinationClient = (c) => {
  const v = voyageDuCarnet(c);
  return [c.ville, c.pays].filter(Boolean).join(', ') || (v ? itineraire(v) : '') || '';
};
const dateCourteSansAn = (t) => (t ? new Date(t).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' }) : '');

// Enregistre la fiche du client (le cell la reçoit). Sa page en ligne suit si elle existe déjà.
async function sauverClient(c) {
  c.modifieLe = new Date().toISOString();
  await db.ecrire('carnets', c);
  etat.carnets = etat.carnets.filter((x) => x.id !== c.id).concat(c);
  sync.marquer(sync.cheminCarnet(c.id));
  if (c.publication?.publieLe) carnets.publierBientot(c.id);
}

// Nouveau voyage pour un client (premier voyage, ou il revient pour un autre).
async function nouveauVoyagePour(c) {
  const v = nouveauVoyage();
  const nom = nomDuClient(c);
  Object.assign(v, { titre: `Voyage de ${nom}${c.ville ? `, ${c.ville}` : c.pays ? `, ${c.pays}` : ''}`, client: c.client?.nom || c.client?.prenom || '', carnetId: c.id });
  if (c.ville || c.pays) { v.etapes = [{ id: db.nouvelId(), pays: c.pays || '', ville: c.ville || '', jours: 3 }]; synchroniserJours(v); }
  await sauver('voyages', v);
  return v;
}

function formulaireClient(c = null) {
  const cl = c?.client || {};
  ouvrirModale(c ? 'Modifier le client' : 'Nouveau client', `
    <div class="form-grille">
      <label class="champ large"><span>Nom du client</span><input name="nom" required value="${esc(cl.nom || cl.prenom || '')}" placeholder="Ex. : Julie Tremblay"></label>
      <label class="champ"><span>Courriel</span><input name="courriel" type="email" value="${esc(cl.courriel || '')}"></label>
      <label class="champ"><span>Téléphone</span><input name="tel" type="tel" value="${esc(cl.tel || '')}"></label>
      <label class="champ"><span>Ville <small>optionnel</small></span><input name="ville" value="${esc(c?.ville || '')}" placeholder="Ex. : Lisbonne"></label>
      <label class="champ"><span>Pays <small>optionnel</small></span><input name="pays" value="${esc(c?.pays || '')}" placeholder="Ex. : Portugal"></label>
    </div>
    ${c ? '' : '<p class="aide">Le client apparaît aussi sur ton cell, avec son voyage ici.</p>'}`, async (val) => {
    const nom = val.nom.trim();
    if (!nom) return false;
    const fiche = c || carnets.nouveauCarnet();
    fiche.client = { ...(fiche.client || {}), nom, prenom: nom.split(/\s+/)[0], courriel: val.courriel.trim(), tel: val.tel.trim() };
    fiche.ville = val.ville.trim();
    fiche.pays = val.pays.trim();
    await sauverClient(fiche);
    if (!c) { await nouveauVoyagePour(fiche); toast('Client créé (aussi sur le cell)', { ton: 'ok' }); location.hash = `#/fiche/${fiche.id}`; return true; }
    toast('Client modifié');
    router();
    return true;
  }, { ok: c ? 'Enregistrer' : 'Créer le client' });
}

// Supprimer sans fenêtre « Es-tu sûr ? » : ça disparaît tout de suite, une barre « Annuler » reste 5 s,
// et c'est vraiment effacé ensuite (ou dès qu'on ferme le Studio).
const effacementsEnAttente = new Set();
function effacerAvecAnnuler(message, effacer, remettre, { redessiner = router } = {}) {
  premium.vibrer('fort');
  let fait = false;
  const final = async () => { if (fait) return; fait = true; effacementsEnAttente.delete(final); await effacer(); };
  effacementsEnAttente.add(final);
  toast(message, { annuler: () => { if (fait) return; fait = true; effacementsEnAttente.delete(final); remettre(); redessiner(); }, quandExpire: final });
}
const viderEffacements = () => { for (const f of [...effacementsEnAttente]) f(); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') viderEffacements(); });
window.addEventListener('pagehide', viderEffacements);

function confirmerSuppressionClient(c, apres = '#/clients') {
  const avant = { carnets: etat.carnets, voyages: etat.voyages, liens: etat.liens };
  etat.carnets = etat.carnets.filter((x) => x.id !== c.id);
  etat.voyages = etat.voyages.filter((x) => x.carnetId !== c.id);
  etat.liens = etat.liens.filter((x) => x.carnetId !== c.id && x.id !== c.lienId);
  const nom = nomDuClient(c);
  effacerAvecAnnuler(`${nom.length > 26 ? `${nom.slice(0, 25)}…` : nom} supprimé`,
    () => supprimerClient(c, { voyages: avant.voyages, liens: avant.liens }),
    () => { etat.carnets = etat.carnets.concat(c); etat.voyages = etat.voyages.concat(avant.voyages.filter((x) => x.carnetId === c.id)); etat.liens = etat.liens.concat(avant.liens.filter((x) => x.carnetId === c.id || x.id === c.lienId)); });
  if (location.hash === apres) router(); else location.hash = apres;
}

// Une demande reçue devient un client : sa fiche (aussi sur le cell) et son voyage, déjà rempli.
async function clientDepuisDemandeStudio(l) {
  const d = await decoder(l.code);
  const v = voyageDeDemande(d) || await creerDepuisDemande(d);
  v.lienId = l.id;
  const c = clientDuVoyage(v) || await creerClientPour(v);
  if (!c.lienId) { c.lienId = l.id; await sauverClient(c); }
  await sauver('voyages', v);
  const frais = (await db.lire('liens', l.id)) || l;
  frais.carnetId = c.id;
  frais.modifieLe = new Date().toISOString();
  await db.ecrire('liens', frais);
  sync.marquer(sync.cheminLien(frais.id));
  etat.liens = (await db.tous('liens')).filter((x) => !x.efface);
  return c;
}

async function pageClientsStudio(voirArchives = false) {
  const courriel = await db.lireReglage('courrielFiche', '');
  const telFiche = await db.lireReglage('telFiche', '');
  const tries = [...etat.carnets].sort((a, b) => (b.modifieLe || '').localeCompare(a.modifieLe || ''));
  const enCours = tries.filter((c) => c.actif);
  const archives = tries.filter((c) => !c.actif);
  const montres = voirArchives ? archives : enCours;
  const clientsIds = new Set(etat.carnets.map((c) => c.id));
  // Demandes reçues pas encore devenues clients, et liens envoyés jamais remplis.
  const demandes = etat.liens.filter((l) => l.code && !(l.carnetId && clientsIds.has(l.carnetId))).sort((a, b) => (b.recuLe || '').localeCompare(a.recuLe || ''));
  const enAttente = etat.liens.filter((l) => !l.code && !l.carnetId).sort((a, b) => (b.creeLe || '').localeCompare(a.creeLe || ''));
  const resumes = new Map();
  for (const l of demandes) {
    try { const d = await decoder(l.code); resumes.set(l.id, { nom: d.nom || l.nom || l.client || 'Sans nom', dest: d.pays?.length ? d.pays.map((p) => p.nom).join(', ') : d.regions?.join(', ') || 'Destination à décider', jours: joursDemande(d) }); } catch (_) { resumes.set(l.id, { nom: l.nom || l.client || 'Sans nom', dest: 'Demande illisible', jours: 0 }); }
  }
  app.innerHTML = `
    ${entete(voirArchives ? 'Clients archivés' : 'Clients', voirArchives ? `${pluriel(archives.length, 'client archivé', 'clients archivés')} : leurs données sont gardées. « Ressortir » pour un nouveau voyage.` : `${pluriel(enCours.length, 'client en cours', 'clients en cours')}${archives.length ? `, ${pluriel(archives.length, 'archivé', 'archivés')}` : ''}. La même liste que sur ton cell.`,
      voirArchives ? `<a class="btn ghost" href="#/clients">${icone('chevron-left', { taille: 15 })} Clients en cours</a>` : `<button class="btn" id="nouveau-client">${icone('user-plus', { taille: 15 })} Nouveau client</button>`)}
    ${!voirArchives && demandes.length ? `
      <section class="panel">
        <div class="panel-tete"><h3>${icone('inbox', { taille: 15 })} Demandes reçues <span class="n-pastille">${demandes.length}</span></h3><span class="aide">Un formulaire rempli. Crée le client, ou supprime si c'était un test.</span></div>
        <table class="tableau"><thead><tr><th>Nom</th><th>Destination</th><th>Reçue le</th><th></th></tr></thead><tbody>
          ${demandes.map((l) => { const r = resumes.get(l.id); return `<tr class="avec-menu" data-lien="${esc(l.id)}">
            <td><b>${esc(r.nom)}</b>${l.essai ? ' <span class="etiq">Test</span>' : ''}</td>
            <td>${esc(r.dest)}${r.jours ? `, ${pluriel(r.jours, 'jour')}` : ''}</td>
            <td>${esc(dateCourteSansAn(l.recuLe))}</td>
            <td class="actions-ligne"><button class="btn sm" data-creer-client="${esc(l.id)}">${icone('user-plus', { taille: 14 })} Créer le client</button>
              <a class="btn ghost sm" href="#/demande/${esc(l.code)}">${icone('eye', { taille: 14 })} Voir</a>
              <button class="ico-btn" data-oublier="${esc(l.id)}" title="Supprimer cette demande" aria-label="Supprimer cette demande">${icone('trash-2', { taille: 15 })}</button>${boutonMenu()}</td>
          </tr>`; }).join('')}
        </tbody></table>
      </section>` : ''}
    ${montres.length ? `<section class="panel"><table class="tableau tableau-clients"><thead><tr><th>Client</th><th>Destination</th><th>Voyage</th><th></th></tr></thead><tbody>
      ${montres.map((c) => {
        const vs = voyagesDuClient(c);
        const v = vs[0];
        return `<tr class="cliquable avec-menu" tabindex="0" data-fiche="${esc(c.id)}" data-client="${esc(c.id)}">
          <td><b>${esc(nomDuClient(c))}</b>${v?.vendu ? ' <span class="etiq ok">Vendu</span>' : ''}${c.client?.courriel ? `<br><small class="doux">${esc(c.client.courriel)}</small>` : ''}</td>
          <td>${esc(destinationClient(c)) || '<span class="aide">—</span>'}</td>
          <td>${v ? `<a class="btn ghost sm" href="#/voyage/${esc(v.id)}">${icone('route', { taille: 14 })} Ouvrir</a>${vs.length > 1 ? ` <span class="aide">+${vs.length - 1}</span>` : ''}` : '<span class="aide">—</span>'}</td>
          <td class="actions-ligne">
            ${voirArchives ? `<button class="btn ghost sm" data-ressortir="${esc(c.id)}">${icone('refresh-cw', { taille: 14 })} Ressortir</button>` : `<button class="ico-btn" data-archiver="${esc(c.id)}" title="Archiver (deal fini, tout est gardé)" aria-label="Archiver">${icone('archive', { taille: 15 })}</button>`}
            <button class="ico-btn" data-supprimer="${esc(c.id)}" title="Supprimer partout" aria-label="Supprimer">${icone('trash-2', { taille: 15 })}</button>
            ${boutonMenu()}
          </td>
        </tr>`;
      }).join('')}
      </tbody></table></section>` : `<div class="panel vide-bloc">${premium.mascotte('attend', 84)}<b>${voirArchives ? 'Aucun client archivé' : 'Aucun client en cours'}</b></div>`}
    ${!voirArchives && archives.length ? `<p class="lien-archives"><a class="btn ghost" href="#/clients/archives">${icone('archive', { taille: 15 })} Voir les archivés (${archives.length})</a></p>` : ''}
    ${voirArchives ? '' : `
    <section class="panel nouveau-client">
      <div class="panel-tete"><h3>${icone('send', { taille: 15 })} Envoyer le formulaire de demande</h3></div>
      <div class="rangee-btn">
        <input id="nom-client" type="text" placeholder="Nom du client" autocomplete="off">
        <button class="btn" id="copier-lien-client">${icone('copy', { taille: 15 })} Copier son lien</button>
        <button class="btn ghost" id="copier-lien-public">${icone('link', { taille: 15 })} Lien public</button>
      </div>
      ${enAttente.length ? `<details class="liens-attente"><summary>${pluriel(enAttente.length, 'lien envoyé', 'liens envoyés')}, pas encore rempli${enAttente.length > 1 ? 's' : ''}</summary>
        <ul class="liste-simple">${enAttente.map((l) => `<li class="avec-menu" data-lien-attente="${esc(l.id)}"><b>${esc(l.client || 'Sans nom')}</b>, envoyé le ${esc(dateCourteSansAn(l.creeLe))} <button class="ico-btn" data-oublier="${esc(l.id)}" title="Supprimer ce lien" aria-label="Supprimer ce lien">${icone('trash-2', { taille: 14 })}</button></li>`).join('')}</ul>
      </details>` : ''}
    </section>`}`;
  const parId = (id) => etat.carnets.find((c) => c.id === id);
  app.querySelector('#nouveau-client')?.addEventListener('click', () => formulaireClient());
  app.querySelectorAll('[data-fiche]').forEach((tr) => {
    tr.onclick = (ev) => { if (ev.target.closest('a, button')) return; location.hash = `#/fiche/${tr.dataset.fiche}`; };
    tr.onkeydown = (ev) => { if (ev.key === 'Enter' && ev.target === tr) location.hash = `#/fiche/${tr.dataset.fiche}`; };
  });
  app.querySelectorAll('[data-archiver]').forEach((b) => { b.onclick = async () => { const c = parId(b.dataset.archiver); await archiverClient(c, true); toast('Client archivé', { annuler: async () => { await archiverClient(c, false); router(); } }); router(); }; });
  app.querySelectorAll('[data-ressortir]').forEach((b) => { b.onclick = async () => { await archiverClient(parId(b.dataset.ressortir), false); toast('Client ressorti'); location.hash = `#/fiche/${b.dataset.ressortir}`; }; });
  app.querySelectorAll('[data-supprimer]').forEach((b) => { b.onclick = () => confirmerSuppressionClient(parId(b.dataset.supprimer)); });
  app.querySelectorAll('[data-creer-client]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try { const c = await clientDepuisDemandeStudio(etat.liens.find((l) => l.id === b.dataset.creerClient)); toast('Client créé (aussi sur le cell)', { ton: 'ok' }); location.hash = `#/fiche/${c.id}`; } catch (_) { b.disabled = false; toast('Demande illisible : supprime-la', { ton: 'erreur' }); }
    };
  });
  app.querySelectorAll('[data-oublier]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.oublier;
      const l = etat.liens.find((x) => x.id === id);
      etat.liens = etat.liens.filter((x) => x.id !== id);
      effacerAvecAnnuler('Demande supprimée', () => liensDemande.oublierLien(id), () => { if (l) etat.liens = etat.liens.concat(l); });
      router();
    };
  });
  if (voirArchives) return;
  app.querySelector('#copier-lien-public').onclick = async () => {
    const url = new URL('../demande.html', location.href).href;
    try { await navigator.clipboard.writeText(url); toast('Lien public copié', { ton: 'ok' }); } catch (_) { prompt('Copie ce lien :', url); }
  };
  app.querySelector('#copier-lien-client').onclick = async () => {
    const champNom = app.querySelector('#nom-client');
    const { lien, url } = liensDemande.preparerLien(new URL('../', location.href).href, { client: champNom.value, pour: courriel, tel: telFiche });
    try { await navigator.clipboard.writeText(url); toast(`Nouveau lien copié${lien.client ? ` pour ${lien.client}` : ''}`); } catch (_) { prompt('Copie ce lien :', url); }
    await liensDemande.garderLien(lien);
    etat.liens = (await db.tous('liens')).filter((l) => !l.efface);
    pageClientsStudio();
  };
}

// ---------- La fiche d'un client : tout au même endroit, et tous les boutons ----------
async function pageFicheClient(id) {
  const c = etat.carnets.find((x) => x.id === id);
  if (!c) { toast('Ce client n’existe plus'); location.hash = '#/clients'; return; }
  const vs = voyagesDuClient(c);
  const cl = c.client || {};
  const l = etat.liens.find((x) => x.id === c.lienId || x.carnetId === c.id);
  let d = null;
  try { d = l?.code ? await decoder(l.code) : vs.find((v) => v.demande)?.demande || null; } catch (_) { d = null; }
  const lien = lienClient(new URL('../', location.href).href, c.id, c.cle);
  app.innerHTML = `
    ${entete(esc(nomDuClient(c)), `${c.actif ? 'En cours' : 'Archivé : tout est gardé'}${destinationClient(c) ? ` · ${esc(destinationClient(c))}` : ''}`, `
      <a class="btn ghost sm" href="#/clients${c.actif ? '' : '/archives'}">${icone('chevron-left', { taille: 14 })} Clients</a>
      <button class="btn ghost sm" id="modifier">${icone('pencil', { taille: 14 })} Modifier</button>
      <button class="btn ghost sm" id="archiver">${icone(c.actif ? 'archive' : 'refresh-cw', { taille: 14 })} ${c.actif ? 'Archiver' : 'Ressortir'}</button>
      <button class="btn danger sm" id="supprimer">${icone('trash-2', { taille: 14 })} Supprimer</button>`)}
    <div class="grille-2">
      <section class="panel">
        <div class="panel-tete"><h3>${icone('route', { taille: 15 })} ${vs.length > 1 ? 'Ses voyages' : 'Son voyage'}</h3></div>
        ${vs.length ? `<ul class="voyages-client">${vs.map((v) => `<li><a href="#/voyage/${esc(v.id)}" data-voyage="${esc(v.id)}"><b>${esc(v.titre)}</b><span>${esc([itineraire(v), v.dateDebut && dateCourte(v.dateDebut), pluriel(v.jours.length, 'jour')].filter(Boolean).join(' · '))}</span>${v.vendu ? '<span class="etiq ok">Vendu</span>' : ''}${icone('chevron-right', { taille: 16 })}</a></li>`).join('')}</ul>` : '<p class="aide">Pas encore de voyage.</p>'}
        <div class="rangee-btn" style="margin-top:12px"><button class="btn" id="nouveau-voyage">${icone('plus', { taille: 15 })} ${vs.length ? 'Nouveau voyage pour ce client' : 'Créer son voyage'}</button></div>
        ${c.actif ? '' : '<p class="aide">Il revient pour un autre voyage ? « Nouveau voyage » le ressort tout seul, avec ses coordonnées.</p>'}
      </section>
      <section class="panel">
        <div class="panel-tete"><h3>${icone('user', { taille: 15 })} Coordonnées</h3></div>
        <div class="contact-client">${[
          cl.courriel ? `<a href="mailto:${esc(cl.courriel)}">${icone('mail', { taille: 14 })} ${esc(cl.courriel)}</a>` : '',
          cl.tel ? `<a href="tel:${esc(String(cl.tel).replace(/[^\d+]/g, ''))}">${icone('phone', { taille: 14 })} ${esc(cl.tel)}</a>` : '',
        ].filter(Boolean).join('') || '<span class="aide">Aucune. « Modifier » pour ajouter son courriel ou son téléphone.</span>'}</div>
        <p class="mini-titre">Sa page en direct</p>
        <div class="rangee-btn">
          <a class="btn ghost sm" href="#/carnet/${esc(c.id)}">${icone('clock', { taille: 14 })} À venir (${pluriel(c.items.length, 'endroit')})</a>
          <a class="btn ghost sm" href="${esc(lienPageClient(c))}" target="_blank" rel="noopener">${icone('eye', { taille: 14 })} Voir sa page</a>
          <button class="btn ghost sm" id="copier-lien">${icone('copy', { taille: 14 })} Copier son lien</button>
        </div>
      </section>
    </div>
    ${d ? `<section class="panel">
      <div class="panel-tete"><h3>${icone('inbox', { taille: 15 })} Sa demande</h3><span class="aide">reçue le ${esc(dateCourte(d.envoyeLe || l?.recuLe))}</span></div>
      <p><b>${esc(destinationDemande(d))}</b>, ${[nomChoix(OCCASIONS, d.occasion), joursDemande(d) ? pluriel(joursDemande(d), 'jour') : '', voyageursDemande(d), NOM_STYLE[d.style] || ''].filter(Boolean).map(esc).join(', ')}</p>
      ${d.message ? `<p class="message-client">${esc(d.message)}</p>` : ''}
      ${l?.code ? `<a class="btn ghost sm" href="#/demande/${esc(l.code)}">${icone('eye', { taille: 14 })} Voir toute la demande</a>` : ''}
    </section>` : ''}`;
  app.querySelector('#modifier').onclick = () => formulaireClient(c);
  app.querySelector('#archiver').onclick = async () => { await archiverClient(c, c.actif); toast(c.actif ? 'Client ressorti' : 'Client archivé', { annuler: async () => { await archiverClient(c, c.actif); router(); } }); router(); };
  app.querySelector('#supprimer').onclick = () => confirmerSuppressionClient(c);
  app.querySelector('#nouveau-voyage').onclick = async () => {
    if (!c.actif) await archiverClient(c, false);
    const v = await nouveauVoyagePour(c);
    toast('Voyage créé', { ton: 'ok' });
    location.hash = `#/voyage/${v.id}`;
  };
  app.querySelector('#copier-lien').onclick = async () => {
    try { await navigator.clipboard.writeText(lien); toast('Lien copié', { ton: 'ok' }); } catch (_) { prompt('Copie ce lien :', lien); }
  };
}

// ---------- Un voyage sur mesure en direct : ce qui part au client, et ses réglages ----------
async function pageCarnetStudio(id) {
  const c = await db.lire('carnets', id);
  if (!c) { location.hash = '#/'; return; }
  const prenom = c.client?.prenom || 'ton client';
  const parId = avecEssai(etat.endroits);
  const lien = lienClient(new URL('../', location.href).href, c.id, c.cle);
  const aAjouter = aVenir.endroitsAAjouter(c, parId);
  app.innerHTML = `
    ${entete(`Voyage de ${esc(prenom)}`, `${esc(c.ville || 'Ville à choisir')} · ${esc(aVenir.resumeReglages(c))}`, `<a class="btn ghost sm" href="#/">${icone('chevron-left', { taille: 14 })} Accueil</a>`)}
    <div class="grille-2 carnet-studio-page">
      <section class="panel" id="a-venir">
        <div class="panel-tete"><h3>${icone('clock', { taille: 15 })} À venir</h3></div>
        ${aVenir.blocAVenir(c, parId, { prenom, montrer: 6 })}
        <div class="rangee-btn" style="margin-top:12px">
          ${aAjouter.length ? `<button class="btn" id="ajouter-tous">${icone('plus', { taille: 15 })} Ajouter mes ${aAjouter.length} endroit${aAjouter.length > 1 ? 's' : ''}${c.ville ? ` de ${esc(c.ville)}` : ''}</button>` : ''}
          <button class="btn ghost" id="ajouter-un">${icone('plus', { taille: 15 })} Ajouter un endroit</button>
        </div>
      </section>
      <div class="av-colonne">
        <section class="panel" id="envoi">
          <div class="panel-tete"><h3>${icone('settings', { taille: 15 })} Réglages d'envoi</h3></div>
          ${aVenir.blocReglages(c)}
        </section>
        <section class="panel">
          <div class="panel-tete"><h3>${icone('lock', { taille: 15 })} Le lien privé de ${esc(prenom)}</h3></div>
          <div class="lien-fiche"><code>${esc(lien.replace(/#.*/, '#…'))}</code></div>
          <div class="rangee-btn">
            <button class="btn" id="copier-lien">${icone('copy', { taille: 15 })} Copier son lien</button>
            <a class="btn ghost" href="${esc(carnets.lienApercu(lien))}" target="_blank">${icone('eye', { taille: 15 })} Voir sa page</a>
          </div>
        </section>
      </div>
    </div>`;
  afficherPhotos(app);
  const recharger = () => { if (location.hash === `#/carnet/${id}`) pageCarnetStudio(id); };
  const sauver = async () => {
    await carnets.enregistrer(c);
    etat.carnets = etat.carnets.filter((x) => x.id !== c.id).concat(c);
  };
  const editerMot = (i) => new Promise((ok) => {
    ouvrirModale('Petit conseil pour le client', `<p>Une phrase courte et pratique. Ex. : « Vas-y au coucher du soleil. »</p><textarea name="mot" rows="3">${esc(i.mot)}</textarea>`, (v) => { ok(v.mot || ''); });
  });
  const choisirEndroit = ({ titre, options }) => new Promise((ok) => {
    ouvrirModale(esc(titre), `
      <input type="search" class="chercher-av" placeholder="Chercher un endroit" autocomplete="off">
      <div class="choix-av">${options.map((o) => `<button type="button" class="ligne-av" data-v="${esc(o.id)}" data-nom="${esc(`${o.nom} ${o.detail}`.toLowerCase())}"><b>${esc(o.nom)}</b><span>${esc(o.detail)}</span></button>`).join('')}</div>`, () => { ok(null); }, { ok: 'Fermer' });
    const m = modale;
    m.querySelector('.chercher-av').oninput = (ev) => { const q = ev.target.value.trim().toLowerCase(); m.querySelectorAll('.ligne-av').forEach((b) => { b.hidden = q && !b.dataset.nom.includes(q); }); };
    m.querySelectorAll('.ligne-av').forEach((b) => { b.onclick = () => { fermerModale(); ok(b.dataset.v); }; });
  });
  aVenir.brancherAVenir(app.querySelector('#a-venir'), c, parId, { sauver, recharger, choisirEndroit, editerMot, ajouterItem: carnets.ajouterItem, toast });
  aVenir.brancherReglages(app.querySelector('#envoi'), c, { sauver, recharger });
  const tous = app.querySelector('#ajouter-tous');
  if (tous) tous.onclick = async () => { for (const e of aAjouter) carnets.ajouterItem(c, e.id); await sauver(); toast('Ajoutés à sa file', { ton: 'ok' }); recharger(); };
  app.querySelector('#ajouter-un').onclick = async () => {
    const dans = new Set(c.items.map((i) => i.endroitId));
    const libres = etat.endroits.filter((e) => !dans.has(e.id) && !e.contributeurId).sort((a, b) => ((b.ville || '') === c.ville) - ((a.ville || '') === c.ville) || (b.creeLe || '').localeCompare(a.creeLe || ''));
    if (!libres.length) { toast('Tous tes endroits sont déjà dans ce voyage'); return; }
    const x = await choisirEndroit({ titre: `Ajouter pour ${prenom}`, options: libres.map((e) => ({ id: e.id, nom: e.nom, detail: [e.sousType || e.type, e.ville].filter(Boolean).join(', ') })) });
    if (!x) return;
    carnets.ajouterItem(c, x); await sauver(); toast('Ajouté à sa file', { ton: 'ok' }); recharger();
  };
  app.querySelector('#copier-lien').onclick = async () => {
    try { await navigator.clipboard.writeText(lien); toast('Son lien est copié', { ton: 'ok' }); } catch (_) { prompt('Copie son lien :', lien); }
  };
}

// ---------- Un voyage ----------
// Supprimer un voyage. Le seul voyage d'un client : le client part avec (ici et sur le cell).
function demanderSuppressionVoyage(v) {
  const cl = clientDuVoyage(v);
  const avecClient = cl && voyagesDuClient(cl).length <= 1;
  // Pas de fenêtre « Es-tu sûr ? » : il disparaît, « Annuler » reste 5 s.
  if (avecClient) { confirmerSuppressionClient(cl, location.hash.startsWith(`#/voyage/${v.id}`) ? '#/clients' : (location.hash || '#/')); return; }
  etat.voyages = etat.voyages.filter((x) => x.id !== v.id);
  effacerAvecAnnuler('Voyage supprimé', async () => { etat.voyages = etat.voyages.concat(v); await effacerEt('voyages', v.id); }, () => { etat.voyages = etat.voyages.concat(v); });
  if (location.hash.startsWith(`#/voyage/${v.id}`)) location.hash = '#/'; else router();
}

function renommerVoyage(v) {
  ouvrirModale('Renommer le voyage', `<label class="champ"><span>Nom du voyage</span><input name="titre" required value="${esc(v.titre)}"></label>`, async (val) => {
    const t = val.titre.trim();
    if (!t) return false;
    v.titre = t;
    await sauver('voyages', v);
    toast('Voyage renommé');
    router();
    return true;
  }, { ok: 'Renommer' });
  setTimeout(() => modale.querySelector('input')?.select(), 0);
}

function pageVoyage(id, onglet) {
  const trouve = etat.voyages.find((x) => x.id === id);
  if (!trouve) { location.hash = '#/'; return; }
  const v = structuredClone(trouve);
  synchroniserJours(v);
  let minuterie;
  const crumb = () => [itineraire(v) || 'Parcours à faire', pluriel(v.jours.length, 'jour'), pluriel(nbEndroits(v), 'endroit'), v.client].filter(Boolean).map(esc).join(', ');
  const majCrumb = () => { const c = app.querySelector('#crumb'); if (c) c.innerHTML = crumb(); };
  const enregistrer = () => {
    clearTimeout(minuterie);
    minuterie = setTimeout(async () => { await sauver('voyages', v); rendreSide(); }, 300);
    majDemande();
  };
  const etiquette = () => (v.vendu ? '<span class="etiq ok">Vendu</span>' : v.modele ? '<span class="etiq">Modèle</span>' : '');
  const onglets = [['itineraire', 'route', 'Itinéraire'], ['infos', 'file-text', 'Infos et vente'], ['client', 'eye', 'Page client'], ['suivi', 'send', 'Suivi sur place']];

  app.innerHTML = `
    <div class="head">
      <h1 contenteditable="plaintext-only" spellcheck="false" id="titre" title="Clique pour renommer">${esc(v.titre)}</h1>
      <span id="etiq">${etiquette()}</span>
      <div class="head-actions">
        <button class="btn ghost sm" id="dupliquer">${icone('copy', { taille: 14 })} ${v.modele ? 'Utiliser ce modèle' : 'Dupliquer'}</button>
        <button class="btn danger sm" id="supprimer" aria-label="Supprimer le voyage">${icone('trash-2', { taille: 14 })}</button>
      </div>
    </div>
    <p class="crumb" id="crumb">${crumb()}</p>
    ${v.demande ? '<details class="panel demande-voyage" id="demande-voyage"></details>' : ''}
    <nav class="tabs">${onglets.map(([k, ico, nom]) => `<a class="tab ${k === onglet ? 'on' : ''}" href="#/voyage/${esc(v.id)}/${k}">${icone(ico, { taille: 15 })}${nom}</a>`).join('')}</nav>
    <div id="contenu"></div>`;

  const titre = app.querySelector('#titre');
  titre.addEventListener('input', () => { v.titre = titre.textContent.trim() || 'Sans titre'; enregistrer(); });
  titre.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); titre.blur(); } });
  app.querySelector('#dupliquer').onclick = async () => {
    clearTimeout(minuterie);
    await sauver('voyages', v);
    const copie = dupliquer(v);
    await sauver('voyages', copie);
    toast(v.modele ? 'Nouveau voyage créé à partir du modèle' : 'Copie créée');
    location.hash = `#/voyage/${copie.id}`;
  };
  app.querySelector('#supprimer').onclick = () => { clearTimeout(minuterie); demanderSuppressionVoyage(v); };

  const boiteDemande = app.querySelector('#demande-voyage');
  let ouvert = true;
  try { ouvert = localStorage.getItem('demandeOuverte') !== '0'; } catch (_) { /* pas grave */ }
  function majDemande() {
    if (!boiteDemande) return;
    boiteDemande.open = ouvert;
    boiteDemande.innerHTML = htmlDemandeVoyage(v);
  }
  if (boiteDemande) {
    majDemande();
    boiteDemande.addEventListener('toggle', () => { ouvert = boiteDemande.open; try { localStorage.setItem('demandeOuverte', ouvert ? '1' : '0'); } catch (_) { /* pas grave */ } });
  }

  const zone = app.querySelector('#contenu');
  const majEtiquette = () => { app.querySelector('#etiq').innerHTML = etiquette(); };
  if (onglet === 'infos') ongletInfos(v, zone, enregistrer, majEtiquette, majCrumb);
  else if (onglet === 'client') ongletClient(v, zone);
  else if (onglet === 'suivi') ongletSuivi(v, zone, enregistrer);
  else ongletItineraire(v, zone, enregistrer, majCrumb);
}

function ongletInfos(v, zone, enregistrer, majEtiquette, majCrumb) {
  const r = etat.regles;
  zone.innerHTML = `
    <div class="grille-2">
      <section class="panel">
        <div class="panel-tete"><h3>Le client</h3></div>
        <div class="form-grille">
          <label class="champ"><span>Nom du client</span><input data-info="client" value="${esc(v.client)}" placeholder="Ex. : Julie et Marc"></label>
          <label class="champ"><span>Date de départ</span><input data-info="dateDebut" type="date" value="${esc(v.dateDebut)}"></label>
          <label class="champ"><span>Voyageurs</span><input data-info="voyageurs" type="number" min="1" value="${esc(v.voyageurs)}"></label>
          <label class="champ"><span>Style</span><select data-info="style">
            ${[['eco', 'Économique'], ['moyen', 'Moyen de gamme'], ['luxe', 'Luxe']].map(([k, l]) => `<option value="${k}" ${v.style === k ? 'selected' : ''}>${l}</option>`).join('')}
          </select></label>
          <label class="champ large"><span>Mot d'introduction <small>visible par le client</small></span><textarea data-info="introClient" rows="3" placeholder="Ex. : Deux semaines entre temples, onsen et izakayas, à votre rythme.">${esc(v.introClient)}</textarea></label>
          <label class="champ large prive"><span>${icone('lock', { taille: 13 })} Notes privées <small>jamais montrées au client</small></span><textarea data-info="notesPrivees" rows="3">${esc(v.notesPrivees)}</textarea></label>
        </div>
      </section>
      <section class="panel">
        <div class="panel-tete"><h3>Vente</h3></div>
        <div class="form-grille">
          <label class="champ"><span>Prix de l'itinéraire ($ CA)</span><input data-info="prixVente" inputmode="decimal" value="${esc(v.prixVente)}" placeholder="Ex. : 8000"></label>
          <label class="champ"><span>Vendu le</span><input data-info="venduLe" type="date" value="${esc(v.venduLe)}" ${v.vendu ? '' : 'disabled'}></label>
          <label class="interr large"><input type="checkbox" data-info="vendu" ${v.vendu ? 'checked' : ''}><i></i><span><b>Itinéraire vendu</b><small>Compte dans Ventes.</small></span></label>
          <label class="interr large"><input type="checkbox" data-info="modele" ${v.modele ? 'checked' : ''}><i></i><span><b>Modèle réutilisable</b><small>Apparaît sur l'accueil, prêt à dupliquer pour un nouveau client.</small></span></label>
        </div>
      </section>
    </div>
    <section class="panel renta">
      <div class="panel-tete"><h3>Rentabilité</h3><span class="aide">Privé</span></div>
      <div class="renta-grille">
        <div class="form-grille">
          <label class="champ"><span>Éclaireur <small>voyage + cachet</small></span><input data-info="coutEclaireur" inputmode="decimal" value="${esc(v.coutEclaireur || '')}" placeholder="Ex. : 2500"></label>
          <label class="champ"><span>Autres frais <small>outils, pub, imprévus</small></span><input data-info="coutAutres" inputmode="decimal" value="${esc(v.coutAutres || '')}" placeholder="Ex. : 150"></label>
          <label class="champ"><span>Heures de travail</span><input data-info="heures" inputmode="decimal" value="${esc(v.heures || '')}" placeholder="Ex. : 20"></label>
        </div>
        <div class="renta-resultat" id="renta"></div>
      </div>
    </section>`;
  const majRenta = () => {
    const r = rentabilite(v);
    zone.querySelector('#renta').innerHTML = r.prix
      ? `<div class="${r.profit < 0 ? 'perte' : ''}"><span>Profit</span><b>${formatCAD(r.profit)}</b></div>
         <div><span>Marge</span><b>${r.marge} %</b></div>
         <div><span>Par heure</span><b>${r.heures ? formatCAD(r.parHeure) : '–'}</b></div>`
      : '<p class="aide">Entre le prix de vente pour voir le profit.</p>';
  };
  majRenta();
  zone.querySelectorAll('[data-info]').forEach((champ) => {
    champ.addEventListener(champ.type === 'checkbox' ? 'change' : 'input', () => {
      const k = champ.dataset.info;
      v[k] = champ.type === 'checkbox' ? champ.checked : champ.type === 'number' ? +champ.value : champ.value;
      if (k === 'vendu') {
        v.venduLe = v.vendu ? v.venduLe || aujourdhui() : '';
        const d = zone.querySelector('[data-info=venduLe]');
        d.disabled = !v.vendu;
        d.value = v.venduLe;
      }
      if (k === 'vendu' || k === 'modele') {
        majEtiquette();
        toast(k === 'vendu' ? (v.vendu ? 'Marqué comme vendu' : 'Plus marqué comme vendu') : v.modele ? 'Ajouté aux modèles' : 'Retiré des modèles');
      }
      if (k === 'client') majCrumb();
      if (['prixVente', 'coutEclaireur', 'coutAutres', 'heures'].includes(k)) majRenta();
      enregistrer();
    });
  });
}

function ongletItineraire(v, zone, enregistrer, majCrumb) {
  const biblio = { recherche: '', pays: '', ville: '__jour', categorie: '', coeur: false };
  let jourChoisi = v.jours[0]?.id || null;
  const sources = endroitsUtilisables();
  const paysConnus = () => trier(uniques([...sources.map((e) => e.pays), ...v.etapes.map((e) => e.pays)]));
  const villesConnues = (pays) => trier(uniques(sources.filter((e) => !pays || e.pays === pays).map((e) => e.ville)));

  let carteVisible = false;
  try { carteVisible = localStorage.getItem('carteVisible') === '1'; } catch (_) { /* pas grave */ }
  zone.innerHTML = `
    <section class="panel etapes-panel">
      <div class="etape-titre">
        <span class="gros-num">1</span>
        <div><h3>Le parcours</h3><p>Les villes, dans l'ordre, et combien de jours dans chacune.</p></div>
      </div>
      <div class="parcours" id="parcours"></div>
      <div class="etapes-entete" id="etapes-entete"><span></span><span>Pays</span><span>Ville</span><span>Jours</span><span></span></div>
      <ol class="etapes" id="etapes"></ol>
      <button class="btn sm" id="ajout-etape">${icone('plus', { taille: 14 })} Ajouter une ville au parcours</button>
      <datalist id="liste-pays"></datalist>
    </section>
    <div class="etape-titre etape-titre-2">
      <span class="gros-num">2</span>
      <div><h3>Les journées</h3><p>Glisse un endroit de la liste de droite, ou choisis la journée puis +.</p></div>
      <div class="chiffres-ligne" id="resume"></div>
      <button class="btn ghost sm" id="bouton-carte">${icone('map', { taille: 14 })} <span>${carteVisible ? 'Cacher la carte' : 'Voir la carte'}</span></button>
    </div>
    <section class="panel panneau-carte" id="panneau-carte" ${carteVisible ? '' : 'hidden'}><div class="panel-tete"><h3>Carte</h3><span class="aide" id="aide-carte"></span></div><div id="carte" class="carte"></div></section>
    <div class="deux-col">
      <div class="jours" id="jours"></div>
      <aside class="panel biblio-panel">
        <div class="panel-tete"><h3>Mes endroits</h3><span class="aide" id="nb-biblio"></span></div>
        <div class="recherche">${icone('search', { taille: 15 })}<input type="search" id="recherche" placeholder="Chercher un endroit"></div>
        <div class="filtres-biblio">
          <select id="f-pays" aria-label="Pays"></select>
          <select id="f-ville" aria-label="Ville"></select>
        </div>
        <div class="puces-cat" id="f-cat">
          <button class="puce on" data-cat="">Tout</button>
          ${Object.entries(TAXONOMIE).map(([k, c]) => `<button class="puce" data-cat="${k}" title="${esc(c.nom)}" aria-label="${esc(c.nom)}">${iconeCat(k, { taille: 15 })}</button>`).join('')}
          <button class="puce" data-coeur title="Coups de cœur" aria-label="Coups de cœur">${icone('heart', { taille: 15 })}</button>
        </div>
        <ul class="biblio" id="biblio"></ul>
      </aside>
    </div>`;
  const $ = (s) => zone.querySelector(s);
  $('#bouton-carte').onclick = () => {
    carteVisible = !carteVisible;
    try { localStorage.setItem('carteVisible', carteVisible ? '1' : '0'); } catch (_) { /* pas grave */ }
    $('#panneau-carte').hidden = !carteVisible;
    $('#bouton-carte span').textContent = carteVisible ? 'Cacher la carte' : 'Voir la carte';
    majCarte();
  };

  // --- Étapes ---
  function rendreEtapes() {
    $('#liste-pays').innerHTML = paysConnus().map((p) => `<option value="${esc(p)}">`).join('');
    $('#etapes-entete').hidden = !v.etapes.length;
    const remplies = v.etapes.filter((et) => et.ville || et.pays);
    $('#parcours').innerHTML = remplies.length ? remplies.map((et, i) => `${i ? `<span class="fleche">${icone('arrow-right', { taille: 14 })}</span>` : ''}<span class="arret"><b>${esc(et.ville || et.pays)}</b><small>${pluriel(et.jours, 'jour')}</small></span>`).join('') : '';
    $('#etapes').innerHTML = v.etapes.map((et, i) => `
      <li class="etape" data-etape="${esc(et.id)}">
        <span class="etape-num">${i + 1}</span>
        <input data-champ="pays" list="liste-pays" value="${esc(et.pays)}" placeholder="Pays" aria-label="Pays">
        <input data-champ="ville" list="villes-${esc(et.id)}" value="${esc(et.ville)}" placeholder="Ville" aria-label="Ville">
        <datalist id="villes-${esc(et.id)}">${villesConnues(et.pays).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
        <label class="etape-jours"><input data-champ="jours" type="number" min="1" max="60" value="${et.jours}" aria-label="Nombre de jours"><span>jours</span></label>
        <span class="etape-boutons">
          <button class="ico-btn" data-bouger="-1" ${i === 0 ? 'disabled' : ''} aria-label="Monter">${icone('arrow-up', { taille: 15 })}</button>
          <button class="ico-btn" data-bouger="1" ${i === v.etapes.length - 1 ? 'disabled' : ''} aria-label="Descendre">${icone('arrow-down', { taille: 15 })}</button>
          <button class="ico-btn rouge" data-retirer aria-label="Retirer cette ville" title="Retirer cette ville">${icone('x', { taille: 15 })}</button>
        </span>
      </li>`).join('') || `<li class="etape-vide">${icone('map-pin', { taille: 20 })}<span><b>Par où commence le voyage ?</b>Clique sur « Ajouter une ville au parcours », puis écris le pays, la ville et le nombre de jours. Ex. : Canada, Montréal, 3 jours.</span></li>`;
  }
  $('#etapes').addEventListener('change', (ev) => {
    const li = ev.target.closest('[data-etape]');
    const champ = ev.target.dataset.champ;
    if (!li || !champ) return;
    v.etapes.find((x) => x.id === li.dataset.etape)[champ] = ev.target.value.trim();
    synchroniserJours(v);
    enregistrer();
    rendreTout();
  });
  $('#etapes').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    const li = ev.target.closest('[data-etape]');
    if (!b || !li) return;
    const i = v.etapes.findIndex((x) => x.id === li.dataset.etape);
    const appliquer = () => {
      synchroniserJours(v);
      if (!v.jours.some((j) => j.id === jourChoisi)) jourChoisi = v.jours[0]?.id || null;
      enregistrer();
      rendreTout();
    };
    if (b.dataset.bouger) {
      const j = i + +b.dataset.bouger;
      [v.etapes[i], v.etapes[j]] = [v.etapes[j], v.etapes[i]];
      appliquer();
    } else if ('retirer' in b.dataset) {
      const nb = v.jours.filter((j) => j.etapeId === v.etapes[i].id).reduce((n, j) => n + j.items.length, 0);
      if (!nb) { v.etapes.splice(i, 1); appliquer(); return; }
      const jours = structuredClone(v.jours);
      const [etape] = v.etapes.splice(i, 1); appliquer();
      effacerAvecAnnuler(`${etape.ville || 'Ville'} retirée`, () => {}, () => { v.etapes.splice(i, 0, etape); v.jours = jours; appliquer(); }, { redessiner: () => {} });
    }
  });
  $('#ajout-etape').onclick = () => {
    const derniere = v.etapes[v.etapes.length - 1];
    v.etapes.push({ id: db.nouvelId(), pays: derniere?.pays || '', ville: '', jours: 2 });
    synchroniserJours(v);
    if (!jourChoisi) jourChoisi = v.jours[0]?.id;
    enregistrer();
    rendreTout();
    const champs = zone.querySelectorAll('#etapes [data-champ="ville"]');
    champs[champs.length - 1]?.focus();
  };

  // --- Bibliothèque ---
  function villeFiltre() {
    if (biblio.ville !== '__jour') return biblio.ville;
    const j = v.jours.find((x) => x.id === jourChoisi);
    return j ? etapeDe(v, j).ville || '' : '';
  }
  function rendreFiltres() {
    $('#f-pays').innerHTML = `<option value="">Tous les pays</option>${paysConnus().map((p) => `<option ${p === biblio.pays ? 'selected' : ''}>${esc(p)}</option>`).join('')}`;
    $('#f-ville').innerHTML = `<option value="__jour" ${biblio.ville === '__jour' ? 'selected' : ''}>Ville du jour</option><option value="" ${biblio.ville === '' ? 'selected' : ''}>Toutes les villes</option>${villesConnues(biblio.pays).map((c) => `<option ${c === biblio.ville ? 'selected' : ''}>${esc(c)}</option>`).join('')}`;
  }
  function rendreBiblio() {
    const ville = villeFiltre();
    const q = sansAccents(biblio.recherche);
    const utilises = new Set(v.jours.flatMap((j) => j.items.map((it) => it.endroitId)));
    const liste = sources.filter((e) =>
      (!biblio.pays || e.pays === biblio.pays) &&
      (!ville || sansAccents(e.ville) === sansAccents(ville)) &&
      (!biblio.categorie || e.categorie === biblio.categorie) &&
      (!biblio.coeur || e.coupDeCoeur) &&
      (!q || sansAccents([e.nom, e.ville, e.type, e.sousType, e.description].join(' ')).includes(q)))
      .sort((a, b) => (b.coupDeCoeur ? 1 : 0) - (a.coupDeCoeur ? 1 : 0) || (a.nom || '').localeCompare(b.nom || '', 'fr'));
    $('#nb-biblio').textContent = ville ? `${liste.length} à ${ville}` : `${liste.length}`;
    $('#biblio').innerHTML = liste.map((e) => {
      const cat = categorie(e);
      return `
        <li class="endroit ${utilises.has(e.id) ? 'deja' : ''}" draggable="true" data-endroit="${esc(e.id)}" style="--c:${cat.couleur}">
          <span class="vignette">${iconeCat(e.categorie, { taille: 18 })}${e.photos?.length ? `<img data-photo="${esc(e.photos[0])}" alt="">` : ''}</span>
          <span class="endroit-texte">
            <b>${esc(e.nom)}${e.coupDeCoeur ? icone('heart', { taille: 12, classe: 'coeur' }) : ''}</b>
            <small>${esc([e.sousType || e.type || cat.nom, e.ville].filter(Boolean).join(', '))}${e.prix ? `, ${dollars(e.prix)}` : ''}</small>
          </span>
          ${utilises.has(e.id) ? `<span class="deja-ico" title="Déjà dans ce voyage">${icone('check', { taille: 14 })}</span>` : ''}
          <button class="ico-btn plus" data-ajouter="${esc(e.id)}" aria-label="Ajouter au jour choisi">${icone('plus', { taille: 15 })}</button>
        </li>`;
    }).join('') || `<li class="vide-ligne">${sources.length ? `Aucun endroit${ville ? ` à ${esc(ville)}` : ''} avec ces filtres.` : 'Importe d\'abord tes endroits dans « Mes données ».'}</li>`;
    afficherPhotos($('#biblio'));
  }
  $('#recherche').oninput = (ev) => { biblio.recherche = ev.target.value; rendreBiblio(); };
  $('#f-pays').onchange = (ev) => { biblio.pays = ev.target.value; if (biblio.ville !== '__jour') biblio.ville = ''; rendreFiltres(); rendreBiblio(); };
  $('#f-ville').onchange = (ev) => { biblio.ville = ev.target.value; rendreBiblio(); };
  $('#f-cat').onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if ('coeur' in b.dataset) { biblio.coeur = !biblio.coeur; b.classList.toggle('on', biblio.coeur); } else {
      biblio.categorie = b.dataset.cat;
      $('#f-cat').querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('on', x === b));
    }
    rendreBiblio();
  };
  $('#biblio').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ajouter]');
    if (!b) return;
    const jour = v.jours.find((j) => j.id === jourChoisi);
    if (!jour) { toast("Ajoute d'abord une ville au parcours (étape 1)"); return; }
    jour.items.push({ id: db.nouvelId(), endroitId: b.dataset.ajouter, noteClient: '' });
    apresChangement();
    toast(`Ajouté au jour ${v.jours.indexOf(jour) + 1}`, { ton: 'ok' });
  });

  // --- Jours ---
  function rendreJours() {
    $('#jours').innerHTML = v.jours.map((j, i) => {
      const et = etapeDe(v, j);
      const lignes = j.items.map((it, k) => {
        const e = endroit(it.endroitId);
        const cat = categorie(e);
        return `
          <li class="item" draggable="true" tabindex="0" data-item="${esc(it.id)}" style="--c:${cat.couleur}">
            <span class="poignee" aria-hidden="true">${icone('grip-vertical', { taille: 14 })}</span>
            <span class="vignette">${iconeCat(e?.categorie, { taille: 18 })}${e?.photos?.length ? `<img data-photo="${esc(e.photos[0])}" alt="">` : ''}<i class="item-num">${k + 1}</i></span>
            <span class="item-texte">
              <b>${e ? esc(e.nom) : '<i>Endroit introuvable</i>'}${it.choixClient ? `<span class="badge-client" title="Choisi par le client : reste dans le voyage">${icone('lock', { taille: 11 })} Choisi par ${esc(v.client || 'le client')}</span>` : ''}</b>
              <small>${esc(e?.sousType || e?.type || cat.nom)}${e?.prix ? `, ${dollars(e.prix)}` : ''}${e?.montant ? `, ${esc(e.montant)} ${esc(e.devise || '')}` : ''}</small>
              <input class="note-client" data-note="${esc(it.id)}" value="${esc(it.noteClient)}" placeholder="+ Conseil pour le client">
            </span>
            ${it.choixClient ? `<span class="ico-btn verrou" title="Choisi par le client : il reste dans le voyage">${icone('lock', { taille: 14 })}</span>` : `<button class="ico-btn rouge" data-retirer-item="${esc(it.id)}" aria-label="Retirer">${icone('x', { taille: 15 })}</button>`}
          </li>`;
      }).join('');
      return `
        ${j.rang === 0 ? `<div class="sep-etape">${icone('map-pin', { taille: 14 })}<b>${esc(et.ville || et.pays || 'Étape sans nom')}</b><span>${esc([et.ville ? et.pays : '', pluriel(et.jours, 'jour')].filter(Boolean).join(', '))}</span></div>` : ''}
        <article class="jour ${j.id === jourChoisi ? 'choisi' : ''}" data-jour="${esc(j.id)}">
          <header class="jour-tete">
            <span class="jour-num">Jour ${i + 1}</span>
            ${v.dateDebut ? `<span class="jour-date">${esc(dateDuJour(v, i))}</span>` : ''}
            <input class="jour-titre" data-titre-jour="${esc(j.id)}" value="${esc(j.titre)}" placeholder="Titre du jour, ex. : Temples et marché de nuit">
            ${j.items.length > 2 ? `<button class="btn ghost sm" data-ordre-jour="${esc(j.id)}" title="Remet les endroits dans l'ordre le plus court, à partir de l'hôtel">${icone('route', { taille: 13 })} Meilleur ordre</button>` : ''}
          </header>
          <ul class="items">${lignes || `<li class="depot">${icone('plus', { taille: 15 })} Glisse des endroits ici</li>`}</ul>
        </article>`;
    }).join('') || `<div class="panel vide-bloc">${premium.mascotte('attend', 84)}<b>Pas encore de journées</b><span>Ajoute une ville au parcours (étape 1) : ses journées apparaîtront ici.</span></div>`;
    afficherPhotos($('#jours'));
  }
  function choisirJour(id) {
    jourChoisi = id;
    zone.querySelectorAll('.jour').forEach((x) => x.classList.toggle('choisi', x.dataset.jour === jourChoisi));
    rendreBiblio(); majCarte();
  }
  $('#jours').addEventListener('click', (ev) => {
    const ordre = ev.target.closest('[data-ordre-jour]')?.dataset.ordreJour;
    if (ordre) {
      const j = v.jours.find((x) => x.id === ordre);
      const avant = j.items.map((it) => it.id).join();
      j.items = meilleurOrdre(j.items);
      apresChangement();
      toast(avant === j.items.map((it) => it.id).join() ? 'Déjà dans le meilleur ordre (ou positions GPS manquantes)' : 'Journée remise dans le meilleur ordre');
      return;
    }
    const retirer = ev.target.closest('[data-retirer-item]')?.dataset.retirerItem;
    if (retirer) {
      for (const j of v.jours) j.items = j.items.filter((it) => it.id !== retirer);
      apresChangement();
      return;
    }
    const art = ev.target.closest('[data-jour]');
    if (art && art.dataset.jour !== jourChoisi) choisirJour(art.dataset.jour);
  });
  $('#jours').addEventListener('input', (ev) => {
    if (ev.target.dataset.note) {
      for (const j of v.jours) for (const it of j.items) if (it.id === ev.target.dataset.note) it.noteClient = ev.target.value;
      enregistrer();
    } else if (ev.target.dataset.titreJour) {
      v.jours.find((j) => j.id === ev.target.dataset.titreJour).titre = ev.target.value;
      enregistrer();
    }
  });

  // --- Glisser-déposer ---
  const nettoyer = () => zone.querySelectorAll('.survol, .avant').forEach((x) => x.classList.remove('survol', 'avant'));
  $('#jours').addEventListener('dragover', (ev) => {
    const art = ev.target.closest('[data-jour]');
    if (!art) return;
    ev.preventDefault();
    nettoyer();
    art.classList.add('survol');
    ev.target.closest('[data-item]')?.classList.add('avant');
  });
  $('#jours').addEventListener('dragleave', (ev) => { if (!ev.relatedTarget || !ev.currentTarget.contains(ev.relatedTarget)) nettoyer(); });
  $('#jours').addEventListener('drop', (ev) => {
    const art = ev.target.closest('[data-jour]');
    nettoyer();
    if (!art) return;
    ev.preventDefault();
    const [genre, id] = ev.dataTransfer.getData('text/plain').split(':');
    const jour = v.jours.find((j) => j.id === art.dataset.jour);
    let item;
    if (genre === 'e') item = { id: db.nouvelId(), endroitId: id, noteClient: '' };
    else if (genre === 'i') {
      for (const j of v.jours) {
        const k = j.items.findIndex((x) => x.id === id);
        if (k >= 0) { [item] = j.items.splice(k, 1); break; }
      }
    }
    if (!item) return;
    const avant = ev.target.closest('[data-item]');
    const pos = avant ? jour.items.findIndex((x) => x.id === avant.dataset.item) : -1;
    if (pos >= 0) jour.items.splice(pos, 0, item); else jour.items.push(item);
    jourChoisi = jour.id;
    apresChangement();
  });

  // --- Résumé et carte ---
  function rendreResume() {
    const { total, sansPrix } = coutVoyage(v);
    const prixVente = nombre(v.prixVente);
    const parJour = v.jours.length ? total / v.jours.length : 0;
    $('#resume').innerHTML = `
      <span><b>${v.jours.length}</b> ${v.jours.length > 1 ? 'jours' : 'jour'}</span>
      <span><b>${nbEndroits(v)}</b> ${nbEndroits(v) > 1 ? 'endroits' : 'endroit'}</span>
      <span title="Estimation en $ CA à partir des prix notés${sansPrix ? ` (${pluriel(sansPrix, 'endroit')} sans prix)` : ''}"><b>${formatCAD(total)}</b> sur place${parJour ? `, ${formatCAD(parJour)}/jour` : ''}</span>
      <a href="#/voyage/${esc(v.id)}/infos" class="${prixVente ? 'hi' : ''}"><b>${prixVente ? formatCAD(prixVente) : 'Prix ?'}</b> prix de vente</a>`;
  }

  function majCarte() {
    const zoneCarte = $('#carte');
    if (!zoneCarte || !carteVisible) return;
    if (!window.L) { $('#aide-carte').textContent = 'Carte indisponible'; return; }
    if (!carte) {
      carte = L.map(zoneCarte, { scrollWheelZoom: false }).setView([25, 110], 3);
      // Fond de carte d'OpenStreetMap France : les noms des pays et des villes sont en français.
      L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', { maxZoom: 19, subdomains: 'abc', attribution: '© OpenStreetMap France, © les contributeurs d\'OpenStreetMap' }).addTo(carte);
      carte.couche = L.layerGroup().addTo(carte);
    }
    carte.couche.clearLayers();
    const jour = v.jours.find((j) => j.id === jourChoisi);
    const jours = jour && jour.items.length ? [jour] : v.jours;
    const points = [];
    for (const j of jours) {
      const ligne = [];
      j.items.forEach((it, k) => {
        const e = endroit(it.endroitId);
        if (!e?.lat || !e?.lng) return;
        const n = jours.length === 1 ? k + 1 : v.jours.indexOf(j) + 1;
        L.marker([e.lat, e.lng], { icon: L.divIcon({ className: 'repere', html: `<span style="--c:${categorie(e).couleur}">${n}</span>`, iconSize: [26, 26] }), title: e.nom })
          .bindTooltip(esc(e.nom)).addTo(carte.couche);
        points.push([e.lat, e.lng]);
        ligne.push([e.lat, e.lng]);
      });
      if (jours.length === 1 && ligne.length > 1) L.polyline(ligne, { color: '#ff6a47', weight: 2, dashArray: '4 6', opacity: 0.9 }).addTo(carte.couche);
    }
    if (points.length) carte.fitBounds(points, { padding: [30, 30], maxZoom: 15 });
    const sansGps = jours.reduce((n, j) => n + j.items.filter((it) => !endroit(it.endroitId)?.lat).length, 0);
    $('#aide-carte').textContent = `${jours.length === 1 ? `Jour ${v.jours.indexOf(jours[0]) + 1}` : 'Tout le voyage'}${sansGps ? `, ${sansGps} sans GPS` : ''}`;
    setTimeout(() => carte && carte.invalidateSize(), 0);
  }

  function apresChangement() { enregistrer(); rendreJours(); rendreBiblio(); rendreResume(); majCarte(); majCrumb(); }
  // Retirer un endroit de la journée, avec « Annuler » pendant 5 s (il revient à la même place).
  function retirerAvecAnnuler(p) {
    const [item] = p.j.items.splice(p.k, 1);
    apresChangement();
    toast('Retiré du voyage', { annuler: () => { p.j.items.splice(Math.min(p.k, p.j.items.length), 0, item); apresChangement(); } });
  }
  function rendreTout() { rendreEtapes(); rendreFiltres(); rendreBiblio(); rendreJours(); rendreResume(); majCarte(); majCrumb(); }

  // --- Clic droit dans l'itinéraire : un endroit de la journée, une journée, un endroit de la liste, une ville ---
  const ouEst = (itemId) => { for (const [n, j] of v.jours.entries()) { const k = j.items.findIndex((x) => x.id === itemId); if (k >= 0) return { j, n, k }; } return null; };
  const deplacer = (itemId, versJour, position = 'fin') => {
    const p = ouEst(itemId);
    if (!p) return;
    const [it] = p.j.items.splice(p.k, 1);
    const cible = v.jours[versJour];
    if (position === 'debut') cible.items.unshift(it); else cible.items.push(it);
    jourChoisi = cible.id;
    apresChangement();
  };
  brancherMenu(zone, '[data-item]', (el) => {
    const p = ouEst(el.dataset.item);
    if (!p) return null;
    const it = p.j.items[p.k];
    const e = endroit(it.endroitId);
    const carteUrl = e ? lienCarte(e) : '';
    return { titre: e?.nom || 'Endroit', sous: `Jour ${p.n + 1}, n° ${p.k + 1}`, items: [
      { texte: 'Monter', ico: 'arrow-up', desactive: p.k === 0, action: () => { [p.j.items[p.k - 1], p.j.items[p.k]] = [p.j.items[p.k], p.j.items[p.k - 1]]; apresChangement(); } },
      { texte: 'Descendre', ico: 'arrow-down', desactive: p.k === p.j.items.length - 1, action: () => { [p.j.items[p.k + 1], p.j.items[p.k]] = [p.j.items[p.k], p.j.items[p.k + 1]]; apresChangement(); } },
      p.n > 0 && { texte: `Mettre au jour ${p.n}`, ico: 'chevron-left', action: () => { deplacer(it.id, p.n - 1); toast(`Déplacé au jour ${p.n}`); } },
      p.n < v.jours.length - 1 && { texte: `Mettre au jour ${p.n + 2}`, ico: 'chevron-right', action: () => { deplacer(it.id, p.n + 1, 'debut'); toast(`Déplacé au jour ${p.n + 2}`); } },
      '-',
      { texte: it.noteClient ? 'Modifier le conseil' : 'Écrire un conseil pour le client', ico: 'pencil', action: () => { const c = zone.querySelector(`[data-note="${CSS.escape(it.id)}"]`); c?.focus(); c?.select(); } },
      carteUrl && { texte: 'Ouvrir dans Google Maps', ico: 'map', action: () => window.open(carteUrl, '_blank', 'noopener') },
      e && { texte: e.coupDeCoeur ? 'Retirer le coup de cœur' : 'Coup de cœur', ico: 'heart', coche: !!e.coupDeCoeur, action: async () => { e.coupDeCoeur = !e.coupDeCoeur; await sauver('endroits', e); apresChangement(); } },
      '-',
      it.choixClient ? { texte: 'Choisi par le client : reste dans le voyage', ico: 'lock', desactive: true } : { texte: 'Retirer du voyage', ico: 'x', danger: true, raccourci: 'Suppr', action: () => retirerAvecAnnuler(p) },
    ] };
  });
  brancherMenu(zone, '[data-jour]', (el) => {
    const n = v.jours.findIndex((x) => x.id === el.dataset.jour);
    const j = v.jours[n];
    if (!j) return null;
    const retirables = j.items.filter((it) => !it.choixClient);
    return { titre: `Jour ${n + 1}${j.titre ? `, ${j.titre}` : ''}`, sous: `${pluriel(j.items.length, 'endroit')}${etapeDe(v, j).ville ? ` à ${etapeDe(v, j).ville}` : ''}`, items: [
      { texte: 'Choisir ce jour (la liste de droite suit)', ico: 'check', coche: j.id === jourChoisi, action: () => choisirJour(j.id) },
      { texte: 'Donner un titre', ico: 'pencil', action: () => zone.querySelector(`[data-titre-jour="${CSS.escape(j.id)}"]`)?.focus() },
      j.items.length > 2 && { texte: 'Meilleur ordre', ico: 'route', action: () => { j.items = meilleurOrdre(j.items); apresChangement(); toast('Journée remise dans le meilleur ordre'); } },
      '-',
      retirables.length && { texte: 'Vider la journée', ico: 'trash-2', danger: true, action: () => { const avant = j.items; j.items = j.items.filter((it) => it.choixClient); apresChangement(); effacerAvecAnnuler('Journée vidée', () => {}, () => { j.items = avant; apresChangement(); }, { redessiner: () => {} }); } },
    ] };
  });
  brancherMenu(zone, '[data-endroit]', (el) => {
    const e = endroit(el.dataset.endroit);
    if (!e) return null;
    const jour = v.jours.find((j) => j.id === jourChoisi);
    const n = v.jours.indexOf(jour);
    const carteUrl = lienCarte(e);
    return { titre: e.nom, sous: [e.sousType || e.type || categorie(e).nom, e.ville].filter(Boolean).join(', '), items: [
      jour && { texte: `Ajouter au jour ${n + 1}`, ico: 'plus', raccourci: 'Entrée', action: () => el.querySelector('[data-ajouter]')?.click() },
      n >= 0 && n < v.jours.length - 1 && { texte: `Ajouter au jour ${n + 2}`, ico: 'plus', action: () => { v.jours[n + 1].items.push({ id: db.nouvelId(), endroitId: e.id, noteClient: '' }); apresChangement(); toast(`Ajouté au jour ${n + 2}`, { ton: 'ok' }); } },
      '-',
      { texte: e.coupDeCoeur ? 'Retirer le coup de cœur' : 'Coup de cœur', ico: 'heart', coche: !!e.coupDeCoeur, action: async () => { e.coupDeCoeur = !e.coupDeCoeur; await sauver('endroits', e); rendreBiblio(); } },
      carteUrl && { texte: 'Ouvrir dans Google Maps', ico: 'map', action: () => window.open(carteUrl, '_blank', 'noopener') },
      e.contacts?.site && { texte: 'Ouvrir son site', ico: 'globe', action: () => window.open(lienWeb(e.contacts.site), '_blank', 'noopener') },
      { texte: 'Copier le nom', ico: 'copy', action: async () => toast((await copier(e.nom)) ? 'Nom copié' : 'Copie impossible') },
    ] };
  });
  brancherMenu(zone, '[data-etape]', (el) => {
    const i = v.etapes.findIndex((x) => x.id === el.dataset.etape);
    if (i < 0) return null;
    const et = v.etapes[i];
    const btn = (sel) => () => el.querySelector(sel)?.click();
    return { titre: et.ville || et.pays || 'Ville du parcours', sous: pluriel(et.jours, 'jour'), items: [
      { texte: 'Monter', ico: 'arrow-up', desactive: i === 0, action: btn('[data-bouger="-1"]') },
      { texte: 'Descendre', ico: 'arrow-down', desactive: i === v.etapes.length - 1, action: btn('[data-bouger="1"]') },
      { texte: 'Un jour de plus', ico: 'plus', action: () => { et.jours = Math.min(60, (+et.jours || 1) + 1); synchroniserJours(v); enregistrer(); rendreTout(); } },
      { texte: 'Un jour de moins', ico: 'minus', desactive: et.jours <= 1, action: () => { et.jours = Math.max(1, (+et.jours || 1) - 1); synchroniserJours(v); enregistrer(); rendreTout(); } },
      '-',
      { texte: 'Retirer cette ville', ico: 'x', danger: true, action: btn('[data-retirer]') },
    ] };
  });
  // Touche Suppr sur un endroit de la journée (après l'avoir cliqué) : retiré.
  zone.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Delete' || ev.target.closest('input, textarea')) return;
    const li = ev.target.closest('[data-item]');
    const p = li && ouEst(li.dataset.item);
    if (!p || p.j.items[p.k].choixClient) return;
    ev.preventDefault();
    retirerAvecAnnuler(p);
  });
  rendreTout();
}

async function contactClient() {
  return { courriel: await db.lireReglage('courrielFiche', ''), tel: await db.lireReglage('telFiche', '') };
}

async function ongletClient(v, zone) {
  let mode = 'apercu';
  const contact = await contactClient();
  const rendre = () => {
    zone.innerHTML = `
      <div class="barre-client">
        <div class="seg">
          <button class="${mode === 'apercu' ? 'on' : ''}" data-mode="apercu">${icone('eye', { taille: 14 })} Aperçu à vendre</button>
          <button class="${mode === 'complet' ? 'on' : ''}" data-mode="complet">${icone('file-text', { taille: 14 })} Version complète</button>
        </div>
        <div class="head-actions">
          <button class="btn ghost sm" id="imprimer">${icone('printer', { taille: 14 })} Imprimer / PDF</button>
          <button class="btn sm" id="telecharger">${icone('download', { taille: 14 })} Télécharger la page</button>
        </div>
      </div>
      <p class="aide aide-client">${mode === 'apercu'
    ? `${icone('info', { taille: 14 })}<span>Avant la vente : noms cachés, photos floues, sauf le jour 1.</span>`
    : `${icone('lock', { taille: 14 })}<span>Après paiement. Sans tes notes privées.</span>`}</p>
      <div class="cadre-client">${htmlClient(v, mode, contact)}</div>`;
    afficherPhotos(zone);
    zone.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { mode = b.dataset.mode; rendre(); }; });
    zone.querySelector('#imprimer').onclick = () => window.print();
    zone.querySelector('#telecharger').onclick = () => telechargerPage(v, mode, contact);
  };
  rendre();
}

// ---------- Page client : version complète ou aperçu à vendre ----------
// L'aperçu montre le trajet, les jours et le genre d'endroits, mais cache les noms,
// les adresses et les liens (sauf le jour 1, offert comme échantillon).
// Les notes privées ne sont jamais montrées, dans aucune version.
// Titre montré au client : jamais le titre de travail (« Japon, Marie Tremblay »),
// mais la destination quand le titre contient le nom du client.
function titreClient(v) {
  const client = String(v.client || '').trim().toLowerCase();
  const t = String(v.titre || '').trim();
  const lieux = [...new Set(v.etapes.map((et) => et.pays || et.ville).filter(Boolean))];
  if (!t || t === 'Nouveau voyage' || /^voyage de /i.test(t) || (client && t.toLowerCase().includes(client))) {
    if (lieux.length) return lieux.join(', ');
    const sansNom = client ? t.replace(new RegExp(`,?\\s*${client.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), '').trim() : t;
    return sansNom.replace(/^voyage de\s*/i, '').replace(/^[,\s]+|[,\s]+$/g, '') || 'Votre voyage sur mesure';
  }
  return t;
}

const SUR_TITRES = { lune: 'Votre lune de miel', couple: 'Votre voyage d\'anniversaire', fete: 'Votre grande fête', famille: 'Votre voyage en famille', amis: 'Votre voyage entre amis', solo: 'Votre voyage en solo' };

// Boutons pour répondre : courriel et texto (avec le texte déjà écrit).
function boutonsContact(v, contact, apercu) {
  if (!contact?.courriel && !contact?.tel) return '';
  const texte = apercu
    ? `Bonjour, j'aimerais réserver l'itinéraire « ${titreClient(v)} ».`
    : `Bonjour, j'ai une question sur mon voyage « ${titreClient(v)} ».`;
  const tel = String(contact.tel || '').replace(/[^\d+]/g, '');
  return `<p class="c-boutons">
    ${contact.courriel ? `<a class="c-bouton" href="mailto:${esc(String(contact.courriel).trim())}?subject=${encodeURIComponent(titreClient(v))}&amp;body=${encodeURIComponent(texte)}">${icone('mail', { taille: 17 })}${apercu ? 'Réserver par courriel' : 'M\'écrire'}</a>` : ''}
    ${tel ? `<a class="c-bouton ${contact.courriel ? 'second' : ''}" href="sms:${esc(tel)}?&amp;body=${encodeURIComponent(texte)}">${icone('message-circle', { taille: 17 })}${apercu ? 'Réserver par texto' : 'Texto'}</a>` : ''}
  </p>`;
}

function htmlClient(v, mode, contact) {
  const apercu = mode === 'apercu';
  const occasion = SUR_TITRES[v.demande?.occasion] || '';
  const pour = String(v.client || '').trim();
  const couverture = photoCouverture(v);
  const prix = nombre(v.prixVente);
  const etapes = v.etapes.filter((et) => et.ville || et.pays);
  const jours = v.jours.map((j, i) => {
    const et = etapeDe(v, j);
    const cache = apercu && i > 0;
    const items = j.items.map((it) => {
      const e = endroit(it.endroitId);
      if (!e) return '';
      const cat = categorie(e);
      const genre = [e.type, e.sousType].filter(Boolean).join(', ') || cat.nom;
      const liens = cache ? '' : [
        lienCarte(e) ? `<a href="${esc(lienCarte(e))}" target="_blank" rel="noopener">Voir sur la carte</a>` : '',
        e.contacts?.site ? `<a href="${esc(lienWeb(e.contacts.site))}" target="_blank" rel="noopener">Site web</a>` : '',
        e.contacts?.reservation ? `<a href="${esc(lienWeb(e.contacts.reservation))}" target="_blank" rel="noopener">Réserver</a>` : '',
      ].filter(Boolean).join('');
      return `
        <li class="c-item" style="--c:${cat.couleur}">
          <div class="c-photo ${cache ? 'flou' : ''}">${e.photos?.length ? `<img data-photo="${esc(e.photos[0])}" alt="">` : `<span class="c-icone">${iconeCat(e.categorie, { taille: 30, epaisseur: 1.5 })}</span>`}</div>
          <div class="c-texte">
            <span class="c-cat">${iconeCat(e.categorie, { taille: 13 })}${esc(cat.nom)}</span>
            <h4>${cache ? esc(genre) : esc(e.nom)}</h4>
            ${cache ? `<p class="c-cache">${icone('lock', { taille: 13 })}<span>Nom, adresse et conseils dans l'itinéraire complet</span></p>` : `
              <p class="c-genre">${esc(genre)}${e.prix ? `, ${dollars(e.prix)}` : ''}</p>
              ${e.description ? `<p class="c-desc">${esc(e.description)}</p>` : ''}
              ${it.noteClient ? `<p class="c-conseil">${icone('message-circle', { taille: 14 })}<span>${esc(it.noteClient)}</span></p>` : ''}
              ${e.adresse ? `<p class="c-petit">${esc(e.adresse)}</p>` : ''}
              ${liens ? `<p class="c-liens">${liens}</p>` : ''}`}
          </div>
        </li>`;
    }).join('');
    const sous = [j.titre ? et.ville || et.pays : '', dateDuJour(v, i, { weekday: 'long', day: 'numeric', month: 'long' })].filter(Boolean).join(', ');
    return `
      <section class="c-jour">
        <div class="c-jour-tete">
          <span class="c-jour-num"><small>Jour</small>${i + 1}</span>
          <div>
            <h3>${esc(j.titre || et.ville || et.pays || '')}</h3>
            ${sous ? `<p>${esc(sous)}</p>` : ''}
          </div>
        </div>
        ${apercu && i === 0 ? '<p class="c-echantillon">Journée offerte en exemple : voici le niveau de détail de chaque jour.</p>' : ''}
        <ul class="c-items">${items || '<li class="c-libre">Journée libre</li>'}</ul>
      </section>`;
  }).join('');
  const appel = (bas) => (apercu ? `
    <div class="c-appel ${bas ? 'bas' : ''}">
      <div>
        <b>${bas ? 'Envie de partir ?' : 'Ceci est un aperçu'}</b>
        <p>L'itinéraire complet contient le nom de chaque endroit, les adresses, les cartes, les liens pour réserver et mes conseils pour chaque journée.</p>
      </div>
      ${prix ? `<span class="c-prix"><small>Itinéraire complet</small>${formatCAD(prix)} CA</span>` : ''}
      ${bas ? boutonsContact(v, contact, true) : ''}
    </div>` : '');
  const fin = !apercu && (contact?.courriel || contact?.tel) ? `
    <div class="c-fin">
      <b>Bon voyage${pour ? `, ${esc(pour.split(/\s+/)[0])}` : ''} !</b>
      <p>Une question avant ou pendant le voyage ? Écrivez-moi, je suis là.</p>
      ${boutonsContact(v, contact, false)}
    </div>` : '';
  return `
    <article class="client ${apercu ? 'mode-apercu' : ''}">
      <header class="c-couv ${couverture ? '' : 'sans'}">
        ${couverture ? `<img data-photo="${esc(couverture)}" alt="">` : ''}
        <div class="c-couv-texte">
          <p class="c-sur">${esc(occasion ? (apercu ? `Aperçu, ${occasion.toLowerCase()}` : occasion) : apercu ? 'Aperçu du voyage sur mesure' : 'Voyage sur mesure')}</p>
          <h1>${esc(titreClient(v))}</h1>
          ${pour ? `<p class="c-pour">Préparé pour ${esc(pour)}</p>` : ''}
          <p class="c-meta">${[pluriel(v.jours.length, 'jour'), v.voyageurs ? pluriel(v.voyageurs, 'voyageur') : '', v.dateDebut ? `départ le ${dateDuJour(v, 0, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''].filter(Boolean).map(esc).join(', ')}</p>
        </div>
      </header>
      ${v.introClient ? `<p class="c-intro">${esc(v.introClient)}</p>` : ''}
      ${etapes.length ? `<ol class="c-route">${etapes.map((et) => `<li><b>${esc(et.ville || et.pays)}</b><span>${pluriel(et.jours, 'jour')}</span></li>`).join('')}</ol>` : ''}
      ${appel(false)}
      ${jours || '<p class="c-libre">Aucun jour pour l\'instant.</p>'}
      ${appel(true)}
      ${fin}
    </article>`;
}

function miniature(blob, largeur) {
  return new Promise((ok) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = largeur;
      c.height = Math.max(1, Math.round((largeur * img.height) / img.width));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', 0.6));
    };
    img.onerror = () => { URL.revokeObjectURL(url); ok(''); };
    img.src = url;
  });
}
const enDataUrl = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });

// Fabrique un seul fichier .html (photos et police incluses) à envoyer au client.
async function telechargerPage(v, mode, contact) {
  const bouton = app.querySelector('#telecharger');
  bouton.disabled = true;
  try {
    const boite = document.createElement('div');
    boite.innerHTML = htmlClient(v, mode, contact);
    for (const img of boite.querySelectorAll('img[data-photo]')) {
      const p = await db.lire('photos', img.dataset.photo);
      if (!p) { img.remove(); continue; }
      // Dans l'aperçu, les photos cachées sont réduites à une toute petite taille :
      // impossible de retrouver la vraie photo en enlevant le flou.
      img.src = img.closest('.flou') ? await miniature(p.blob, 48) : await enDataUrl(p.blob);
      img.removeAttribute('data-photo');
    }
    const css = await (await fetch(new URL('../css/client.css', import.meta.url))).text();
    let police = '';
    try { police = `@font-face{font-family:'Figtree';src:url(${await enDataUrl(await (await fetch(new URL('../fonts/figtree.woff2', import.meta.url))).blob())}) format('woff2');font-weight:300 900}`; police += `@font-face{font-family:'Newsreader';src:url(${await enDataUrl(await (await fetch(new URL('../fonts/newsreader.woff2', import.meta.url))).blob())}) format('woff2');font-weight:400 600}`; } catch (_) { /* police du système */ }
    const page = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titreClient(v))}</title><style>${police}${css}</style></head><body class="page-client-seule">${boite.innerHTML}</body></html>`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
    a.download = `${sansAccents(titreClient(v)).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'voyage'}-${mode === 'apercu' ? 'apercu' : 'complet'}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Page téléchargée');
  } catch (err) {
    toast("La page n'a pas pu être créée.");
  } finally {
    bouton.disabled = false;
  }
}

// ---------- Suivi client : la page privée du voyage en préparation ----------
// Pendant que Raph est sur place, le client reçoit une page à lui : le voyage qui se remplit,
// les nouvelles du terrain (texte, photos, vidéo), des choix à faire, et un bouton pour écrire
// à Raph en direct (WhatsApp, texto ou courriel). La page est un seul fichier .html à envoyer.
const nouveauSuivi = () => ({ objectif: 30, mot: '', nouvelles: [], choix: [] });
const numeroWhatsApp = (tel) => { const c = String(tel || '').replace(/\D/g, ''); return c.length === 10 ? `1${c}` : c; };
const endroitsDuVoyage = (v) => uniques(v.jours.flatMap((j) => j.items.map((it) => it.endroitId))).map(endroit).filter(Boolean);
const OPTIONS_PAR_CHOIX = 3;

function reduirePhoto(fichier, max = 1600) {
  return new Promise((ok) => {
    const img = new Image();
    const url = URL.createObjectURL(fichier);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * r);
      c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => ok(b || fichier), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); ok(fichier); };
    img.src = url;
  });
}
async function garderPhotos(fichiers) {
  const ids = [];
  for (const f of fichiers) {
    const id = `suivi-${db.nouvelId()}`;
    await db.ecrire('photos', { id, blob: await reduirePhoto(f) });
    ids.push(id);
  }
  return ids;
}

// Ce que le client voit.
function htmlSuivi(v, contact) {
  const s = v.suivi || nouveauSuivi();
  const prenom = contact.prenom || 'moi';
  const reperes = endroitsDuVoyage(v);
  const objectif = Math.max(1, Math.round(nombre(s.objectif)) || 30);
  const part = Math.min(1, reperes.length / objectif);
  const couverture = photoCouverture(v);
  const etapes = v.etapes.filter((et) => et.ville || et.pays).map((et) => ({
    nom: et.ville || et.pays,
    n: uniques(v.jours.filter((j) => j.etapeId === et.id).flatMap((j) => j.items.map((it) => it.endroitId))).length,
  }));
  const derniers = [...reperes].sort((a, b) => (b.creeLe || '').localeCompare(a.creeLe || '')).slice(0, 12);
  const nouvelles = [...s.nouvelles].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const wa = numeroWhatsApp(contact.tel);
  const tel = String(contact.tel || '').replace(/[^\d+]/g, '');
  const bonjour = `Bonjour ${contact.prenom || ''}`.trim() + ',';
  const lienDirect = (canal) => {
    const t = encodeURIComponent(`${bonjour} `);
    if (canal === 'wa') return `https://wa.me/${wa}?text=${t}`;
    if (canal === 'sms') return `sms:${tel}?&body=${t}`;
    return `mailto:${contact.courriel}?subject=${encodeURIComponent(v.titre)}`;
  };
  const canaux = [wa ? ['wa', 'message-circle', 'WhatsApp'] : null, tel ? ['sms', 'phone', 'Texto'] : null, contact.courriel ? ['courriel', 'mail', 'Courriel'] : null].filter(Boolean);
  const boutons = (lien) => canaux.map(([k, ico, nom]) => `<a class="s-canal ${k}" data-canal="${k}" href="${esc(lien(k))}" target="_blank" rel="noopener">${icone(ico, { taille: 16 })}${nom}</a>`).join('');
  const option = (c, o) => {
    const e = o.endroitId ? endroit(o.endroitId) : null;
    const titre = o.titre || e?.nom || '';
    const photo = o.photo || e?.photos?.[0] || '';
    const texte = o.texte || e?.description || '';
    return `
      <button type="button" class="s-option ${c.reponse === o.id ? 'on' : ''}" data-choix="${esc(c.id)}" data-option="${esc(o.id)}" data-libelle="${esc(titre)}">
        <span class="s-opt-photo">${photo ? `<img data-photo="${esc(photo)}" alt="">` : icone('image', { taille: 26, epaisseur: 1.5 })}</span>
        <span class="s-opt-texte"><b>${esc(titre)}</b>${texte ? `<small>${esc(texte)}</small>` : ''}</span>
        <span class="s-coche">${icone('check', { taille: 16 })}</span>
      </button>`;
  };
  return `
    <article class="client suivi" data-cle="${esc(v.id)}" data-titre="${esc(v.titre)}" data-wa="${esc(wa)}" data-tel="${esc(tel)}" data-courriel="${esc(contact.courriel || '')}" data-bonjour="${esc(bonjour)}">
      <header class="c-couv ${couverture ? '' : 'sans'}">
        ${couverture ? `<img data-photo="${esc(couverture)}" alt="">` : ''}
        <div class="c-couv-texte">
          <p class="c-sur">Votre voyage en préparation</p>
          <h1>${esc(v.titre)}</h1>
          <p class="c-meta">${esc([v.client, contact.prenom ? `préparé sur place par ${contact.prenom}` : 'préparé sur place'].filter(Boolean).join(', '))}</p>
        </div>
      </header>
      ${s.mot ? `<p class="c-intro">${esc(s.mot)}</p>` : ''}

      <section class="s-bloc s-progres">
        <p class="s-titre">Sur le terrain pour vous</p>
        <div class="s-compte"><b>${reperes.length}</b><span>endroit${reperes.length > 1 ? 's' : ''} repéré${reperes.length > 1 ? 's' : ''} sur ${objectif}</span></div>
        <div class="s-barre"><i style="width:${Math.round(part * 100)}%"></i></div>
        ${etapes.length ? `<ol class="s-etapes">${etapes.map((et) => `<li class="${et.n ? 'fait' : ''}"><b>${esc(et.nom)}</b><span>${et.n ? `${et.n} repéré${et.n > 1 ? 's' : ''}` : 'bientôt'}</span></li>`).join('')}</ol>` : ''}
      </section>

      ${s.choix.length ? `
      <section class="s-bloc">
        <p class="s-titre">À vous de choisir</p>
        <p class="s-aide">Touchez ce qui vous attire le plus, puis envoyez-moi vos choix.</p>
        ${s.choix.map((c) => `
          <div class="s-choix" data-question="${esc(c.question)}" data-reponse="${esc(c.reponse || '')}">
            <h3>${esc(c.question)}</h3>
            <div class="s-options">${c.options.map((o) => option(c, o)).join('')}</div>
          </div>`).join('')}
        ${canaux.length ? `<div class="s-envoyer" hidden><b>Envoyer mes choix</b><div class="s-canaux">${boutons(lienDirect)}</div></div>` : ''}
      </section>` : ''}

      ${nouvelles.length ? `
      <section class="s-bloc">
        <p class="s-titre">Nouvelles du terrain</p>
        ${nouvelles.map((n) => `
          <div class="s-nouvelle">
            <p class="s-date">${esc(new Date(n.date).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' }))}${n.lieu ? `, ${esc(n.lieu)}` : ''}</p>
            ${n.texte ? `<p class="s-texte">${esc(n.texte)}</p>` : ''}
            ${n.photos?.length ? `<div class="s-photos n${Math.min(3, n.photos.length)}">${n.photos.map((p) => `<img data-photo="${esc(p)}" alt="">`).join('')}</div>` : ''}
            ${n.video ? `<a class="s-video" href="${esc(lienWeb(n.video))}" target="_blank" rel="noopener">${icone('eye', { taille: 16 })}Voir la vidéo</a>` : ''}
          </div>`).join('')}
      </section>` : ''}

      ${derniers.length ? `
      <section class="s-bloc">
        <p class="s-titre">Derniers endroits repérés</p>
        <div class="s-reperes">${derniers.map((e) => `
          <div class="s-repere">
            <span class="s-rep-photo">${e.photos?.length ? `<img data-photo="${esc(e.photos[0])}" alt="">` : iconeCat(e.categorie, { taille: 24, epaisseur: 1.5 })}</span>
            <b>${esc(e.nom)}</b><small>${esc([categorie(e).nom, e.ville].filter(Boolean).join(', '))}</small>
          </div>`).join('')}</div>
      </section>` : ''}

      ${canaux.length ? `
      <nav class="s-contact">
        <span>Une question, une envie ? Écrivez à ${esc(prenom)}, en direct.</span>
        <div class="s-canaux">${boutons(lienDirect)}</div>
      </nav>` : ''}
    </article>`;
}

// Rend la page vivante : choisir une option, puis l'envoyer. Copiée telle quelle dans le fichier
// du client, donc elle ne doit rien utiliser d'autre qu'elle-même.
function scriptSuivi(racine) {
  const page = racine.querySelector('.suivi');
  if (!page) return;
  const cle = `choix-${page.dataset.cle}`;
  let choix = {};
  try { choix = JSON.parse(localStorage.getItem(cle) || '{}'); } catch (_) { /* rien */ }
  page.querySelectorAll('.s-choix').forEach((sec) => {
    const id = sec.querySelector('.s-option')?.dataset.choix;
    if (id && !(id in choix) && sec.dataset.reponse) choix[id] = sec.dataset.reponse;
  });
  const lien = (canal, texte) => {
    const t = encodeURIComponent(texte);
    if (canal === 'wa') return `https://wa.me/${page.dataset.wa}?text=${t}`;
    if (canal === 'sms') return `sms:${page.dataset.tel}?&body=${t}`;
    return `mailto:${page.dataset.courriel}?subject=${encodeURIComponent(page.dataset.titre)}&body=${t}`;
  };
  const maj = () => {
    page.querySelectorAll('.s-option').forEach((b) => b.classList.toggle('on', choix[b.dataset.choix] === b.dataset.option));
    const lignes = [...page.querySelectorAll('.s-choix')].map((sec) => {
      const b = sec.querySelector('.s-option.on');
      return b ? `- ${sec.dataset.question} : ${b.dataset.libelle}` : '';
    }).filter(Boolean);
    const boite = page.querySelector('.s-envoyer');
    if (!boite) return;
    boite.hidden = !lignes.length;
    const texte = `${page.dataset.bonjour}\n\nMes choix pour « ${page.dataset.titre} » :\n${lignes.join('\n')}`;
    boite.querySelectorAll('a[data-canal]').forEach((a) => { a.href = lien(a.dataset.canal, texte); });
  };
  page.addEventListener('click', (ev) => {
    const b = ev.target.closest('.s-option');
    if (!b) return;
    choix[b.dataset.choix] = choix[b.dataset.choix] === b.dataset.option ? '' : b.dataset.option;
    try { localStorage.setItem(cle, JSON.stringify(choix)); } catch (_) { /* rien */ }
    maj();
  });
  maj();
}

const MODELE_VISITE = {
  fr: (h, p, v) => `Bonjour,

Je prépare un voyage sur mesure pour des clients qui visiteront ${v || '[ville]'} bientôt, et je cherche les meilleurs hôtels où les envoyer.

Serait-il possible de visiter ${h || '[nom de l\'hôtel]'} (une chambre type et les espaces communs) pendant mon passage, le [date] ? Une visite de 20 minutes me suffit.

Merci beaucoup,
${p || '[ton prénom]'}
Voyages sur mesure`,
  en: (h, p, v) => `Hello,

I am planning a custom trip for clients who will visit ${v || '[city]'} soon, and I am looking for the best hotels to recommend to them.

Would it be possible to do a short site inspection of ${h || '[hotel name]'} (a sample room and the common areas) during my stay, on [date]? Twenty minutes would be plenty.

Thank you very much,
${p || '[your first name]'}
Custom travel planning`,
};

async function ongletSuivi(v, zone, enregistrer) {
  if (!v.suivi) v.suivi = nouveauSuivi();
  const s = v.suivi;
  const contact = {
    prenom: await db.lireReglage('prenomSuivi', ''),
    tel: await db.lireReglage('telFiche', ''),
    courriel: await db.lireReglage('courrielFiche', ''),
  };
  const paysVoyage = new Set(v.etapes.map((et) => et.pays).filter(Boolean));
  const proposables = endroitsUtilisables().filter((e) => !paysVoyage.size || paysVoyage.has(e.pays));
  const parVille = {};
  proposables.forEach((e) => { (parVille[e.ville || e.pays || 'Autre'] ||= []).push(e); });
  const selectEndroit = (i) => `<select data-opt-endroit="${i}"><option value="">Ou un endroit de ta carte…</option>${trier(Object.keys(parVille)).map((vil) => `<optgroup label="${esc(vil)}">${parVille[vil].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')).map((e) => `<option value="${esc(e.id)}">${esc(e.nom)}</option>`).join('')}</optgroup>`).join('')}</select>`;
  let langueVisite = 'fr';
  const sauverEtRendre = () => { enregistrer(); rendre(); };

  function apercu() {
    const cadre = zone.querySelector('#apercu-suivi');
    cadre.innerHTML = htmlSuivi(v, contact);
    afficherPhotos(cadre);
    scriptSuivi(cadre);
  }

  function rendre() {
    const nouvelles = [...s.nouvelles].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    zone.innerHTML = `
      <div class="barre-client">
        <span></span>
        <div class="head-actions">
          <button class="btn sm" id="telecharger-suivi">${icone('download', { taille: 14 })} Télécharger la page</button>
          ${navigator.canShare ? `<button class="btn ghost sm" id="partager-suivi">${icone('send', { taille: 14 })} Envoyer</button>` : ''}
        </div>
      </div>
      <div class="grille-2">
        <section class="panel">
          <div class="panel-tete"><h3>La page</h3></div>
          <div class="form-grille">
            <label class="champ"><span>Ton prénom</span><input id="s-prenom" value="${esc(contact.prenom)}" placeholder="Ex. : Raph"></label>
            <label class="champ"><span>Objectif d'endroits</span><input id="s-objectif" type="number" min="1" value="${esc(s.objectif)}"></label>
            <label class="champ"><span>Ton cell <small>WhatsApp et texto</small></span><input id="s-tel" type="tel" value="${esc(contact.tel)}" placeholder="514 555-1234"></label>
            <label class="champ"><span>Ton courriel</span><input id="s-courriel" type="email" value="${esc(contact.courriel)}" placeholder="toi@exemple.com"></label>
            <label class="champ large"><span>Mot pour le client <small>en haut de sa page</small></span><textarea id="s-mot" rows="3" placeholder="Ex. : Je suis à Kyoto depuis trois jours. Chaque endroit de votre voyage, je l'aurai vu de mes yeux.">${esc(s.mot)}</textarea></label>
          </div>
        </section>
        <section class="panel">
          <div class="panel-tete"><h3>Une nouvelle du terrain</h3></div>
          <div class="form-grille">
            <label class="champ large"><span>Ton message</span><textarea id="n-texte" rows="3" placeholder="Ex. : Testé ce matin le petit marché derrière votre ryokan. Vous allez l'adorer."></textarea></label>
            <label class="champ"><span>Où <small>optionnel</small></span><input id="n-lieu" placeholder="Ex. : Kyoto"></label>
            <label class="champ"><span>Lien d'une vidéo <small>optionnel</small></span><input id="n-video" placeholder="YouTube, Google Drive…"></label>
            <label class="champ large"><span>Photos <small>optionnel</small></span><input id="n-photos" type="file" accept="image/*" multiple></label>
          </div>
          <div class="rangee-btn"><button class="btn" id="publier">${icone('plus', { taille: 15 })} Ajouter la nouvelle</button></div>
          ${nouvelles.length ? `<ul class="liste-suivi">${nouvelles.map((n) => `
            <li><span><b>${esc(dateCourte(n.date))}${n.lieu ? `, ${esc(n.lieu)}` : ''}</b><small>${esc((n.texte || '').slice(0, 90))}${(n.texte || '').length > 90 ? '…' : ''}${n.photos?.length ? `, ${pluriel(n.photos.length, 'photo')}` : ''}${n.video ? ', vidéo' : ''}</small></span>
            <button class="btn danger sm" data-effacer-nouvelle="${esc(n.id)}" aria-label="Retirer">${icone('trash-2', { taille: 14 })}</button></li>`).join('')}</ul>` : ''}
        </section>
      </div>

      <section class="panel marge-panel">
        <div class="panel-tete"><h3>Un choix à lui faire faire</h3></div>
        <label class="champ"><span>La question</span><input id="c-question" placeholder="Ex. : Pour vos deux nuits à Kyoto ?"></label>
        <div class="options-suivi">${Array.from({ length: OPTIONS_PAR_CHOIX }, (_, i) => `
          <fieldset class="champ option-suivi">
            <span>Option ${i + 1}${i > 1 ? ' <small>optionnel</small>' : ''}</span>
            <input data-opt-titre="${i}" placeholder="${['Ex. : Ryokan avec onsen privé', 'Ex. : Hôtel design au centre', ''][i]}">
            <textarea data-opt-texte="${i}" rows="2" placeholder="Une phrase pour le faire rêver"></textarea>
            ${selectEndroit(i)}
            <input data-opt-photo="${i}" type="file" accept="image/*">
          </fieldset>`).join('')}</div>
        <div class="rangee-btn"><button class="btn" id="ajouter-choix">${icone('plus', { taille: 15 })} Ajouter le choix</button></div>
        ${s.choix.length ? `<ul class="liste-suivi">${s.choix.map((c) => `
          <li><span><b>${esc(c.question)}</b><span class="reponses">${c.options.map((o) => `<button class="puce ${c.reponse === o.id ? 'on' : ''}" data-marquer="${esc(c.id)}|${esc(o.id)}" title="Il a choisi ça">${c.reponse === o.id ? icone('check', { taille: 12 }) : ''}${esc(o.titre || endroit(o.endroitId)?.nom || '?')}</button>`).join('')}</span></span>
          <button class="btn danger sm" data-effacer-choix="${esc(c.id)}" aria-label="Retirer">${icone('trash-2', { taille: 14 })}</button></li>`).join('')}</ul>
          <p class="aide">Quand il t'envoie sa réponse, clique sur l'option qu'il a choisie : elle sera cochée sur sa page.</p>` : ''}
      </section>

      <details class="panel marge-panel repli">
        <summary class="panel-tete"><h3>Courriel pour visiter un hôtel</h3>${icone('chevron-down', { taille: 16 })}</summary>
        <div class="form-grille">
          <label class="champ"><span>Nom de l'hôtel</span><input id="v-hotel" placeholder="Ex. : Hoshinoya Kyoto"></label>
          <label class="champ"><span>Ville</span><input id="v-ville" value="${esc(v.etapes.find((et) => et.ville)?.ville || '')}"></label>
        </div>
        <div class="seg marge-seg"><button class="${langueVisite === 'fr' ? 'on' : ''}" data-langue-visite="fr">Français</button><button class="${langueVisite === 'en' ? 'on' : ''}" data-langue-visite="en">English</button></div>
        <textarea id="v-texte" class="texte-modele" rows="11" readonly></textarea>
        <div class="rangee-btn"><button class="btn ghost" id="copier-visite">${icone('copy', { taille: 15 })} Copier le courriel</button></div>
      </details>

      <h2 class="titre-section">Ce que ${esc(v.client || 'le client')} voit <small>Touche une option pour essayer</small></h2>
      <div class="cadre-client" id="apercu-suivi"></div>`;
    apercu();
    brancher();
  }

  function brancher() {
    const champ = (id) => zone.querySelector(id);
    const reglage = (id, cle, k) => { champ(id).oninput = () => { contact[k] = champ(id).value.trim(); db.ecrireReglage(cle, contact[k]); apercu(); majVisite(); }; };
    reglage('#s-prenom', 'prenomSuivi', 'prenom');
    reglage('#s-tel', 'telFiche', 'tel');
    reglage('#s-courriel', 'courrielFiche', 'courriel');
    champ('#s-objectif').oninput = () => { s.objectif = +champ('#s-objectif').value || 30; enregistrer(); apercu(); };
    champ('#s-mot').oninput = () => { s.mot = champ('#s-mot').value; enregistrer(); apercu(); };

    champ('#publier').onclick = async () => {
      const texte = champ('#n-texte').value.trim();
      const fichiers = [...champ('#n-photos').files];
      const video = champ('#n-video').value.trim();
      if (!texte && !fichiers.length && !video) return toast('Écris un message ou ajoute une photo');
      champ('#publier').disabled = true;
      const photos = await garderPhotos(fichiers);
      s.nouvelles.push({ id: db.nouvelId(), date: new Date().toISOString(), texte, lieu: champ('#n-lieu').value.trim(), video, photos });
      toast('Nouvelle ajoutée. Renvoie la page au client.', { ton: 'ok' });
      sauverEtRendre();
    };
    zone.querySelectorAll('[data-effacer-nouvelle]').forEach((b) => { b.onclick = () => { s.nouvelles = s.nouvelles.filter((n) => n.id !== b.dataset.effacerNouvelle); sauverEtRendre(); }; });

    // Choisir un endroit remplit le titre et le texte de l'option.
    zone.querySelectorAll('[data-opt-endroit]').forEach((sel) => {
      sel.onchange = () => {
        const e = endroit(sel.value);
        const i = sel.dataset.optEndroit;
        if (!e) return;
        zone.querySelector(`[data-opt-titre="${i}"]`).value = e.nom;
        const t = zone.querySelector(`[data-opt-texte="${i}"]`);
        if (!t.value.trim()) t.value = e.description || '';
      };
    });
    champ('#ajouter-choix').onclick = async () => {
      const question = champ('#c-question').value.trim();
      if (!question) return toast('Écris la question');
      const options = [];
      for (let i = 0; i < OPTIONS_PAR_CHOIX; i++) {
        const titre = zone.querySelector(`[data-opt-titre="${i}"]`).value.trim();
        const endroitId = zone.querySelector(`[data-opt-endroit="${i}"]`).value;
        const fichier = zone.querySelector(`[data-opt-photo="${i}"]`).files[0];
        if (!titre && !endroitId) continue;
        const e = endroit(endroitId);
        options.push({
          id: db.nouvelId(), titre: titre || e?.nom || '', texte: zone.querySelector(`[data-opt-texte="${i}"]`).value.trim(), endroitId,
          photo: fichier ? (await garderPhotos([fichier]))[0] : '',
        });
      }
      if (options.length < 2) return toast('Il faut au moins 2 options');
      s.choix.push({ id: db.nouvelId(), question, options, reponse: '' });
      toast('Choix ajouté', { ton: 'ok' });
      sauverEtRendre();
    };
    zone.querySelectorAll('[data-marquer]').forEach((b) => {
      b.onclick = () => {
        const [cid, oid] = b.dataset.marquer.split('|');
        const c = s.choix.find((x) => x.id === cid);
        c.reponse = c.reponse === oid ? '' : oid;
        try { localStorage.removeItem(`choix-${v.id}`); } catch (_) { /* rien */ }
        sauverEtRendre();
      };
    });
    zone.querySelectorAll('[data-effacer-choix]').forEach((b) => { b.onclick = () => { s.choix = s.choix.filter((c) => c.id !== b.dataset.effacerChoix); sauverEtRendre(); }; });

    const majVisite = () => { champ('#v-texte').value = MODELE_VISITE[langueVisite](champ('#v-hotel').value.trim(), contact.prenom, champ('#v-ville').value.trim()); };
    champ('#v-hotel').oninput = majVisite;
    champ('#v-ville').oninput = majVisite;
    zone.querySelectorAll('[data-langue-visite]').forEach((b) => {
      b.onclick = () => { langueVisite = b.dataset.langueVisite; zone.querySelectorAll('[data-langue-visite]').forEach((x) => x.classList.toggle('on', x === b)); majVisite(); };
    });
    champ('#copier-visite').onclick = async () => { try { await navigator.clipboard.writeText(champ('#v-texte').value); toast('Courriel copié', { ton: 'ok' }); } catch (_) { champ('#v-texte').select(); } };
    majVisite();

    champ('#telecharger-suivi').onclick = () => envoyerSuivi(v, contact, false);
    const p = champ('#partager-suivi');
    if (p) p.onclick = () => envoyerSuivi(v, contact, true);
  }
  rendre();
}

// Fabrique le fichier .html du client (photos, police et petit script inclus).
async function envoyerSuivi(v, contact, partager) {
  const boutons = app.querySelectorAll('#telecharger-suivi, #partager-suivi');
  boutons.forEach((b) => { b.disabled = true; });
  try {
    const boite = document.createElement('div');
    boite.innerHTML = htmlSuivi(v, contact);
    for (const img of boite.querySelectorAll('img[data-photo]')) {
      const p = await db.lire('photos', img.dataset.photo);
      if (!p) { img.remove(); continue; }
      img.src = await miniature(p.blob, img.closest('.c-couv') ? 1600 : 1000);
      img.removeAttribute('data-photo');
    }
    const css = await (await fetch(new URL('../css/client.css', import.meta.url))).text();
    let police = '';
    try { police = `@font-face{font-family:'Figtree';src:url(${await enDataUrl(await (await fetch(new URL('../fonts/figtree.woff2', import.meta.url))).blob())}) format('woff2');font-weight:300 900}`; police += `@font-face{font-family:'Newsreader';src:url(${await enDataUrl(await (await fetch(new URL('../fonts/newsreader.woff2', import.meta.url))).blob())}) format('woff2');font-weight:400 600}`; } catch (_) { /* police du système */ }
    const page = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titreClient(v))}</title><style>${police}${css}</style></head><body class="page-client-seule">${boite.innerHTML}<script>(${scriptSuivi.toString()})(document);</script></body></html>`;
    const nom = `suivi-${sansAccents(v.titre).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'voyage'}.html`;
    const fichier = new File([page], nom, { type: 'text/html' });
    if (partager && navigator.canShare?.({ files: [fichier] })) {
      try { await navigator.share({ files: [fichier], title: v.titre }); return; } catch (err) { if (err?.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(fichier);
    a.download = nom;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Page téléchargée. Envoie-la au client.');
  } catch (err) {
    toast("La page n'a pas pu être créée.");
  } finally {
    boutons.forEach((b) => { b.disabled = false; });
  }
}

// ---------- Contributeurs ----------
const barre = (p, classe = '') => `<span class="bar ${classe}"><i style="width:${Math.round(Math.min(1, Math.max(0, p)) * 100)}%"></i></span>`;
const initiales = (nom) => esc((nom || '?').trim().split(/\s+/).map((m) => m[0]).slice(0, 2).join('').toUpperCase());

function pageContributeurs(onglet) {
  const n = aValider().length;
  const bilans = etat.contributeurs.map((c) => ({ c, b: bilanContributeur(c) }));
  const du = bilans.reduce((s, x) => s + x.b.du, 0);
  const paye = etat.paiements.reduce((s, p) => s + nombre(p.montant), 0);
  const onglets = [['apercu', 'users', 'Éclaireurs', etat.contributeurs.length], ['paiements', 'banknote', 'Paiements', ''], ['regles', 'settings', 'Règles', '']];
  const enMission = etat.contributeurs.flatMap((c) => c.missions || []).filter((m) => m.statut === 'en_cours').length;
  app.innerHTML = `
    ${entete('Éclaireurs', '', `<button class="btn" id="ajout-contrib">${icone('user-plus', { taille: 15 })} Ajouter un éclaireur</button>`)}
    <div class="kpis kpis-3">
      <a class="kpi ${n ? 'hi' : ''}" href="#/a-valider"><span>${icone('inbox', { taille: 15 })} À valider</span><b>${n}</b><small>${n ? 'Endroits en attente' : 'Rien en attente'}</small></a>
      <div class="kpi ${du ? 'warn' : ''}"><span>${icone('wallet', { taille: 15 })} À payer</span><b>${formatArgent(du)}</b><small>Total dû maintenant</small></div>
      <div class="kpi"><span>${icone('plane', { taille: 15 })} En mission</span><b>${enMission}</b><small>${formatArgent(paye)} déjà payé</small></div>
    </div>
    <nav class="tabs">${onglets.map(([k, ico, nom, c]) => `<a class="tab ${k === onglet ? 'on' : ''}" href="#/contributeurs/${k}">${icone(ico, { taille: 15 })}${nom}${c !== '' ? `<span class="n">${c}</span>` : ''}</a>`).join('')}</nav>
    <div id="contenu"></div>`;
  app.querySelector('#ajout-contrib').onclick = () => formulaireContributeur();
  const zone = app.querySelector('#contenu');
  if (onglet === 'paiements') ongletPaiements(zone, bilans);
  else if (onglet === 'regles') ongletRegles(zone);
  else ongletListeContrib(zone, bilans);
}

// ---------- À valider ----------
function pageAValider() {
  const n = aValider().length;
  app.innerHTML = `
    ${entete('À valider', '')}
    <div id="contenu"></div>`;
  ongletSoumissions(app.querySelector('#contenu'));
}

// ---------- Ventes ----------
function pageVentes(periode) {
  const vendus = etat.voyages.filter((v) => v.vendu && nombre(v.prixVente)).map((v) => ({ v, date: v.venduLe || (v.modifieLe || '').slice(0, 10), prix: nombre(v.prixVente) }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = vendus.reduce((s, x) => s + x.prix, 0);
  const moisCourant = aujourdhui().slice(0, 7);
  const ceMois = vendus.filter((x) => x.date.startsWith(moisCourant)).reduce((s, x) => s + x.prix, 0);
  const moyenne = vendus.length ? total / vendus.length : 0;
  const profit = vendus.reduce((s, x) => s + rentabilite(x.v).profit, 0);
  const heures = vendus.reduce((s, x) => s + nombre(x.v.heures), 0);

  // Barres : un jour par barre (30 derniers jours) ou un mois par barre (12 derniers mois).
  const barres = [];
  const d = new Date(`${aujourdhui()}T12:00:00`);
  if (periode === '12m') {
    d.setDate(1);
    for (let i = 11; i >= 0; i--) {
      const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const cle = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
      barres.push({ cle, etiquette: m.toLocaleDateString('fr-CA', { month: 'short' }), titre: m.toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' }) });
    }
  } else {
    for (let i = 29; i >= 0; i--) {
      const j = new Date(d); j.setDate(d.getDate() - i);
      const cle = j.toISOString().slice(0, 10);
      barres.push({ cle, etiquette: String(j.getDate()), titre: j.toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' }) });
    }
  }
  for (const b of barres) {
    const ventes = vendus.filter((x) => x.date.startsWith(b.cle));
    b.montant = ventes.reduce((s, x) => s + x.prix, 0);
    b.nb = ventes.length;
  }
  const max = Math.max(...barres.map((b) => b.montant), 1);
  const periodeTotal = barres.reduce((s, b) => s + b.montant, 0);
  const graduation = (() => { const brut = max / 4; const p = 10 ** Math.floor(Math.log10(brut)); return Math.ceil(brut / p) * p; })();
  const haut = graduation * 4;

  app.innerHTML = `
    ${entete('Ventes', '')}
    <div class="kpis">
      <div class="kpi"><span>${icone('banknote', { taille: 15 })} Total</span><b>${formatCAD(total)}</b><small>${pluriel(vendus.length, 'itinéraire vendu', 'itinéraires vendus')}</small></div>
      <div class="kpi"><span>${icone('calendar', { taille: 15 })} Ce mois-ci</span><b>${formatCAD(ceMois)}</b><small>${new Date().toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' })}</small></div>
      <div class="kpi"><span>${icone('target', { taille: 15 })} Prix moyen</span><b>${formatCAD(moyenne)}</b><small>par itinéraire</small></div>
      <div class="kpi"><span>${icone('hand-coins', { taille: 15 })} Profit</span><b>${formatCAD(profit)}</b><small>${total ? `marge ${Math.round((profit / total) * 100)} %` : 'après les coûts'}${heures ? `, ${formatCAD(profit / heures)} / h` : ''}</small></div>
    </div>
    <section class="panel graphique">
      <div class="panel-tete"><h3>${periode === '12m' ? 'Par mois' : 'Par jour'}</h3><span class="aide">${formatCAD(periodeTotal)} sur ${periode === '12m' ? '12 mois' : '30 jours'}</span>
        <div class="seg petit-seg"><a class="${periode === '12m' ? '' : 'on'}" href="#/ventes/30j">30 jours</a><a class="${periode === '12m' ? 'on' : ''}" href="#/ventes/12m">12 mois</a></div>
      </div>
      <div class="barres" style="--n:${barres.length}">
        <div class="axe">${[4, 3, 2, 1, 0].map((k) => `<span>${formatCAD(graduation * k)}</span>`).join('')}</div>
        <div class="zone-barres">
          ${[4, 3, 2, 1].map((k) => `<i class="ligne-axe" style="bottom:${(k / 4) * 100}%"></i>`).join('')}
          ${barres.map((b) => `<div class="barre ${b.montant ? '' : 'zero'}" title="${esc(b.titre)} : ${b.montant ? `${formatCAD(b.montant)} (${pluriel(b.nb, 'vente')})` : 'aucune vente'}"><i style="height:${(b.montant / haut) * 100}%"></i><span>${esc(b.etiquette)}</span></div>`).join('')}
        </div>
      </div>
      ${vendus.length ? '' : '<p class="aide graphique-vide">Aucune vente</p>'}
    </section>
    <section class="panel">
      <div class="panel-tete"><h3>Itinéraires vendus</h3></div>
      ${vendus.length ? `<table class="tableau"><thead><tr><th>Date</th><th>Voyage</th><th>Client</th><th class="num">Prix</th></tr></thead><tbody>
        ${vendus.map((x) => `<tr class="avec-menu" data-voyage="${esc(x.v.id)}"><td>${esc(dateCourte(x.date))}</td><td><a class="lien-tableau" href="#/voyage/${esc(x.v.id)}/infos">${esc(x.v.titre)}</a></td><td class="doux">${esc(x.v.client || '')}</td><td class="num">${formatCAD(x.prix)}</td></tr>`).join('')}
      </tbody></table>` : '<p class="vide-ligne">Aucun itinéraire vendu pour l\'instant.</p>'}
    </section>`;
}

// Le lien que le contributeur ouvre sur son cellulaire : l'appli simple, déjà à son nom.
const lienInvitation = (c) => `${new URL('../contribuer.html', location.href).href}?c=${encodeURIComponent(c.id)}&n=${encodeURIComponent(c.nom)}`;
function montrerInvitation(c) {
  const l = lienInvitation(c);
  ouvrirModale(`Le lien de ${esc(c.nom)}`, `
    <p class="doux">Envoie ce lien à ${esc(c.nom)}. Sur son cellulaire, il ouvre l'appli des éclaireurs, déjà à son nom. Quand ses endroits sont prêts, il touche « Envoyer » et te transmet un fichier, que tu importes dans « Mes données ».</p>
    <div class="lien-invit"><code>${esc(l)}</code></div>`, async () => {
    try { await navigator.clipboard.writeText(l); toast('Lien copié', { ton: 'ok' }); } catch (_) { prompt('Copie ce lien :', l); }
    return true;
  }, { ok: 'Copier le lien' });
}

function formulaireContributeur(c = null) {
  ouvrirModale(c ? 'Modifier l\'éclaireur' : 'Nouvel éclaireur', `
    <div class="form-grille">
      <label class="champ large"><span>Nom</span><input name="nom" required value="${esc(c?.nom)}" placeholder="Ex. : Mai Tran"></label>
      <label class="champ"><span>Ville où il habite</span><input name="ville" value="${esc(c?.ville)}" placeholder="Ex. : Sherbrooke"></label>
      <label class="champ"><span>Pays</span><input name="pays" value="${esc(c?.pays)}" placeholder="Ex. : Canada"></label>
      <label class="champ large"><span>Contact <small>courriel, WhatsApp, Instagram…</small></span><input name="contact" value="${esc(c?.contact)}"></label>
      <label class="champ large"><span>Façon de le payer <small>Interac, virement…</small></span><input name="paiement" value="${esc(c?.paiement)}"></label>
      <label class="champ large"><span>Notes</span><textarea name="notes" rows="2">${esc(c?.notes)}</textarea></label>
    </div>
    ${c ? `<button type="button" class="btn ghost sm rouge-texte" id="suppr-contrib">${icone('trash-2', { taille: 14 })} Supprimer cet éclaireur</button>` : ''}`, async (val) => {
    if (!val.nom.trim()) return false;
    const objet = { ...(c || { id: db.nouvelId(), creeLe: new Date().toISOString() }), ...val, nom: val.nom.trim() };
    await sauver('contributeurs', objet);
    toast(c ? 'Éclaireur modifié' : 'Éclaireur ajouté');
    router();
    if (!c) setTimeout(() => montrerInvitation(objet), 50);
    return true;
  }, { ok: c ? 'Enregistrer' : 'Ajouter' });
  const suppr = document.getElementById('suppr-contrib');
  if (suppr) suppr.onclick = () => {
    // Pas de deuxième clic : il disparaît, « Annuler » reste 5 s. Ses endroits déjà acceptés restent dans tes endroits.
    const avant = { contributeurs: etat.contributeurs, paiements: etat.paiements, endroits: etat.endroits };
    const siens = (x) => x.contributeurId === c.id;
    const enAttenteDeLui = (x) => siens(x) && x.statut === 'en_attente';
    etat.contributeurs = etat.contributeurs.filter((x) => x.id !== c.id);
    etat.paiements = etat.paiements.filter((x) => !siens(x));
    etat.endroits = etat.endroits.filter((x) => !enAttenteDeLui(x));
    fermerModale();
    effacerAvecAnnuler(`${c.nom.length > 26 ? `${c.nom.slice(0, 25)}…` : c.nom} supprimé`, async () => {
      etat.contributeurs = etat.contributeurs.concat(c);
      await effacerEt('contributeurs', c.id);
      for (const p of avant.paiements.filter(siens)) { etat.paiements = etat.paiements.concat(p); await effacerEt('paiements', p.id); }
      for (const e of avant.endroits.filter(enAttenteDeLui)) { await db.effacer('endroits', e.id); sync.marquer(sync.cheminEndroit(e)); }
    }, () => {
      etat.contributeurs = etat.contributeurs.concat(c);
      etat.paiements = etat.paiements.concat(avant.paiements.filter(siens));
      etat.endroits = etat.endroits.concat(avant.endroits.filter(enAttenteDeLui));
    });
    router();
  };
}

function ongletListeContrib(zone, bilans) {
  const r = etat.regles;
  const explications = `
    <div class="grille-3 explique">
      <div class="panel"><span class="rond-ico">${icone('plane', { taille: 18 })}</span><b>Le voyage payé</b><p>Le vol et l'hébergement pendant la mission. Note-les dans la mission.</p></div>
      <div class="panel"><span class="rond-ico">${icone('banknote', { taille: 18 })}</span><b>${formatArgent(r.cachetMission)} par mission</b><p>Dû quand la mission passe à « Terminée », une fois ses endroits validés.</p></div>
      <div class="panel"><span class="rond-ico">${icone('map-pin', { taille: 18 })}</span><b>${Object.values(r.cibles).reduce((a, b) => a + b, 0)} endroits par ville</b><p>${GROUPES_VILLE.map(([k, nom]) => `${r.cibles[k]} ${nom.toLowerCase()}`).join(', ')}.</p></div>
    </div>`;
  if (!bilans.length) {
    zone.innerHTML = `
      <div class="panel vide-bloc">
        ${premium.mascotte('attend', 84)}
        <b>Aucun éclaireur pour l'instant</b>
        <span>Ajoute une personne de confiance, puis crée sa mission : la ville, les dates, le voyage payé.</span>
        <button class="btn" id="ajout-vide">${icone('user-plus', { taille: 15 })} Ajouter un éclaireur</button>
      </div>
      ${explications}`;
    zone.querySelector('#ajout-vide').onclick = () => formulaireContributeur();
    return;
  }
  bilans.sort((a, b) => b.b.du - a.b.du || b.b.acceptes - a.b.acceptes);
  zone.innerHTML = `
    <div class="liste-contrib">
      ${bilans.map(({ c, b }) => {
        const villeProche = b.villes.find((x) => !x.complete);
        const nbBonus = b.villes.filter((x) => x.complete).length;
        return `
        <section class="panel contrib" data-contrib="${esc(c.id)}">
          <div class="contrib-tete">
            <span class="avatar">${initiales(c.nom)}</span>
            <div class="contrib-nom"><b>${esc(c.nom)} ${(() => { const n = verif.confianceContributeur(c, etat.endroits); return n == null ? '' : `<span class="confiance ${n >= 85 ? 'vert' : n >= 50 ? 'orange' : 'rouge'}" title="Note de confiance, d'après la vérification de ses endroits et tes refus">${icone(n >= 85 ? 'shield-check' : 'shield-alert', { taille: 13 })} Confiance ${n}/100</span>`; })()}</b><small>${esc([c.ville, c.pays].filter(Boolean).join(', ') || 'Ville non précisée')}${c.contact ? `, ${esc(c.contact)}` : ''}</small></div>
            <div class="head-actions">
              <button class="btn ${b.du > 0 ? '' : 'ghost'} sm" data-payer="${esc(c.id)}" ${b.du > 0 ? '' : 'disabled'}>${icone('banknote', { taille: 14 })} ${b.du > 0 ? `Payer ${formatArgent(b.du)}` : 'Rien à payer'}</button>
              <button class="btn ghost sm" data-invitation="${esc(c.id)}">${icone('link', { taille: 14 })} Son lien</button>
              <button class="ico-btn" data-modifier="${esc(c.id)}" aria-label="Modifier">${icone('pencil', { taille: 15 })}</button>
              ${boutonMenu()}
            </div>
          </div>
          <div class="missions">
            ${b.missions.map((m) => `<button class="mission ${m.statut}" data-mission="${esc(c.id)}|${esc(m.id)}">${icone(m.statut === 'terminee' ? 'circle-check-big' : 'plane', { taille: 14 })}<b>${esc(m.ville || 'Mission')}</b><span>${esc([m.debut && dateCourte(m.debut), STATUTS_MISSION[m.statut]].filter(Boolean).join(' · '))}</span></button>`).join('')}
            <button class="mission nouvelle" data-nouvelle-mission="${esc(c.id)}">${icone('plus', { taille: 14 })}<b>Nouvelle mission</b></button>
          </div>
          <div class="contrib-simple">
            <div><b>${b.acceptes}</b><span>acceptés</span></div>
            ${b.enAttente ? `<a class="hi" href="#/a-valider"><b>${b.enAttente}</b><span>à valider</span></a>` : `<div><b>0</b><span>à valider</span></div>`}
            <div class="${b.du ? 'warn' : ''}"><b>${formatArgent(b.du)}</b><span>à payer</span></div>
            <div class="contrib-ville">
              ${villeProche ? `<span>${esc(villeProche.ville || '?')} : ville complète à ${Math.round(villeProche.progres * 100)} %</span>${barre(villeProche.progres)}` : `<span>${nbBonus ? pluriel(nbBonus, 'ville complète', 'villes complètes') : "Pas encore d'endroit accepté"}</span>${barre(nbBonus ? 1 : 0, nbBonus ? 'ok' : '')}`}
            </div>
          </div>
        </section>`;
      }).join('')}
    </div>`;
  zone.querySelectorAll('[data-modifier]').forEach((b) => { b.onclick = () => formulaireContributeur(etat.contributeurs.find((c) => c.id === b.dataset.modifier)); });
  zone.querySelectorAll('[data-invitation]').forEach((b) => { b.onclick = () => montrerInvitation(etat.contributeurs.find((c) => c.id === b.dataset.invitation)); });
  zone.querySelectorAll('[data-payer]').forEach((b) => { b.onclick = () => formulairePaiement(b.dataset.payer); });
  zone.querySelectorAll('[data-nouvelle-mission]').forEach((b) => { b.onclick = () => formulaireMission(b.dataset.nouvelleMission); });
  zone.querySelectorAll('[data-mission]').forEach((b) => { const [cid, mid] = b.dataset.mission.split('|'); b.onclick = () => formulaireMission(cid, mid); });
}

// Une mission : une ville à repérer, ses dates, ce que le voyage a coûté, et le cachet.
function formulaireMission(contributeurId, missionId = null) {
  const c = etat.contributeurs.find((x) => x.id === contributeurId);
  if (!c) return;
  const m = (c.missions || []).find((x) => x.id === missionId);
  const villes = trier(uniques(etat.voyages.flatMap((v) => (v.etapes || []).map((e) => e.ville)).filter(Boolean)));
  ouvrirModale(m ? `Mission de ${esc(c.nom)}` : `Nouvelle mission pour ${esc(c.nom)}`, `
    <div class="form-grille">
      <label class="champ"><span>Ville</span><input name="ville" required list="villes-mission" value="${esc(m?.ville)}" placeholder="Ex. : Lisbonne"></label>
      <label class="champ"><span>Pays</span><input name="pays" value="${esc(m?.pays)}" placeholder="Ex. : Portugal"></label>
      <datalist id="villes-mission">${villes.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
      <label class="champ"><span>Départ</span><input name="debut" type="date" value="${esc(m?.debut)}"></label>
      <label class="champ"><span>Retour</span><input name="fin" type="date" value="${esc(m?.fin)}"></label>
      <label class="champ"><span>Vol + hébergement ($ CA) <small>payés par toi</small></span><input name="frais" inputmode="decimal" value="${esc(m?.frais ?? '')}"></label>
      <label class="champ"><span>Cachet ($ CA)</span><input name="cachet" inputmode="decimal" value="${esc(m?.cachet ?? etat.regles.cachetMission)}"></label>
      <label class="champ large"><span>Statut</span><select name="statut">${Object.entries(STATUTS_MISSION).map(([k, nom]) => `<option value="${k}" ${(m?.statut || 'prevue') === k ? 'selected' : ''}>${nom}</option>`).join('')}</select></label>
      <label class="champ large"><span>Notes</span><textarea name="notes" rows="2" placeholder="Ex. : vol AC 872, Airbnb Alfama">${esc(m?.notes)}</textarea></label>
    </div>
    ${m ? `<button type="button" class="btn ghost sm rouge" id="suppr-mission">${icone('x', { taille: 14 })} Supprimer la mission</button>` : ''}`, async (val) => {
    if (!val.ville.trim()) return false;
    const mission = { ...(m || { id: db.nouvelId(), creeLe: new Date().toISOString() }), ville: val.ville.trim(), pays: val.pays.trim(), debut: val.debut, fin: val.fin, frais: nombre(val.frais) || 0, cachet: nombre(val.cachet) || 0, statut: val.statut, notes: val.notes.trim() };
    c.missions = [...(c.missions || []).filter((x) => x.id !== mission.id), mission].sort((a, b) => (a.debut || '9').localeCompare(b.debut || '9'));
    await sauver('contributeurs', c);
    toast(m ? 'Mission modifiée' : 'Mission créée');
    router();
    return true;
  }, { ok: m ? 'Enregistrer' : 'Créer la mission' });
  const suppr = document.getElementById('suppr-mission');
  if (suppr) suppr.onclick = async () => {
    c.missions = (c.missions || []).filter((x) => x.id !== missionId);
    await sauver('contributeurs', c);
    fermerModale(); toast('Mission supprimée'); router();
  };
}

function formulairePaiement(contributeurId) {
  const c = etat.contributeurs.find((x) => x.id === contributeurId);
  const b = bilanContributeur(c);
  ouvrirModale(`Paiement à ${esc(c.nom)}`, `
    <div class="form-grille">
      <label class="champ"><span>Montant ($ CA)</span><input name="montant" inputmode="decimal" required value="${b.du ? b.du.toFixed(2) : ''}"></label>
      <label class="champ"><span>Date</span><input name="date" type="date" value="${aujourdhui()}"></label>
      <label class="champ large"><span>Note <small>ex. : PayPal, référence…</small></span><input name="note" value="${esc(c.paiement || '')}"></label>
    </div>
    <p class="aide">À payer : ${formatArgent(b.du)} (${pluriel(b.terminees, 'mission terminée', 'missions terminées')}). Ceci note le virement, il ne le fait pas.</p>`, async (val) => {
    const montant = nombre(val.montant);
    if (!(montant > 0)) return false;
    await sauver('paiements', { id: db.nouvelId(), contributeurId, montant, date: val.date || aujourdhui(), note: val.note.trim() });
    toast('Paiement noté');
    router();
    return true;
  }, { ok: 'Noter le paiement' });
}

// ---------- Vérification anti-fraude des endroits des contributeurs ----------
// Le travail est dans js/verification.js. Ici : l'affichage (pastille sur chaque fiche,
// et le rapport complet derrière le bouton « Vérifier »).
const rapports = new Map(); // id endroit -> rapport
const carteTemp = new Map(); // résultats de la carte pas gardés (erreur réseau)
let indexVerif = null;

async function rapportDe(e, { carte = true, forcer = false } = {}) {
  if (forcer) { delete e.verifCarte; carteTemp.delete(e.id); }
  if (carte && !e.verifCarte && !carteTemp.has(e.id) && navigator.onLine && e.lat) {
    try {
      const res = await verif.chercherSurLaCarte(e);
      if (res && !res.erreur) e.verifCarte = res; else if (res) carteTemp.set(e.id, res);
    } catch (_) { /* pas d'internet : on vérifie le reste */ }
  }
  if (!indexVerif) indexVerif = await verif.indexPhotos(etat.endroits);
  const c = etat.contributeurs.find((x) => x.id === e.contributeurId);
  const vue = e.verifCarte || !carteTemp.has(e.id) ? e : { ...e, verifCarte: carteTemp.get(e.id) };
  const r = await verif.analyser(vue, { tous: etat.endroits, contributeur: c, index: indexVerif });
  e.verifNote = r.score;
  e.verifNiveau = r.niveau;
  await db.ecrire('endroits', e); // cache local seulement (sans changer la date de la fiche)
  rapports.set(e.id, r);
  return r;
}

const ICO_NIVEAU = { vert: 'circle-check-big', orange: 'triangle-alert', rouge: 'circle-x', info: 'info' };
const REPONSE = { vert: 'Oui', orange: 'Pas sûr', rouge: 'Non', info: 'À voir' };
const ICO_VERDICT = { vert: 'shield-check', orange: 'shield-alert', rouge: 'shield-x' };

function htmlVerdictMini(r) {
  return `
    <div class="verdict-ligne">
      <span class="pastille-verdict ${r.niveau}">${icone(ICO_VERDICT[r.niveau], { taille: 15 })} ${r.verdict} <b>${r.score}/100</b></span>
      <span class="feux">${r.questions.map((q) => `<i class="feu ${q.niveau}" title="${esc(q.titre)} ${REPONSE[q.niveau]}">${icone(q.ico, { taille: 13 })}</i>`).join('')}</span>
    </div>
    <p class="verdict-raison">${esc(r.raison)}${r.enLigne ? '' : ' <span class="aide">(carte pas encore vérifiée)</span>'}</p>`;
}

// Copie la photo puis ouvre le moteur de recherche d'images : il reste à coller (Ctrl+V).
function chercherEnLigne(pid, moteur) {
  const m = verif.MOTEURS_IMAGE.find(([k]) => k === moteur) || verif.MOTEURS_IMAGE[0];
  window.open(m[2], '_blank', 'noopener');
  const png = db.lire('photos', pid).then(async (p) => {
    const bmp = await createImageBitmap(p.blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    return new Promise((ok) => c.toBlob(ok, 'image/png'));
  });
  navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    .then(() => toast(`Photo copiée : dans ${m[1]}, fais Ctrl+V`, { ton: 'ok' }))
    .catch(() => toast('Copie impossible : enregistre la photo et dépose-la dans la page', { ton: 'erreur' }));
}

async function decider(id, statut, raison = '') {
  const e = endroit(id);
  Object.assign(e, { statut, decideLe: new Date().toISOString(), raisonRefus: raison || undefined });
  await sauver('endroits', e);
}
function demanderRefus(id, raison = '') {
  ouvrirModale('Refuser cet endroit ?', `<label class="champ"><span>Raison <small>optionnel, pour l'expliquer à l'éclaireur</small></span><input name="raison" value="${esc(raison)}" placeholder="Ex. : photo floue, endroit fermé…"></label>`, async (val) => {
    await decider(id, 'refuse', val.raison.trim());
    toast('Endroit refusé');
    router();
    return true;
  }, { ok: 'Refuser', danger: true });
}

// Le rapport complet : 5 questions, une réponse claire pour chacune, et de quoi vérifier soi-même.
async function ouvrirRapport(id, forcer = false) {
  const e = endroit(id);
  if (!e) return;
  const cat = categorie(e);
  const c = etat.contributeurs.find((x) => x.id === e.contributeurId);
  modale.innerHTML = `<div class="mod-fond" data-fermer></div><div class="mod mod-rapport" role="dialog" aria-modal="true"><div class="rapport-attente">${icone('scan-search', { taille: 30, epaisseur: 1.6 })}<b>Vérification de « ${esc(e.nom)} »…</b><span>Photos, position, carte du monde, historique de l'éclaireur.</span></div></div>`;
  modale.hidden = false;
  modale.querySelectorAll('[data-fermer]').forEach((b) => { b.onclick = fermerModale; });
  const r = await rapportDe(e, { forcer });
  if (modale.hidden) return;
  const lienBtn = (href, ico, texte) => `<a class="btn ghost sm" href="${esc(href)}" target="_blank" rel="noopener">${icone(ico, { taille: 14 })} ${texte}</a>`;
  const pireRaison = r.questions.flatMap((q) => q.points).find((p) => p.niveau === 'rouge')?.texte || '';
  modale.innerHTML = `
    <div class="mod-fond" data-fermer></div>
    <div class="mod mod-rapport" role="dialog" aria-modal="true">
      <header class="rapport-tete ${r.niveau}">
        <div class="rapport-note"><b>${r.score}</b><small>/100</small></div>
        <div class="rapport-titre">
          <span class="pastille-verdict ${r.niveau}">${icone(ICO_VERDICT[r.niveau], { taille: 15 })} ${r.verdict}</span>
          <h2>${esc(e.nom)}</h2>
          <p>${esc([cat.nom, [e.ville, e.pays].filter(Boolean).join(', ')].filter(Boolean).join(' · '))} · par ${esc(c?.nom || 'inconnu')}</p>
        </div>
        <button type="button" class="ico-btn" data-fermer aria-label="Fermer">${icone('x', { taille: 18 })}</button>
      </header>
      <div class="rapport-corps">
        <p class="rapport-raison">${icone(ICO_NIVEAU[r.niveau === 'vert' ? 'vert' : r.niveau], { taille: 16 })} ${esc(r.raison)}</p>
        <div class="rapport-grille">
          <div class="questions">
            ${r.questions.map((q) => `
              <section class="question ${q.niveau}">
                <div class="q-tete">${icone(q.ico, { taille: 16 })}<b>${esc(q.titre)}</b><span class="reponse">${REPONSE[q.niveau]}</span></div>
                <ul>${q.points.map((p) => `<li class="${p.niveau}">${icone(ICO_NIVEAU[p.niveau], { taille: 14 })}<span>${esc(p.texte)}</span></li>`).join('')}</ul>
              </section>`).join('')}
          </div>
          <aside class="rapport-outils">
            ${e.photos?.length ? `
              <div class="outil">
                <h4>Chercher la photo sur Internet</h4>
                <p class="aide">Un clic copie la photo et ouvre le site : fais Ctrl+V. Si elle existe déjà ailleurs, elle a été volée.</p>
                <div class="rapport-photos">${r.photos.map((p) => `
                  <div class="r-photo ${p.niveau}"><img data-photo="${esc(p.id)}" alt="">
                    <div class="moteurs">${verif.MOTEURS_IMAGE.map(([k, nom]) => `<button type="button" data-chercher="${esc(p.id)}" data-moteur="${k}">${nom}</button>`).join('')}</div>
                  </div>`).join('')}</div>
              </div>` : ''}
            ${e.lat ? `
              <div class="outil">
                <h4>Sur la carte</h4>
                <div class="carte rapport-carte" id="carte-rapport"></div>
                <p class="legende"><i class="pt-endroit"></i> position envoyée ${r.carte.photo ? '<i class="pt-photo"></i> où la photo a été prise' : ''} ${r.carte.trouve ? '<i class="pt-osm"></i> trouvé sur OpenStreetMap' : ''}</p>
                <div class="rangee-btn">
                  ${lienBtn(verif.liens.googleMaps(e), 'map', 'Google Maps')}
                  ${lienBtn(verif.liens.streetView(e), 'eye', 'Street View')}
                </div>
              </div>` : ''}
            <div class="outil">
              <h4>Autres vérifications</h4>
              <div class="rangee-btn">
                ${(e.description || '').length >= 40 ? lienBtn(verif.liens.texte(e), 'search', 'Texte copié d\'Internet ?') : ''}
                <button type="button" class="btn ghost sm" id="reverifier">${icone('refresh-cw', { taille: 14 })} Revérifier la carte</button>
              </div>
            </div>
            <div class="outil">
              <h4>Lui demander une preuve</h4>
              <p class="aide">Un message poli, prêt à copier : une vidéo de 10 secondes devant l'endroit, ou un appel vidéo.</p>
              <div class="rangee-btn">
                <button type="button" class="btn ghost sm" data-preuve="en">${icone('copy', { taille: 14 })} En anglais</button>
                <button type="button" class="btn ghost sm" data-preuve="fr">${icone('copy', { taille: 14 })} En français</button>
              </div>
            </div>
          </aside>
        </div>
        <p class="aide rapport-honnete">${icone('info', { taille: 13 })} Pas sûr à 100 %. En cas de doute, utilise les boutons ci-dessus.</p>
      </div>
      <footer class="mod-pied">
        ${e.statut === 'en_attente' ? `
          <button type="button" class="btn danger" id="r-refuser">${icone('x', { taille: 15 })} Refuser</button>
          <button type="button" class="btn" id="r-accepter">${icone('check', { taille: 15 })} Accepter</button>` : `<span class="aide">Déjà ${e.statut === 'accepte' ? 'accepté' : 'refusé'}.</span><button type="button" class="btn ghost" data-fermer>Fermer</button>`}
      </footer>
    </div>`;
  modale.querySelectorAll('[data-fermer]').forEach((b) => { b.onclick = fermerModale; });
  afficherPhotos(modale);
  modale.querySelectorAll('[data-chercher]').forEach((b) => { b.onclick = () => chercherEnLigne(b.dataset.chercher, b.dataset.moteur); });
  modale.querySelectorAll('[data-preuve]').forEach((b) => {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(verif.messagePreuve(e, c, b.dataset.preuve)); toast('Message copié : colle-le dans ta conversation avec lui', { ton: 'ok' }); } catch (_) { toast('Copie impossible', { ton: 'erreur' }); }
    };
  });
  modale.querySelector('#reverifier').onclick = () => ouvrirRapport(id, true);
  const acc = modale.querySelector('#r-accepter');
  if (acc) acc.onclick = async () => { await decider(id, 'accepte'); fermerModale(); toast('Endroit accepté', { ton: 'ok' }); router(); };
  const ref = modale.querySelector('#r-refuser');
  if (ref) ref.onclick = () => demanderRefus(id, pireRaison);
  const zoneCarte = modale.querySelector('#carte-rapport');
  if (zoneCarte && window.L) {
    const m = L.map(zoneCarte, { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', { maxZoom: 19, subdomains: 'abc', attribution: '© OpenStreetMap' }).addTo(m);
    const pts = [];
    const rond = (p, classe, titre) => { pts.push([p.lat, p.lng]); L.marker([p.lat, p.lng], { icon: L.divIcon({ className: `pt-carte ${classe}`, html: '<span></span>', iconSize: [18, 18] }), title: titre }).addTo(m); };
    if (r.carte.trouve) rond(r.carte.trouve, 'pt-osm', `OpenStreetMap : ${r.carte.trouve.nom}`);
    if (r.carte.photo) rond(r.carte.photo, 'pt-photo', 'Photo prise ici');
    rond(r.carte.endroit, 'pt-endroit', 'Position envoyée');
    if (pts.length > 1) m.fitBounds(pts, { padding: [30, 30], maxZoom: 17 }); else m.setView(pts[0], 16);
  }
}

function ongletSoumissions(zone) {
  const liste = aValider().sort((a, b) => (a.recuLe || '').localeCompare(b.recuLe || ''));
  indexVerif = null;
  if (!liste.length) {
    zone.innerHTML = `<div class="panel vide-bloc">${premium.mascotte('fete', 84)}<b>Rien à valider</b><span>Quand tu importes le fichier d'un éclaireur (dans « Mes données »), ses nouveaux endroits arrivent ici et sont vérifiés tout seuls.</span></div>`;
    return;
  }
  zone.innerHTML = `
    <div class="panel bandeau-verif">
      <span class="rond-ico">${icone('scan-search', { taille: 20 })}</span>
      <div><b id="verif-etat">Vérification de ${pluriel(liste.length, 'endroit')}…</b><p>Chaque fiche reçoit une note sur 100 : photo volée, endroit qui n'existe pas, personne pas sur place, copier-coller, doublon. Clique « Vérifier » pour voir le détail.</p></div>
      <button class="btn" id="accepter-verts" disabled>${icone('shield-check', { taille: 15 })} Accepter les fiables</button>
    </div>
    <div class="soumissions">
      ${liste.map((e) => {
        const cat = categorie(e);
        const c = etat.contributeurs.find((x) => x.id === e.contributeurId);
        return `
          <article class="panel soum" style="--c:${cat.couleur}" data-soum="${esc(e.id)}">
            <div class="soum-photo">${iconeCat(e.categorie, { taille: 26, epaisseur: 1.5 })}${e.photos?.length ? `<img data-photo="${esc(e.photos[0])}" alt="">` : ''}${e.photos?.length > 1 ? `<span class="soum-nb">${e.photos.length} photos</span>` : ''}</div>
            <div class="soum-corps">
              <span class="c-cat">${iconeCat(e.categorie, { taille: 12 })}${esc([cat.nom, e.sousType || e.type, e.complexe ? 'trajet complexe, compte double' : ''].filter(Boolean).join(', '))}</span>
              <b class="soum-nom">${esc(e.nom)}</b>
              <small>${esc([e.ville, e.pays].filter(Boolean).join(', '))}. Par ${esc(c?.nom || 'inconnu')}${e.recuLe ? `, reçu le ${esc(dateCourte(e.recuLe))}` : ''}</small>
              ${e.description ? `<p class="soum-desc">${esc(e.description)}</p>` : ''}
              <div class="verdict" data-verdict="${esc(e.id)}"><div class="verdict-ligne"><span class="pastille-verdict attente">${icone('scan-search', { taille: 15 })} Vérification…</span></div></div>
            </div>
            <div class="soum-actions">
              <button class="btn" data-rapport="${esc(e.id)}">${icone('scan-search', { taille: 15 })} Vérifier</button>
              <button class="btn ghost sm" data-accepter="${esc(e.id)}">${icone('check', { taille: 14 })} Accepter</button>
              <button class="btn danger sm" data-refuser="${esc(e.id)}">${icone('x', { taille: 14 })} Refuser</button>
            </div>
          </article>`;
      }).join('')}
    </div>`;
  afficherPhotos(zone);
  zone.querySelectorAll('[data-rapport]').forEach((b) => { b.onclick = () => ouvrirRapport(b.dataset.rapport); });
  zone.querySelectorAll('[data-accepter]').forEach((b) => {
    b.onclick = async () => {
      const r = rapports.get(b.dataset.accepter);
      if (r?.niveau === 'rouge' && !confirm(`Cette fiche a la note ${r.score}/100 (${r.raison}). L'accepter quand même ?`)) return;
      await decider(b.dataset.accepter, 'accepte'); toast('Endroit accepté', { ton: 'ok' }); router();
    };
  });
  zone.querySelectorAll('[data-refuser]').forEach((b) => { b.onclick = () => demanderRefus(b.dataset.refuser, rapports.get(b.dataset.refuser)?.niveau === 'rouge' ? rapports.get(b.dataset.refuser).raison : ''); });

  // Vérifie tout, une fiche à la fois (la carte en ligne accepte une demande par seconde).
  (async () => {
    let fait = 0;
    const etatTxt = () => zone.querySelector('#verif-etat');
    for (const e of liste) {
      if (!zone.isConnected) return;
      const r = await rapportDe(e);
      fait++;
      const boite = zone.querySelector(`[data-verdict="${CSS.escape(e.id)}"]`);
      if (boite) { boite.className = `verdict ${r.niveau}`; boite.innerHTML = htmlVerdictMini(r); }
      if (etatTxt() && fait < liste.length) etatTxt().textContent = `Vérification… ${fait} sur ${liste.length}`;
    }
    const n = (k) => liste.filter((e) => rapports.get(e.id)?.niveau === k).length;
    if (etatTxt()) etatTxt().textContent = `${pluriel(n('vert'), 'fiable', 'fiables')}, ${n('orange')} à regarder, ${pluriel(n('rouge'), 'fraude probable', 'fraudes probables')}`;
    const surs = liste.filter((e) => rapports.get(e.id)?.niveau === 'vert');
    const bouton = zone.querySelector('#accepter-verts');
    if (!bouton) return;
    bouton.disabled = !surs.length;
    bouton.innerHTML = `${icone('shield-check', { taille: 15 })} ${surs.length ? `Accepter les ${surs.length} fiables` : 'Aucune fiche fiable'}`;
    bouton.onclick = async () => {
      for (const e of surs) await decider(e.id, 'accepte');
      toast(pluriel(surs.length, 'endroit accepté', 'endroits acceptés'));
      router();
    };
  })();
}

function ongletPaiements(zone, bilans) {
  const tries = [...etat.paiements].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const nom = (id) => etat.contributeurs.find((c) => c.id === id)?.nom || 'Éclaireur supprimé';
  const dus = bilans.filter((x) => x.b.du > 0).sort((a, b) => b.b.du - a.b.du);
  zone.innerHTML = `
    <div class="grille-2">
      <section class="panel">
        <div class="panel-tete"><h3>À payer</h3></div>
        ${dus.length ? `<ul class="lignes">${dus.map(({ c, b }) => `<li><span class="avatar petit">${initiales(c.nom)}</span><span class="l-txt"><b>${esc(c.nom)}</b><small>${pluriel(b.terminees, 'mission terminée', 'missions terminées')}, ${pluriel(b.acceptes, 'endroit')}</small></span><b class="l-montant">${formatArgent(b.du)}</b><button class="btn sm" data-payer="${esc(c.id)}">Payer</button></li>`).join('')}</ul>` : "<p class=\"vide-ligne\">Personne à payer pour l'instant.</p>"}
      </section>
      <section class="panel">
        <div class="panel-tete"><h3>Historique</h3></div>
        ${tries.length ? `<table class="tableau"><thead><tr><th>Date</th><th>Éclaireur</th><th>Note</th><th class="num">Montant</th><th></th></tr></thead><tbody>
          ${tries.map((p) => `<tr data-paiement="${esc(p.id)}"><td>${esc(dateCourte(p.date))}</td><td>${esc(nom(p.contributeurId))}</td><td class="doux">${esc(p.note || '')}</td><td class="num">${formatArgent(nombre(p.montant))}</td><td><button class="ico-btn rouge" data-effacer-paiement="${esc(p.id)}" aria-label="Effacer">${icone('trash-2', { taille: 14 })}</button></td></tr>`).join('')}
        </tbody></table>` : '<p class="vide-ligne">Aucun paiement noté.</p>'}
      </section>
    </div>`;
  zone.querySelectorAll('[data-payer]').forEach((b) => { b.onclick = () => formulairePaiement(b.dataset.payer); });
  zone.querySelectorAll('[data-effacer-paiement]').forEach((b) => {
    b.onclick = () => {
      const p = etat.paiements.find((x) => x.id === b.dataset.effacerPaiement);
      if (!p) return;
      etat.paiements = etat.paiements.filter((x) => x.id !== p.id);
      effacerAvecAnnuler('Paiement effacé', async () => { etat.paiements = etat.paiements.concat(p); await effacerEt('paiements', p.id); }, () => { etat.paiements = etat.paiements.concat(p); });
      router();
    };
  });
}

function ongletRegles(zone) {
  const r = etat.regles;
  zone.innerHTML = `
    <form class="panel regles marge-panel" id="regles">
      <div class="form-grille">
        <label class="champ"><span>Cachet par mission ($ CA)</span><input name="cachetMission" inputmode="decimal" value="${r.cachetMission}"></label>
        <fieldset class="champ large"><span>Objectif d'une ville <small>Activités = visites, expériences et sport.</small></span>
          <div class="cibles-ville">${GROUPES_VILLE.map(([k, nom]) => `<label class="champ"><span>${nom}</span><input name="cible-${k}" type="number" min="0" value="${r.cibles[k]}"></label>`).join('')}</div>
        </fieldset>
      </div>
      <div class="pied-form"><button class="btn">${icone('save', { taille: 15 })} Enregistrer les règles</button></div>
    </form>`;
  zone.querySelector('#regles').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const nouvelles = {
      cachetMission: nombre(f.get('cachetMission')) || REGLES_DEFAUT.cachetMission,
      cibles: Object.fromEntries(GROUPES_VILLE.map(([k]) => [k, Math.max(0, parseInt(f.get(`cible-${k}`), 10) || 0)])),
    };
    await db.ecrireReglage('reglesContrib', nouvelles);
    etat.regles = { ...REGLES_DEFAUT, ...nouvelles };
    toast('Règles enregistrées', { ton: 'ok' });
  };
}

// ---------- Mes données ----------
async function pageDonnees() {
  const cfg = await sync.lireConfig();
  const envoi = await sync.etat();
  app.innerHTML = `
    ${entete('Mes données', '')}
    <section class="panel lien-cell">
      <div class="panel-tete"><h3>${icone('refresh-cw', { taille: 16 })} Lien avec ton cellulaire</h3>${cfg ? `<span class="badge-ok">${icone('check', { taille: 13 })} Branché</span>` : ''}</div>
      ${cfg ? `
        <p class="doux" id="etat-sync">${esc(texteSync(envoi))}</p>
        <p class="doux" id="etat-cle">${icone('lock', { taille: 14 })} Clé GitHub : vérification…</p>
        <div class="head-actions gauche">
          <button class="btn sm" id="sync-maintenant">${icone('refresh-cw', { taille: 14 })} Synchroniser maintenant</button>
          <button class="btn ghost sm" id="sync-cle">Changer la clé</button>
          <button class="btn ghost sm" id="sync-debrancher">Débrancher</button>
        </div>
        <div id="zone-cle" hidden>
          <div class="form-grille"><label class="champ"><span>Nouvelle clé</span><input id="sync-jeton" type="password" placeholder="github_pat_…" spellcheck="false"></label></div>
          <p class="aide" id="sync-message"></p>
          <div class="head-actions gauche"><button class="btn sm" id="sync-enregistrer">Enregistrer</button></div>
        </div>` : `
        <div class="form-grille">
          <label class="champ"><span>Dossier GitHub privé</span><input id="sync-depot" value="${esc(DEPOT_DONNEES)}" spellcheck="false"></label>
          <label class="champ"><span>Clé d'accès GitHub</span><input id="sync-jeton" type="password" placeholder="github_pat_…" spellcheck="false"></label>
        </div>
        <p class="aide" id="sync-message"></p>
        <div class="head-actions gauche"><button class="btn sm" id="sync-brancher">${icone('link', { taille: 14 })} Brancher</button></div>`}
    </section>
    <div class="grille-2">
      <section class="panel">
        <div class="panel-tete"><h3>Importer un fichier</h3></div>
        <ol class="etapes-texte">
          <li>Sur le cell, ouvre l'appli, va dans <b>Réglages</b> et touche <b>Faire une copie de sauvegarde</b>.</li>
          <li>Envoie le fichier à ton ordi (courriel, AirDrop, Google Drive…).</li>
          <li>Dis de qui vient le fichier, puis choisis-le. Un fichier envoyé par l'appli des éclaireurs est reconnu tout seul.</li>
        </ol>
        <label class="champ"><span>Ce fichier vient de</span>
          <select id="source">
            <option value="">Moi (mon cellulaire)</option>
            ${etat.contributeurs.map((c) => `<option value="${esc(c.id)}">${esc(c.nom)} (éclaireur)</option>`).join('')}
          </select>
        </label>
        <p class="aide" id="aide-source">Tes endroits sont ajoutés ou mis à jour, et utilisables tout de suite.</p>
        <label class="btn btn-fichier">${icone('folder-open', { taille: 15 })} Choisir le fichier<input type="file" accept=".json,application/json" id="importer" hidden></label>
      </section>
      <section class="panel">
        <div class="panel-tete"><h3>Garder une copie</h3></div>
        <button class="btn ghost" id="exporter">${icone('download', { taille: 15 })} Télécharger une copie complète</button>
      </section>
    </div>`;
  if (cfg) {
    const p = app.querySelector('#etat-sync');
    const arret = sync.surChangement((e) => { if (document.body.contains(p)) p.textContent = texteSync(e); else arret(); });
    app.querySelector('#sync-maintenant').onclick = async (ev) => {
      ev.target.disabled = true;
      const n = await synchroniser(true);
      ev.target.disabled = false;
      toast(n === null ? 'La synchronisation n\'a pas marché' : n ? pluriel(n, 'nouvel endroit reçu', 'nouveaux endroits reçus') : 'Tout est à jour');
    };
    app.querySelector('#sync-debrancher').onclick = async () => { await sync.oublierConfig(); toast('Débranché'); router(); };
    sync.verifierCle(carnets.DEPOT_PAGES).then((v) => {
      const el = app.querySelector('#etat-cle');
      if (!el || !v) return;
      if (v.horsLigne) { el.innerHTML = `${icone('lock', { taille: 14 })} Clé GitHub : pas d'internet pour vérifier`; return; }
      const b = (nom, x) => `${x === 'ok' ? '✓' : '✗'} ${nom}`;
      const ok = v.studio === 'ok' && v.pages === 'ok';
      el.classList.toggle('mauvais', !ok);
      el.innerHTML = `${icone('lock', { taille: 14 })} Clé GitHub : ${b('Studio', v.studio)} · ${b('Pages clients', v.pages)}${ok ? '' : v.studio === 'cle' ? ' · clé refusée, change la clé' : v.pages !== 'ok' ? ` · donne aussi le dossier « ${esc(DEPOT_CARNETS.split('/')[1])} » à ta clé (Contents : Read and write)` : ` · donne le dossier « ${esc(DEPOT_DONNEES)} » à ta clé`}`;
    });
    app.querySelector('#sync-cle').onclick = () => { const z = app.querySelector('#zone-cle'); z.hidden = !z.hidden; };
    app.querySelector('#sync-enregistrer').onclick = async (ev) => {
      const msg = app.querySelector('#sync-message');
      ev.target.disabled = true;
      msg.textContent = 'Vérification…';
      const t = await sync.tester(cfg.depot, app.querySelector('#sync-jeton').value);
      ev.target.disabled = false;
      if (!t.ok) { msg.textContent = t.message; return; }
      await sync.enregistrerConfig(t.depot, app.querySelector('#sync-jeton').value);
      toast('Nouvelle clé enregistrée', { ton: 'ok' });
      router();
    };
  } else {
    app.querySelector('#sync-brancher').onclick = async (ev) => {
      const msg = app.querySelector('#sync-message');
      ev.target.disabled = true;
      msg.textContent = 'Vérification…';
      const t = await sync.tester(app.querySelector('#sync-depot').value, app.querySelector('#sync-jeton').value);
      ev.target.disabled = false;
      if (!t.ok) { msg.textContent = t.message; return; }
      await sync.enregistrerConfig(t.depot, app.querySelector('#sync-jeton').value);
      msg.textContent = 'Branché ! Réception de tes endroits…';
      await synchroniser(true);
      await sync.toutMarquer(['voyages', 'contributeurs', 'paiements']);
      const contrib = etat.endroits.filter((e) => e.contributeurId);
      sync.marquer(contrib.map(sync.cheminEndroit), contrib.flatMap((e) => (e.photos || []).map(sync.cheminPhoto)));
      toast('Branché à ton cellulaire');
      router();
    };
  }
  const source = app.querySelector('#source');
  source.onchange = () => {
    app.querySelector('#aide-source').textContent = source.value
      ? 'Ses endroits arrivent dans « Éclaireurs > À valider ». Ils seront utilisables une fois acceptés.'
      : 'Tes endroits sont ajoutés ou mis à jour, et utilisables tout de suite.';
  };
  app.querySelector('#importer').onchange = async (ev) => {
    const fichier = ev.target.files[0];
    if (!fichier) return;
    try {
      const donnees = JSON.parse(await fichier.text());
      let qui = source.value;
      if (donnees.type === 'contribution' && donnees.contributeur?.id) {
        qui = donnees.contributeur.id;
        if (!etat.contributeurs.some((c) => c.id === qui)) await sauver('contributeurs', { id: qui, nom: donnees.contributeur.nom || 'Contributeur', creeLe: new Date().toISOString() });
      }
      if (qui) {
        const n = await db.importerContribution(donnees, qui);
        await charger();
        const siens = etat.endroits.filter((e) => e.contributeurId === qui);
        sync.marquer(siens.map(sync.cheminEndroit), siens.flatMap((e) => (e.photos || []).map(sync.cheminPhoto)));
        toast(`${pluriel(n, 'nouvel endroit', 'nouveaux endroits')} à valider`);
        location.hash = '#/a-valider';
        return;
      }
      const n = await db.importerTout(donnees);
      await charger();
      toast(pluriel(n, 'endroit ajouté ou mis à jour', 'endroits ajoutés ou mis à jour'));
      router();
    } catch (err) {
      toast(err.message || 'Ce fichier ne peut pas être lu.');
    }
    ev.target.value = '';
  };
  app.querySelector('#exporter').onclick = async () => {
    const donnees = await db.exporterTout();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(donnees)], { type: 'application/json' }));
    a.download = `studio-voyages-copie-${aujourdhui()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}

// ---------- Lien avec le cellulaire ----------
function texteSync(e) {
  const quand = e.dernier ? `Dernière synchro : ${new Date(e.dernier).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' })}` : '';
  if (e.horsLigne) return `Pas d'internet. ${quand}`;
  if (e.enAttente && e.erreur) return `${/401/.test(e.erreur) ? 'Clé refusée : change la clé' : `${e.enAttente} en attente : GitHub ne répond pas`}. ${quand}`;
  if (e.enAttente) return `Envoi en cours (${e.enAttente}). ${quand}`;
  return `✓ Tout est à jour. ${quand}`;
}

// Reçoit les nouveautés du cellulaire, puis envoie ce que le Studio a changé.
// Retourne le nombre de nouveaux endroits (null si erreur).
let derniereSync = 0;
async function synchroniser(forcer = false) {
  if (!(await sync.lireConfig())) return 0;
  if (!forcer && Date.now() - derniereSync < 60000) return 0;
  derniereSync = Date.now();
  try {
    const signature = () => [...etat.carnets, ...etat.voyages].map((x) => `${x.id}:${x.modifieLe}`).sort().join('|');
    const avant = signature();
    const { nouveaux } = await sync.recevoir();
    const recus = await liensDemande.relever();
    await charger();
    if (recus.length) toast(recus.length > 1 ? `${recus.length} nouvelles demandes de voyage` : `Nouvelle demande de ${recus[0].nom || recus[0].client || 'voyage'}`);
    // Un client créé, archivé ou supprimé sur le cell : la page se met à jour (jamais pendant qu'on écrit).
    const clientsChanges = avant !== signature();
    const tranquille = modale.hidden && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && !document.activeElement?.isContentEditable;
    if ((recus.length || clientsChanges) && !nouveaux && tranquille && !/^#\/(voyage|carnet)\//.test(location.hash)) router();
    if (nouveaux) {
      toast(pluriel(nouveaux, 'nouvel endroit reçu du cellulaire', 'nouveaux endroits reçus du cellulaire'));
      // Ne pas redessiner une page où l'on est en train d'écrire.
      if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) && !document.activeElement?.isContentEditable && modale.hidden) router();
      else rendreSide();
    }
    sync.envoyerBientot(200);
    return nouveaux;
  } catch (_) {
    return null;
  }
}
setInterval(() => synchroniser(), 120000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') synchroniser(); });

// ---------- Clic droit partout (et appui long sur écran tactile) ----------
// Chaque chose a son menu : voyage, client, demande, éclaireur, paiement, endroit à valider.
// Le même menu s'ouvre avec le bouton « ⋯ » de la ligne. Maj + clic droit : menu du navigateur.
const nouvelOnglet = (hash) => window.open(`${location.pathname}${location.search}${hash}`, '_blank', 'noopener');
const voyageParId = (id) => etat.voyages.find((v) => v.id === id);
const clientParId = (id) => etat.carnets.find((c) => c.id === id);

function itemsVoyage(v) {
  const cl = clientDuVoyage(v);
  return {
    titre: v.titre,
    sous: [cl ? nomDuClient(cl) : v.modele ? 'Modèle' : '', itineraire(v)].filter(Boolean).join(' · '),
    items: [
      { texte: 'Ouvrir', ico: 'arrow-right', raccourci: 'Entrée', action: () => { location.hash = `#/voyage/${v.id}`; } },
      { texte: 'Ouvrir dans un nouvel onglet', ico: 'external-link', action: () => nouvelOnglet(`#/voyage/${v.id}`) },
      { texte: 'Voir la page client', ico: 'eye', action: () => { location.hash = `#/voyage/${v.id}/client`; } },
      cl && { texte: `Fiche de ${nomDuClient(cl)}`, ico: 'user', action: () => { location.hash = `#/fiche/${cl.id}`; } },
      '-',
      { texte: 'Renommer', ico: 'pencil', action: () => renommerVoyage(v) },
      { texte: v.modele ? 'Utiliser ce modèle' : 'Dupliquer', ico: 'copy', action: async () => { const copie = dupliquer(v); await sauver('voyages', copie); toast(v.modele ? 'Nouveau voyage créé à partir du modèle' : 'Copie créée'); location.hash = `#/voyage/${copie.id}`; } },
      { texte: v.vendu ? 'Plus vendu' : 'Marquer vendu', ico: 'banknote', coche: v.vendu, action: async () => { v.vendu = !v.vendu; v.venduLe = v.vendu ? v.venduLe || aujourdhui() : ''; await sauver('voyages', v); toast(v.vendu ? 'Marqué comme vendu' : 'Plus marqué comme vendu'); router(); } },
      { texte: v.modele ? 'Retirer des modèles' : 'Faire un modèle réutilisable', ico: 'layers', coche: v.modele, action: async () => { v.modele = !v.modele; await sauver('voyages', v); toast(v.modele ? 'Ajouté aux modèles' : 'Retiré des modèles'); router(); } },
      cl && cl.actif && { texte: 'Archiver le client', ico: 'archive', action: async () => { await archiverClient(cl, true); toast('Client archivé', { annuler: async () => { await archiverClient(cl, false); router(); } }); router(); } },
      '-',
      { texte: 'Supprimer', ico: 'trash-2', danger: true, raccourci: 'Suppr', action: () => demanderSuppressionVoyage(v) },
    ],
  };
}

function itemsClient(c) {
  const v = voyageDuCarnet(c);
  const cl = c.client || {};
  const lien = lienClient(new URL('../', location.href).href, c.id, c.cle);
  return {
    titre: nomDuClient(c),
    sous: [c.actif ? 'En cours' : 'Archivé', destinationClient(c)].filter(Boolean).join(' · '),
    items: [
      { texte: 'Ouvrir la fiche', ico: 'user', raccourci: 'Entrée', action: () => { location.hash = `#/fiche/${c.id}`; } },
      v && { texte: 'Ouvrir son voyage', ico: 'route', action: () => { location.hash = `#/voyage/${v.id}`; } },
      { texte: 'Nouveau voyage pour ce client', ico: 'plus', action: async () => { if (!c.actif) await archiverClient(c, false); const nv = await nouveauVoyagePour(c); toast('Voyage créé', { ton: 'ok' }); location.hash = `#/voyage/${nv.id}`; } },
      { texte: 'Modifier', ico: 'pencil', action: () => formulaireClient(c) },
      '-',
      { texte: 'Copier le lien de sa page', ico: 'link', action: async () => toast((await copier(lien)) ? 'Lien copié' : 'Copie impossible') },
      { texte: 'Voir sa page', ico: 'eye', action: () => window.open(lienPageClient(c), '_blank', 'noopener') },
      cl.courriel && { texte: 'Copier son courriel', ico: 'mail', action: async () => toast((await copier(cl.courriel)) ? 'Courriel copié' : 'Copie impossible') },
      cl.courriel && { texte: 'Lui écrire', ico: 'mail', action: () => { location.href = `mailto:${cl.courriel}`; } },
      '-',
      { texte: c.actif ? 'Archiver' : 'Ressortir', ico: c.actif ? 'archive' : 'refresh-cw', action: async () => { await archiverClient(c, c.actif); toast(c.actif ? 'Client ressorti' : 'Client archivé', { annuler: async () => { await archiverClient(c, c.actif); router(); } }); router(); } },
      { texte: 'Supprimer partout', ico: 'trash-2', danger: true, action: () => confirmerSuppressionClient(c, location.hash || '#/clients') },
    ],
  };
}

async function oublierEtRedessiner(id, texte = 'Supprimé') {
  await liensDemande.oublierLien(id);
  etat.liens = (await db.tous('liens')).filter((l) => !l.efface);
  toast(texte);
  router();
}

function brancherMenusStudio() {
  brancherMenu(app, '[data-voyage]', (el) => { const v = voyageParId(el.dataset.voyage); return v ? itemsVoyage(v) : null; });
  brancherMenu(app, '[data-client]', (el) => { const c = clientParId(el.dataset.client); return c ? itemsClient(c) : null; });
  brancherMenu(app, '[data-lien]', (el) => {
    const l = etat.liens.find((x) => x.id === el.dataset.lien);
    if (!l) return null;
    return { titre: el.querySelector('b')?.textContent || 'Demande', sous: 'Demande reçue', items: [
      { texte: 'Créer le client', ico: 'user-plus', action: () => el.querySelector('[data-creer-client]')?.click() },
      { texte: 'Voir la demande', ico: 'eye', action: () => { location.hash = `#/demande/${l.code}`; } },
      '-',
      { texte: 'Supprimer la demande', ico: 'trash-2', danger: true, action: () => { etat.liens = etat.liens.filter((x) => x.id !== l.id); effacerAvecAnnuler('Demande supprimée', () => liensDemande.oublierLien(l.id), () => { etat.liens = etat.liens.concat(l); }); router(); } },
    ] };
  });
  brancherMenu(app, '[data-lien-attente]', (el) => {
    const l = etat.liens.find((x) => x.id === el.dataset.lienAttente);
    if (!l) return null;
    return { titre: l.client || 'Lien envoyé', sous: 'Pas encore rempli', items: [
      { texte: 'Copier le lien à nouveau', ico: 'copy', action: async () => toast((await copier(liensDemande.urlLien(new URL('../', location.href).href, l))) ? 'Lien copié' : 'Copie impossible') },
      '-',
      { texte: 'Supprimer ce lien', ico: 'trash-2', danger: true, action: () => oublierEtRedessiner(l.id) },
    ] };
  });
  brancherMenu(app, '[data-contrib]', (el) => {
    const c = etat.contributeurs.find((x) => x.id === el.dataset.contrib);
    if (!c) return null;
    const b = bilanContributeur(c);
    return { titre: c.nom, sous: [c.ville, c.pays].filter(Boolean).join(', '), items: [
      { texte: 'Modifier', ico: 'pencil', action: () => formulaireContributeur(c) },
      { texte: 'Son lien', ico: 'link', action: () => montrerInvitation(c) },
      { texte: 'Nouvelle mission', ico: 'plane', action: () => formulaireMission(c.id) },
      b.du > 0 && { texte: `Payer ${formatArgent(b.du)}`, ico: 'banknote', action: () => formulairePaiement(c.id) },
      '-',
      { texte: 'Supprimer cet éclaireur', ico: 'trash-2', danger: true, action: () => ouvrirModale(`Supprimer ${esc(c.nom)} ?`, '<p>Ses missions et ses paiements notés partent aussi. Ses endroits déjà acceptés restent dans tes endroits.</p>', async () => {
        await effacerEt('contributeurs', c.id);
        for (const p of etat.paiements.filter((x) => x.contributeurId === c.id)) await effacerEt('paiements', p.id);
        for (const e of etat.endroits.filter((x) => x.contributeurId === c.id && x.statut === 'en_attente')) { await db.effacer('endroits', e.id); sync.marquer(sync.cheminEndroit(e)); }
        etat.endroits = etat.endroits.filter((x) => !(x.contributeurId === c.id && x.statut === 'en_attente'));
        toast('Éclaireur supprimé'); router();
      }, { ok: 'Supprimer', danger: true }) },
    ] };
  });
  brancherMenu(app, '[data-mission]', (el) => {
    const [cid, mid] = el.dataset.mission.split('|');
    const c = etat.contributeurs.find((x) => x.id === cid);
    const m = c?.missions?.find((x) => x.id === mid);
    if (!m) return null;
    return { titre: m.ville || 'Mission', sous: STATUTS_MISSION[m.statut], items: [
      { texte: 'Modifier', ico: 'pencil', action: () => formulaireMission(cid, mid) },
      ...Object.entries(STATUTS_MISSION).map(([k, nom]) => ({ texte: nom, ico: '', coche: m.statut === k, action: async () => { m.statut = k; await sauver('contributeurs', c); toast(`Mission : ${nom.toLowerCase()}`); router(); } })),
      '-',
      { texte: 'Supprimer la mission', ico: 'trash-2', danger: true, action: async () => { c.missions = c.missions.filter((x) => x.id !== mid); await sauver('contributeurs', c); toast('Mission supprimée'); router(); } },
    ] };
  });
  brancherMenu(app, '[data-paiement]', (el) => [
    { texte: 'Effacer ce paiement', ico: 'trash-2', danger: true, action: () => el.querySelector('[data-effacer-paiement]')?.click() },
  ]);
  brancherMenu(app, '[data-soum]', (el) => {
    const e = etat.endroits.find((x) => x.id === el.dataset.soum);
    if (!e) return null;
    return { titre: e.nom, sous: [e.ville, e.pays].filter(Boolean).join(', '), items: [
      { texte: 'Vérifier en détail', ico: 'scan-search', action: () => ouvrirRapport(e.id) },
      { texte: 'Accepter', ico: 'check', action: () => el.querySelector('[data-accepter]')?.click() },
      lienCarte(e) && { texte: 'Ouvrir dans Google Maps', ico: 'map', action: () => window.open(lienCarte(e), '_blank', 'noopener') },
      '-',
      { texte: 'Refuser', ico: 'x', danger: true, action: () => demanderRefus(e.id) },
    ] };
  });
  // Ailleurs sur la page : les actions générales.
  brancherMenu(app.parentElement, '.app', (el, cible) => (cible.closest('a[href], img, .side') ? null : { items: [
    { texte: 'Recherche rapide', ico: 'search', raccourci: 'Ctrl K', action: ouvrirRecherche },
    '-',
    { texte: 'Nouveau client', ico: 'user-plus', raccourci: 'C', action: () => formulaireClient() },
    { texte: 'Nouveau voyage', ico: 'route', raccourci: 'N', action: creerVoyage },
    '-',
    { texte: 'Synchroniser maintenant', ico: 'refresh-cw', action: async () => { toast('Synchronisation…'); const n = await synchroniser(true); toast(n === null ? 'Pas de réseau : ça repartira tout seul' : 'À jour'); } },
    { texte: 'Raccourcis clavier', ico: 'info', raccourci: '?', action: montrerRaccourcis },
  ] }), { toucher: false });
}

// ---------- Recherche rapide (Ctrl+K) et raccourcis clavier ----------
function ouvrirRecherche() {
  ouvrirPalette(() => {
    const aller = (h) => () => { location.hash = h; };
    const pages = MENU.map(([href, ico, nom]) => ({ groupe: 'Pages', titre: nom, ico, action: aller(href), vide: true, poids: 2 }))
      .concat([{ groupe: 'Pages', titre: 'Clients archivés', ico: 'archive', action: aller('#/clients/archives'), mots: 'archives' }, { groupe: 'Pages', titre: 'À valider', ico: 'inbox', action: aller('#/a-valider'), mots: 'eclaireurs endroits' }]);
    const actions = [
      { groupe: 'Actions', titre: 'Nouveau client', ico: 'user-plus', raccourci: 'C', action: () => formulaireClient(), vide: true, poids: 4 },
      { groupe: 'Actions', titre: 'Nouveau voyage', ico: 'route', raccourci: 'N', action: creerVoyage, vide: true, poids: 4 },
      { groupe: 'Actions', titre: 'Copier le lien du formulaire public', ico: 'link', mots: 'demande formulaire', action: async () => toast((await copier(new URL('../demande.html', location.href).href)) ? 'Lien public copié' : 'Copie impossible') },
      { groupe: 'Actions', titre: 'Ajouter un éclaireur', ico: 'users', action: () => formulaireContributeur() },
      { groupe: 'Actions', titre: 'Synchroniser maintenant', ico: 'refresh-cw', mots: 'sync actualiser', action: () => synchroniser(true).then(() => toast('À jour')) },
      { groupe: 'Actions', titre: 'Raccourcis clavier', ico: 'info', raccourci: '?', action: montrerRaccourcis },
    ];
    const clients = [...etat.carnets].sort((a, b) => (b.modifieLe || '').localeCompare(a.modifieLe || '')).map((c, k) => ({
      groupe: 'Clients', titre: nomDuClient(c), sous: [c.actif ? '' : 'Archivé', destinationClient(c), c.client?.courriel].filter(Boolean).join(' · '),
      mots: [c.client?.courriel, c.client?.tel].join(' '), ico: 'user', action: aller(`#/fiche/${c.id}`), vide: c.actif && k < 5, poids: c.actif ? 3 : 0,
    }));
    const voyages = [...etat.voyages].sort((a, b) => (b.modifieLe || '').localeCompare(a.modifieLe || '')).map((v, k) => ({
      groupe: 'Voyages', titre: v.titre, sous: [v.modele ? 'Modèle' : v.client, itineraire(v)].filter(Boolean).join(' · '), ico: 'route', action: aller(`#/voyage/${v.id}`), vide: k < 4, poids: 1,
    }));
    const eclaireurs = etat.contributeurs.map((c) => ({ groupe: 'Éclaireurs', titre: c.nom, sous: [c.ville, c.pays].filter(Boolean).join(', '), ico: 'users', action: aller('#/contributeurs') }));
    return [...actions, ...clients, ...voyages, ...pages, ...eclaireurs];
  });
}

const RACCOURCIS = [
  ['Ctrl K', 'Recherche rapide : clients, voyages, pages'],
  ['C', 'Nouveau client'],
  ['N', 'Nouveau voyage'],
  ['/', 'Chercher dans la page'],
  ['G puis A', 'Aller à l’accueil'],
  ['G puis C', 'Aller aux clients'],
  ['G puis E', 'Aller aux éclaireurs'],
  ['G puis V', 'Aller aux ventes'],
  ['G puis D', 'Aller à Mes données'],
  ['Clic droit', 'Toutes les actions sur un voyage, un client, une demande…'],
  ['Maj + clic droit', 'Menu habituel du navigateur'],
  ['Échap', 'Fermer une fenêtre ou un menu'],
];
function montrerRaccourcis() {
  ouvrirModale('Raccourcis clavier', `<ul class="raccourcis">${RACCOURCIS.map(([k, t]) => `<li><span>${k.split(' ').map((x) => (x === 'puis' || x === '+' ? `<i>${x}</i>` : `<kbd>${esc(x)}</kbd>`)).join(' ')}</span><b>${esc(t)}</b></li>`).join('')}</ul>`, () => true, { ok: 'Compris' });
}

let touchePrecedente = { k: '', t: 0 };
document.addEventListener('keydown', (ev) => {
  // Ctrl+K (ou Cmd+K sur Mac) : partout, même dans un champ.
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === 'k') { ev.preventDefault(); fermerMenu(false); ouvrirRecherche(); return; }
  if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.defaultPrevented) return;
  const ecrit = ev.target.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  if (ecrit || !modale.hidden || menuOuvert() || paletteOuverte()) return;
  const k = ev.key.toLowerCase();
  const apresG = touchePrecedente.k === 'g' && Date.now() - touchePrecedente.t < 1200;
  touchePrecedente = { k, t: Date.now() };
  if (apresG) {
    const cible = { a: '#/', c: '#/clients', e: '#/contributeurs', v: '#/ventes', d: '#/donnees' }[k];
    if (cible) { ev.preventDefault(); location.hash = cible; }
    return;
  }
  if (k === 'c') { ev.preventDefault(); formulaireClient(); }
  else if (k === 'n') { ev.preventDefault(); creerVoyage(); }
  else if (ev.key === '?') { ev.preventDefault(); montrerRaccourcis(); }
  else if (k === '/') {
    const champ = app.querySelector('input[type=search], #recherche');
    ev.preventDefault();
    if (champ) champ.focus(); else ouvrirRecherche();
  } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && document.activeElement?.closest?.('[data-voyage]')) {
    const v = voyageParId(document.activeElement.closest('[data-voyage]').dataset.voyage);
    if (v) { ev.preventDefault(); demanderSuppressionVoyage(v); }
  }
});

// ---------- Démarrage ----------
// Permet d'installer le Studio comme une appli sur l'ordinateur (et de l'ouvrir sans internet).
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { updateViaCache: 'none' }).then((reg) => reg.update().catch(() => {})).catch(() => {});
}
rouvrirALAccueil();
// Plus d'internet : une bande en haut le dit, et que rien n'est perdu. Au retour, l'envoi reprend tout seul.
premium.surveillerConnexion({ hors: 'Pas d’internet', detail: 'Tout reste sur cet ordi, l’envoi reprendra tout seul', quandRetour: () => { try { sync.envoyerBientot(300); } catch (_) { /* rien */ } } });
brancherMenusStudio();
window.addEventListener('hashchange', router);
app.addEventListener('dragstart', (ev) => {
  const e = ev.target.closest?.('[data-endroit]');
  const it = ev.target.closest?.('[data-item]');
  if (e) ev.dataTransfer.setData('text/plain', `e:${e.dataset.endroit}`);
  else if (it) ev.dataTransfer.setData('text/plain', `i:${it.dataset.item}`);
  else return;
  ev.dataTransfer.effectAllowed = 'move';
});
charger().then(() => { db.demanderStockagePersistant(); return router(); }).then(() => synchroniser(true)).catch((err) => {
  app.innerHTML = `<p class="vide-ligne">Erreur au démarrage : ${esc(err.message)}</p>`;
});
