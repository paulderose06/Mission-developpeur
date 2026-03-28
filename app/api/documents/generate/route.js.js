// ============================================================
// app/api/documents/generate/route.js
// Route API appelée quand on clique sur "Générer"
// ============================================================
// MÉTHODE : POST
// URL     : /api/documents/generate
//
// Body attendu (JSON) :
// {
//   "templateId"   : "1BxiMVs0...",   ← ID du Google Doc template
//   "documentType" : "facture",        ← Type de document
//   "formData"     : {                 ← Données du formulaire
//     "clientName" : "ACME Corp",
//     "amount"     : "1500€",
//     "date"       : "2026-03-27"
//   }
// }
//
// Réponse (JSON) :
// {
//   "success"     : true,
//   "documentUrl" : "https://docs.google.com/...",
//   "title"       : "Facture - ACME Corp - 27/03/2026",
//   "documentId"  : "1BxiMVs0..."
// }
// ============================================================

import { getServerSession } from "next-auth";
import { authOptions } from "../../auth/[...nextauth]/route";
import { generateDocumentFromTemplate } from "@/lib/googleDocs";
import { prisma } from "@/lib/prisma";

export async function POST(request) {
  try {
    // --- Vérifier que l'utilisateur est connecté ---
    // getServerSession() lit le cookie de session NextAuth
    const session = await getServerSession(authOptions);

    if (!session || !session.user) {
      return Response.json(
        { success: false, error: "Non autorisé. Vous devez être connecté." },
        { status: 401 }
      );
    }

    // --- Récupérer l'ID de l'utilisateur depuis la DB ---
    // session.user.email vient de Google
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return Response.json(
        { success: false, error: "Utilisateur introuvable en base." },
        { status: 404 }
      );
    }

    // --- Lire le body de la requête ---
    const body = await request.json();
    const { templateId, documentType, formData } = body;

    // --- Validation basique ---
    if (!templateId) {
      return Response.json(
        { success: false, error: "templateId manquant." },
        { status: 400 }
      );
    }

    if (!formData || typeof formData !== "object") {
      return Response.json(
        { success: false, error: "formData manquant ou invalide." },
        { status: 400 }
      );
    }

    // --- Générer le document ---
    // C'est ici qu'on appelle lib/googleDocs.js
    const result = await generateDocumentFromTemplate({
      templateId,
      formData,
      userId: user.id,
      documentType: documentType || "Document",
    });

    // --- Répondre avec succès ---
    return Response.json({
      success:     true,
      documentUrl: result.documentUrl,
      documentId:  result.documentId,
      title:       result.title,
    });

  } catch (error) {
    // --- Gestion des erreurs ---
    console.error("Erreur génération document:", error);

    return Response.json(
      {
        success: false,
        error: "Erreur lors de la génération du document.",
        details: process.env.NODE_ENV === "development" ? error.message : undefined,
      },
      { status: 500 }
    );
  }
}

// --- Route GET : liste les documents de l'utilisateur connecté ---
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return Response.json({ error: "Non autorisé" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: {
        documents: {
          orderBy: { createdAt: "desc" },
        },
      },
    });

    return Response.json({ documents: user?.documents ?? [] });

  } catch (error) {
    console.error("Erreur récupération documents:", error);
    return Response.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
