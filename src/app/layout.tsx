import type { Metadata, Viewport } from "next";
import "./globals.css";
import { I18nProvider } from "@/components/I18nProvider";
import { AppHeader } from "@/components/AppHeader";
import { dirFor, getDict } from "@/i18n";
import { getArabicIndic, getLocale } from "@/lib/server/i18n";
import { backend } from "@/lib/server/backend";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return {
    title: { default: t.meta.appName, template: `%s · ${t.meta.appName}` },
    description: t.meta.tagline,
    manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: t.meta.appName },
    icons: { icon: "/icons/icon.svg", apple: "/icons/icon-192.png" },
  };
}

export const viewport: Viewport = {
  themeColor: "#ffeee6",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [locale, arabicIndic, me] = await Promise.all([getLocale(), getArabicIndic(), (await backend()).currentUser()]);
  return (
    <html lang={locale} dir={dirFor(locale)}>
      <body className="flex min-h-dvh flex-col">
        <I18nProvider locale={locale} arabicIndic={arabicIndic}>
          <AppHeader me={me} />
          <main className="mx-auto flex w-full max-w-5xl grow flex-col px-4 pb-10">{children}</main>
        </I18nProvider>
      </body>
    </html>
  );
}
