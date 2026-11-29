import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import Shell from "@/components/Shell";

export const metadata: Metadata = {
  title: "TradeEra Terminal",
  description: "Terminal macro et positionnement : COT, publications économiques, Trump Monitor, heatmap et saisonnalité.",
};

export const viewport: Viewport = { themeColor: "#05070b" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
