import type { Metadata } from "next";
import { JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Footer, Header } from "@/components/Header";
import { Providers } from "./providers";
import "./globals.css";

const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-jetbrains", display: "swap" });

const TITLE = "TwinSeal · spending limits an AI agent can't talk its way out of";
const DESCRIPTION =
  "Lock an AI agent's spending in an on-chain vault on QDay Aevum: it pays only inside the limits the owner sealed with a wallet and a post-quantum key, and when one owner flags a scam, every owner's agent is protected.";
// Where the site is served, for absolute links in previews: set NEXT_PUBLIC_SITE_URL, or on Vercel it is the production domain.
const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

// The preview image is src/app/opengraph-image.png (and twitter-image.png); Next adds its tags.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: TITLE, template: "%s · TwinSeal" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "TwinSeal", title: TITLE, description: DESCRIPTION, url: "/" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={jetbrains.variable}>
      <head>
        {/* Satoshi, by Indian Type Foundry, served free by Fontshare */}
        <link rel="preconnect" href="https://api.fontshare.com" crossOrigin="" />
        <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700,900&display=swap" />
      </head>
      <body>
        <Providers>
          <Header />
          {children}
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
