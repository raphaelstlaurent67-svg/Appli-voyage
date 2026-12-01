// LE fichier à changer le jour où le nom de l'entreprise est choisi.
// (Les titres des pages .html et des fichiers .webmanifest sont listés dans la liste du jour J.)
export const MARQUE = 'Voyage sur mesure';
// Où vivent l'appli et les pages des clients sur GitHub (propriétaire/projet).
export const DEPOT_PUBLIC = 'raphaelstlaurent67-svg/Appli-voyage';
// Le dossier public (à part) où vivent les carnets chiffrés des clients.
// Séparé du code : la clé GitHub de l'appli n'a donc aucun droit sur le code du site.
export const DEPOT_CARNETS = 'raphaelstlaurent67-svg/appli-voyage-carnets';
// Le dossier privé où partent les endroits, les photos et les clients.
export const DEPOT_DONNEES = 'appli-voyage-donnees';
// Le lien public du formulaire (bio Instagram, site…) : demande.html tout court.
// Les demandes arrivent dans l'appli (Clients > Demandes) et dans le Studio.
// « publique » = la clé qui FERME les demandes (tout le monde peut la voir, c'est voulu).
// La clé qui les OUVRE est seulement dans le dossier privé (cles/demandes.json).
// « cle » sert encore à nommer le canal et à lire les anciennes demandes.
export const DEMANDE_PUBLIQUE = {
  id: 'public', cle: '6uM6adax3RnnRBPuy_jG61bry9Et3wvG0EOURk18voA',
  publique: { kty: 'EC', crv: 'P-256', x: 'UiZ-DG1L0YShyvnBMi51hfYQEzNHn_Kdn9lU5Gmf2OA', y: '7dGfok9bZUPoYB7Aq7WR5jE4X6LIeZVFidstGx6mNfM' },
};
// Notification instantanée sur le téléphone de Raph à chaque nouvelle demande
// (appli gratuite « ntfy », sans compte : s'abonner à ce sujet, voir Réglages > Notifications).
// Le message ne contient que le prénom, la destination, la durée et le nombre de voyageurs.
export const ALERTE = 'av-u72iknsv9of7uypbzmzyplad';
// Le prénom qui signe les textos aux clients.
export const CONSEILLER = 'Raphaël';
// Lien de prise de rendez-vous Google Agenda (page de réservation gratuite). Vide = « Dites-moi le moment ».
export const LIEN_RDV = '';
