import "./globals.css";
import type { Metadata, Viewport } from "next";
import { I18nProvider } from "@/i18n";
import { ThemeProvider, BackgroundOrbs } from "@/components/theme-provider";
import { SyncProvider } from "@/components/sync-provider";
import { ToastProvider } from "@/components/toast-provider";
import { ConfirmProvider } from "@/components/confirm-provider";
import { PrivacyLockOverlay } from "@/components/privacy-lock";
import { AppShell } from "@/components/layout/app-shell";
import { PwaManager } from "@/components/pwa/pwa-manager";

export const metadata: Metadata = {
  title: "我们的小屋 · Our Little Home",
  description: "一个属于我们两个人的秘密花园 · A secret garden just for two",
  manifest: "/manifest.json",
  icons: {
    icon: "/icon-192.png",
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "我们的小屋",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffd6e8" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1528" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("ld_theme");if(!t)t="auto";var d="light";if(t==="dark")d="dark";else if(t==="auto"&&window.matchMedia("(prefers-color-scheme: dark)").matches)d="dark";document.documentElement.dataset.theme=d;var p=localStorage.getItem("ld_palette");if(p==="sakura"||p==="mint"||p==="lavender"||p==="caramel")document.documentElement.dataset.palette=p}catch(e){}})()`,
          }}
        />
      </head>
      <body>
        <ThemeProvider>
          <I18nProvider>
            <ToastProvider>
              <ConfirmProvider>
                <BackgroundOrbs />
                <SyncProvider>
                  <AppShell>{children}</AppShell>
                  <PwaManager />
                  <PrivacyLockOverlay />
                </SyncProvider>
              </ConfirmProvider>
            </ToastProvider>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
