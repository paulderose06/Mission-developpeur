// ============================================================
// lib/googleDocs.js
// Fonctions pour créer un Google Doc depuis un template
// et stocker le lien en base de données (Prisma)
// ============================================================
// 
// CE FICHIER EST TON LIVRABLE PRINCIPAL.
// Il expose deux fonctions :
//   - generateDocumentFromTemplate(params) → crée le doc Drive
//   - saveDocumentToDatabase(params)       → enregistre en DB
//
// Les autres membres appellent generateDocumentFromTemplate()
// en lui passant : templateId, formData, userId
// ============================================================

import { google } from "googleapis";
import { prisma } from "./prisma";

// ------------------------------------------------------------
// 1. AUTHENTIFICATION GOOGLE
// ------------------------------------------------------------
// On utilise un "Service Account" : un compte robot Google
// qui a accès à Drive sans que l'utilisateur ait à se
// reconnecter à chaque fois.
//
// Tu crées ce compte sur Google Cloud Console (voir GUIDE).
// Les credentials sont dans les variables d'environnement.
// ------------------------------------------------------------

function getGoogleAuth() {
  // Les credentials du service account sont stockés en JSON
  // dans la variable d'environnement GOOGLE_SERVICE_ACCOUNT_KEY
  const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);

  const auth = new google.auth.GoogleAuth({
    credentials,
    // Scopes = permissions demandées à Google
    scopes: [
      "https://www.googleapis.com/auth/drive",       // Accès Drive
      "https://www.googleapis.com/auth/documents",   // Accès Docs
    ],
  });

  return auth;
}

// ------------------------------------------------------------
// 2. FONCTION PRINCIPALE : générer un document
// ------------------------------------------------------------
//
// PARAMÈTRES attendus (ce que la Personne 3 t'envoie) :
// {
//   templateId : "1BxiMVs...",   ← ID du template Google Doc
//   formData   : {               ← Données du formulaire
//     clientName: "ACME Corp",
//     amount: "1500",
//     date: "2026-03-27",
//     // ... n'importe quel champ défini dans le template
//   },
//   userId     : 42,             ← ID de l'utilisateur (Personne 1)
//   documentType: "facture",     ← Type de document (pour le titre)
// }
//
// RETOURNE :
// {
//   documentId  : "1BxiMVs...",  ← ID du nouveau Google Doc
//   documentUrl : "https://...", ← Lien partageable
//   title       : "Facture - ACME Corp - 27/03/2026",
// }
// ------------------------------------------------------------

export async function generateDocumentFromTemplate({
  templateId,
  formData,
  userId,
  documentType = "Document",
}) {
  // --- Vérifications de base ---
  if (!templateId) throw new Error("templateId est requis");
  if (!formData)   throw new Error("formData est requis");
  if (!userId)     throw new Error("userId est requis");

  const auth  = getGoogleAuth();
  const drive = google.drive({ version: "v3", auth });
  const docs  = google.docs({ version: "v1", auth });

  // --- Étape 1 : Copier le template ---
  // On ne modifie JAMAIS le template original.
  // On en fait une copie, puis on remplace les variables dedans.
  const title = buildDocumentTitle(documentType, formData);

  const copyResponse = await drive.files.copy({
    fileId: templateId,
    requestBody: { name: title },
  });

  const newDocumentId = copyResponse.data.id;

  // --- Étape 2 : Remplacer les variables dans le doc ---
  // Dans ton template Google Doc, tu écris des placeholders comme :
  //   {{clientName}}, {{amount}}, {{date}}, etc.
  // Cette fonction les remplace par les vraies valeurs.
  await replaceTemplateVariables(docs, newDocumentId, formData);

  // --- Étape 3 : Rendre le document partageable ---
  // On crée un lien "anyone with the link can view"
  await drive.permissions.create({
    fileId: newDocumentId,
    requestBody: {
      role: "reader",
      type: "anyone",
    },
  });

  // Récupérer l'URL publique du document
  const fileData = await drive.files.get({
    fileId: newDocumentId,
    fields: "webViewLink",
  });

  const documentUrl = fileData.data.webViewLink;

  // --- Étape 4 : Enregistrer en base de données ---
  const savedDoc = await saveDocumentToDatabase({
    title,
    documentId: newDocumentId,
    documentUrl,
    documentType,
    userId,
    formData,
  });

  return {
    documentId:  newDocumentId,
    documentUrl,
    title,
    dbRecord:    savedDoc,
  };
}

// ------------------------------------------------------------
// 3. REMPLACEMENT DES VARIABLES DANS LE TEMPLATE
// ------------------------------------------------------------
// Le template Google Doc contient des balises comme {{nom}}.
// Cette fonction les remplace par les vraies valeurs.
//
// Exemple :
//   formData = { clientName: "ACME", amount: "1500€" }
//   → {{clientName}} devient "ACME"
//   → {{amount}} devient "1500€"
// ------------------------------------------------------------

async function replaceTemplateVariables(docs, documentId, formData) {
  // Construire la liste des remplacements pour l'API Google Docs
  const requests = Object.entries(formData).map(([key, value]) => ({
    replaceAllText: {
      containsText: {
        text: `{{${key}}}`,   // Cherche {{nomDuChamp}}
        matchCase: true,
      },
      replaceText: String(value ?? ""),  // Remplace par la valeur
    },
  }));

  // Ajouter quelques variables automatiques utiles
  const autoVars = {
    generatedDate: new Date().toLocaleDateString("fr-FR"),
    generatedAt:   new Date().toLocaleString("fr-FR"),
  };

  Object.entries(autoVars).forEach(([key, value]) => {
    requests.push({
      replaceAllText: {
        containsText: { text: `{{${key}}}`, matchCase: true },
        replaceText: value,
      },
    });
  });

  if (requests.length === 0) return;

  await docs.documents.batchUpdate({
    documentId,
    requestBody: { requests },
  });
}

// ------------------------------------------------------------
// 4. ENREGISTREMENT EN BASE DE DONNÉES
// ------------------------------------------------------------
// Stocke le lien Drive + métadonnées dans PostgreSQL via Prisma.
// Le schéma Prisma correspondant est dans prisma/schema.prisma.
// ------------------------------------------------------------

export async function saveDocumentToDatabase({
  title,
  documentId,
  documentUrl,
  documentType,
  userId,
  formData,
}) {
  const document = await prisma.generatedDocument.create({
    data: {
      title,
      googleDocId:  documentId,
      googleDocUrl: documentUrl,
      documentType,
      formData:     JSON.stringify(formData), // Stocké en JSON string
      userId,       // Clé étrangère vers la table User
      createdAt:    new Date(),
    },
  });

  return document;
}

// ------------------------------------------------------------
// 5. FONCTIONS UTILITAIRES
// ------------------------------------------------------------

// Construire un titre lisible pour le document
function buildDocumentTitle(documentType, formData) {
  const date = new Date().toLocaleDateString("fr-FR");
  const name = formData.clientName || formData.name || formData.titre || "";
  return `${documentType}${name ? ` - ${name}` : ""} - ${date}`;
}

// Récupérer tous les documents d'un utilisateur (pour l'affichage)
export async function getUserDocuments(userId) {
  return await prisma.generatedDocument.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
}

// Récupérer un document spécifique par son ID Drive
export async function getDocumentById(googleDocId) {
  return await prisma.generatedDocument.findUnique({
    where: { googleDocId },
  });
}

// Supprimer un document (Drive + base)
export async function deleteDocument(googleDocId) {
  const auth  = getGoogleAuth();
  const drive = google.drive({ version: "v3", auth });

  // Supprimer de Drive
  await drive.files.delete({ fileId: googleDocId });

  // Supprimer de la base
  await prisma.generatedDocument.delete({
    where: { googleDocId },
  });
}
