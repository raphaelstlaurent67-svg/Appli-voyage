// Stockage des données directement sur le téléphone (IndexedDB).
// Fonctionne sans internet. L'envoi automatique vers le Studio est dans sync.js.

const NOM_BASE = 'appli-voyage';
const CLES_SYNC = ['sync', 'syncShas', 'syncFile', 'syncDernier'];
const VERSION = 5; // 2 : voyages (générateur) · 3 : contributeurs et paiements · 4 : carnets clients en direct · 5 : liens de demande
let basePromise;

function ouvrir() {
  if (!basePromise) {
    basePromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(NOM_BASE, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('endroits')) db.createObjectStore('endroits', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('villes')) db.createObjectStore('villes', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('reglages')) db.createObjectStore('reglages', { keyPath: 'cle' });
        if (!db.objectStoreNames.contains('voyages')) db.createObjectStore('voyages', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('contributeurs')) db.createObjectStore('contributeurs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('paiements')) db.createObjectStore('paiements', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('carnets')) db.createObjectStore('carnets', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('liens')) db.createObjectStore('liens', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return basePromise;
}

async function transaction(magasin, mode, action) {
  const db = await ouvrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(magasin, mode);
    const store = tx.objectStore(magasin);
    const req = action(store);
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Ce qui est supprimé (clients, voyages, éclaireurs, paiements) laisse une petite trace « effacée » :
// sinon l'autre appareil (cell ou Studio) le ramènerait à la prochaine synchro. La trace est cachée partout.
const AVEC_TRACE = ['carnets', 'voyages', 'contributeurs', 'paiements'];
export const tousBruts = (magasin) => transaction(magasin, 'readonly', (s) => s.getAll());
export const lireBrut = (magasin, id) => transaction(magasin, 'readonly', (s) => s.get(id));
export const tous = async (magasin) => {
  const l = await tousBruts(magasin);
  return AVEC_TRACE.includes(magasin) ? l.filter((x) => !x.efface) : l;
};
export const lire = async (magasin, id) => {
  const x = await lireBrut(magasin, id);
  return x && x.efface && AVEC_TRACE.includes(magasin) ? undefined : x;
};
// Supprime pour de bon, partout : la trace part aussi vers l'autre appareil.
export const effacerAvecTrace = (magasin, id) => ecrire(magasin, { id, efface: true, modifieLe: new Date().toISOString() });
export const ecrire = (magasin, objet) => transaction(magasin, 'readwrite', (s) => s.put(objet));
export const effacer = (magasin, id) => transaction(magasin, 'readwrite', (s) => s.delete(id));
export const vider = (magasin) => transaction(magasin, 'readwrite', (s) => s.clear());

export function nouvelId() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

export async function lireReglage(cle, defaut) {
  const r = await lire('reglages', cle);
  return r ? r.valeur : defaut;
}

export const ecrireReglage = (cle, valeur) => ecrire('reglages', { cle, valeur });

// Demande au navigateur de ne pas effacer les données quand l'espace manque.
export async function demanderStockagePersistant() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (_) { /* pas grave */ }
  return false;
}

// ---- Sauvegarde dans un fichier (export / import) ----

function blobVersTexte(blob) {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(lecteur.result);
    lecteur.onerror = () => reject(lecteur.error);
    lecteur.readAsDataURL(blob);
  });
}

// Décodé à la main : fetch('data:…') est bloqué par la règle de sécurité des pages (connect-src),
// et les photos d'une copie ou d'un éclaireur n'arrivaient jamais.
async function texteVersBlob(dataUrl) {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(String(dataUrl || ''));
  if (!m) throw new Error('Photo illisible dans ce fichier.');
  if (!m[2]) return new Blob([decodeURIComponent(m[3])], { type: m[1] || 'text/plain' });
  const bin = atob(m[3]);
  const octets = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
  return new Blob([octets], { type: m[1] || 'application/octet-stream' });
}

export async function exporterTout() {
  const photos = await tous('photos');
  const photosTexte = [];
  for (const p of photos) photosTexte.push({ id: p.id, data: await blobVersTexte(p.blob) });
  return {
    format: 'appli-voyage',
    version: 1,
    exporteLe: new Date().toISOString(),
    endroits: await tous('endroits'),
    villes: await tous('villes'),
    voyages: await tous('voyages'),
    contributeurs: await tous('contributeurs'),
    paiements: await tous('paiements'),
    carnets: await tous('carnets'),
    // La clé GitHub et l'état de l'envoi automatique ne sortent jamais dans une copie.
    reglages: (await tous('reglages')).filter((r) => !CLES_SYNC.includes(r.cle)),
    photos: photosTexte,
  };
}

// Ajoute le contenu d'une sauvegarde. Un endroit déjà présent (même identifiant)
// est remplacé seulement si la version importée est plus récente.
export async function importerTout(donnees) {
  if (!donnees || donnees.format !== 'appli-voyage') throw new Error("Ce fichier n'est pas une sauvegarde de l'appli.");
  let ajoutes = 0;
  for (const e of donnees.endroits || []) {
    const actuel = await lire('endroits', e.id);
    if (!actuel || (e.modifieLe || '') > (actuel.modifieLe || '')) { await ecrire('endroits', e); ajoutes++; }
  }
  for (const v of donnees.villes || []) {
    const actuelle = await lire('villes', v.id);
    if (!actuelle || (v.modifieLe || '') > (actuelle.modifieLe || '')) await ecrire('villes', v);
  }
  for (const v of donnees.voyages || []) {
    const actuel = await lireBrut('voyages', v.id);
    if (actuel?.efface) continue;
    if (!actuel || (v.modifieLe || '') > (actuel.modifieLe || '')) await ecrire('voyages', v);
  }
  for (const magasin of ['contributeurs', 'paiements', 'carnets']) {
    for (const x of donnees[magasin] || []) {
      const actuel = await lireBrut(magasin, x.id);
      if (actuel?.efface) continue;
      if (!actuel || (x.modifieLe || '') > (actuel.modifieLe || '')) await ecrire(magasin, x);
    }
  }
  for (const r of donnees.reglages || []) if (!CLES_SYNC.includes(r.cle)) await ecrire('reglages', r);
  for (const p of donnees.photos || []) {
    if (!(await lire('photos', p.id))) await ecrire('photos', { id: p.id, blob: await texteVersBlob(p.data) });
  }
  return ajoutes;
}

// Fichier envoyé par un contributeur : on prend seulement ses endroits et ses photos.
// Ils arrivent « à valider » ; un endroit déjà accepté ou refusé garde sa décision.
// Ce que seul le Studio décide : un fichier d'éclaireur ne peut pas l'apporter tout fait
// (ex. un résultat de carte « trouvé » inventé pour passer la vérification anti-fraude).
const CHAMPS_STUDIO = ['statut', 'decideLe', 'recuLe', 'raisonRefus', 'raison', 'verifCarte', 'verifNote', 'verifNiveau', 'contributeurId', 'paye', 'payeLe'];
// Une photo reçue doit être une image (jamais une page web ou un script déguisé).
const PHOTO_OK = /^data:image\/(jpeg|png|webp|gif|heic|heif|avif);base64,/i;

export async function importerContribution(donnees, contributeurId) {
  if (!donnees || donnees.format !== 'appli-voyage') throw new Error("Ce fichier n'est pas une sauvegarde de l'appli.");
  let nouveaux = 0;
  const photosPermises = new Set();
  for (const brut of Array.isArray(donnees.endroits) ? donnees.endroits : []) {
    if (!brut || typeof brut !== 'object' || typeof brut.id !== 'string' || !brut.id) continue;
    const e = { ...brut };
    for (const k of CHAMPS_STUDIO) delete e[k];
    const actuel = await lire('endroits', e.id);
    // Un endroit qui est à TOI (ou à un autre éclaireur) n'est jamais remplacé par le fichier d'un éclaireur :
    // sinon une erreur (ou un tricheur) pourrait prendre tes fiches et se faire payer pour elles.
    if (actuel && actuel.contributeurId !== contributeurId) continue;
    if (actuel && (e.modifieLe || '') <= (actuel.modifieLe || '')) continue;
    (e.photos || []).forEach((id) => photosPermises.add(id));
    const garde = actuel && actuel.statut !== 'en_attente';
    await ecrire('endroits', {
      ...e, contributeurId,
      statut: garde ? actuel.statut : 'en_attente',
      recuLe: actuel?.recuLe || new Date().toISOString(),
      decideLe: garde ? actuel.decideLe : undefined,
    });
    if (!actuel) nouveaux++;
  }
  for (const p of Array.isArray(donnees.photos) ? donnees.photos : []) {
    if (!p || !photosPermises.has(p.id) || !PHOTO_OK.test(String(p.data || ''))) continue;
    if (!(await lire('photos', p.id))) await ecrire('photos', { id: p.id, blob: await texteVersBlob(p.data) });
  }
  return nouveaux;
}
