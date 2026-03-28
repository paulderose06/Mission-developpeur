// ============================================================
// lib/prisma.js
// Client Prisma partagé dans tout le projet
// ============================================================
// On crée UNE SEULE instance de Prisma pour éviter les
// problèmes de connexions multiples en développement.
// ============================================================

import { PrismaClient } from "@prisma/client";

// En développement, Next.js recharge les modules souvent.
// On stocke l'instance dans globalThis pour la réutiliser.
const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ["query"], // Affiche les requêtes SQL dans le terminal (utile pour déboguer)
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
