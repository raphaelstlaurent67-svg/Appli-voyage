// Où arrivent les demandes de voyage des clients.
// Raph : mets ici ton adresse courriel (et ton cell si tu veux). C'est tout.
// Quand un client touche « Envoyer », sa demande part toute seule à cette adresse,
// par le service gratuit FormSubmit (aucun compte à créer). La toute première fois,
// FormSubmit t'envoie un courriel « Activate form » : clique sur le bouton une seule fois.
export const CONTACT = {
  courriel: '', // ex. : 'voyages.exemple@gmail.com'
  cell: '438 367-5006', // ex. : '514 555-1234' (optionnel : le client peut aussi t'écrire par texto)
};

// Page « Qui je suis » du site (site/qui.html).
// Tant que la photo ET l'histoire sont vides, le lien vers la page reste caché sur le site.
// Le cell et le courriel affichés sur la page sont ceux de CONTACT, juste au-dessus.
export const QUI_JE_SUIS = {
  nom: 'Raphaël St-Laurent',
  role: 'Fondateur', // en anglais : roleEn
  roleEn: 'Founder',
  // Ta photo : mets le fichier dans le dossier « site » (ex. raphael.jpg) et écris son nom ici.
  photo: '', // ex. : 'raphael.jpg'
  // Ton histoire en quelques lignes. Une ligne vide = un nouveau paragraphe.
  histoire: ``,
  // La même en anglais (optionnel : vide = le texte français est montré aussi en anglais).
  histoireEn: ``,
};
