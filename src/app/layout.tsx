import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist } from "next/font/google";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { Header } from "@/components/Header";
import { MeProvider } from "@/components/MeProvider";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Strava Map",
  description: "Heatmap de tes activités Strava et complétion des rues par zone",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${geistSans.variable} h-full antialiased`}>
      <body className="flex h-full flex-col bg-neutral-950 text-white">
        <MeProvider>
          <Suspense fallback={<div className="h-14 shrink-0 border-b border-white/10 bg-neutral-950" />}>
            <Header />
          </Suspense>
          {children}
        </MeProvider>
      </body>
    </html>
  );
}
