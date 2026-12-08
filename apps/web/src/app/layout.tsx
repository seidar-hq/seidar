import type { Metadata } from "next";
import { Suspense } from "react";
import "slick-carousel/slick/slick.css";
import "slick-carousel/slick/slick-theme.css";
import "./globals.css";
import ThemeRegistry from "@/theme/ThemeRegistry";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export const metadata: Metadata = {
  metadataBase: new URL("https://seidar.xyz"),
  title: "Seidar | Stellar DeFi, all in one place",
  description:
    "Discover protocols, manage portfolios, and turn portfolio data into intelligence. Power agentic workflows across Stellar DeFi.",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    type: "website",
    siteName: "Seidar",
    url: "https://seidar.xyz",
    title: "Seidar | Stellar DeFi, all in one place",
    description:
      "Discover protocols, manage portfolios, and turn portfolio data into intelligence. Power agentic workflows across Stellar DeFi.",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Seidar — Stellar DeFi, all in one place" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Seidar | Stellar DeFi, all in one place",
    description:
      "Discover protocols, manage portfolios, and turn portfolio data into intelligence. Power agentic workflows across Stellar DeFi.",
    images: ["/og-image.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <ThemeRegistry>
          <Suspense fallback={null}>
            <Navbar />
          </Suspense>
          {children}
          <Footer />
        </ThemeRegistry>
      </body>
    </html>
  );
}
