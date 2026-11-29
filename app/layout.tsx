import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource/staatliches";
import "./globals.css";
import Shell from "@/components/Shell";

export const metadata: Metadata = {
  title: "Olin Terminal",
  description: "Olin Terminal par Olinvest : terminal macro et positionnement : COT, publications économiques, Trump Monitor, heatmap et saisonnalité.",
};

export const viewport: Viewport = { themeColor: "#050810" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
