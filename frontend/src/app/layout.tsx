import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import { connection } from "next/server";
import { Toaster } from "@/components/ui/sonner";
import { NavBar } from "@/components/NavBar";
import { dict, dirOf, type Lang } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import "./globals.css";

const plexArabic = IBM_Plex_Sans_Arabic({
  variable: "--font-plex-arabic",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Masroof — مصروف",
  description: "مصروف: سجّل مصاريفك بصوتك واعرف تقدر تصرف كام النهارده.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f6b5c",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Language comes from the profile in the database, so nothing here is prerendered.
  await connection();
  const profile = await loadProfile();
  const lang: Lang = profile?.language ?? "ar";
  const t = dict(lang);
  const dir = dirOf(lang);
  return (
    <html lang={lang} dir={dir} className={`${plexArabic.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring"
        >
          {t.skipToContent}
        </a>
        <NavBar t={t} hasProfile={profile !== null} />
        <main id="main" className="mx-auto w-full max-w-2xl flex-1 px-4 pt-6 pb-28 sm:px-6 sm:pb-16">
          {children}
        </main>
        <Toaster dir={dir} position="bottom-center" mobileOffset={{ bottom: 84 }} />
      </body>
    </html>
  );
}
