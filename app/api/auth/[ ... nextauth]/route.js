// ============================================================
// app/api/auth/[...nextauth]/route.js
// Configuration Google Auth + création automatique des users en DB
// ============================================================

import NextAuth from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { prisma } from "@/lib/prisma";

export const authOptions = {
  providers: [
    GoogleProvider({
      clientId:     process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
  ],

  callbacks: {
    // Appelé à chaque connexion Google réussie
    async signIn({ user }) {
      // Créer l'utilisateur en DB s'il n'existe pas encore
      // "upsert" = insert ou update si déjà présent
      await prisma.user.upsert({
        where: { email: user.email },
        update: { name: user.name, image: user.image },
        create: {
          email: user.email,
          name:  user.name,
          image: user.image,
          role:  "member", // Par défaut, tout le monde est "member"
        },
      });
      return true; // true = connexion autorisée
    },

    // Enrichit la session avec les infos de la DB
    async session({ session }) {
      const dbUser = await prisma.user.findUnique({
        where: { email: session.user.email },
      });

      if (dbUser) {
        session.user.id   = dbUser.id;
        session.user.role = dbUser.role;
      }

      return session;
    },
  },

  pages: {
    signIn: "/", // Page de connexion personnalisée
  },
};

const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };
