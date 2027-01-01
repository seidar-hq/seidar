import type { Metadata, Viewport } from "next";
import "./globals.css";
import ThemeRegistry from "@/theme/ThemeRegistry";
import { AdminProvider } from "@/admin/AdminContext";

export const metadata: Metadata = {
  metadataBase: new URL("https://analytics.seidar.xyz"),
  title: "Seidar Analytics",
  description: "Live, on-chain-verifiable usage of Seidar, the non-custodial DeFi workspace for Stellar.",
  icons: { icon: "/assets/favicon.png" },
  openGraph: {
    type: "website",
    siteName: "Seidar Analytics",
    url: "https://analytics.seidar.xyz",
    title: "Seidar Analytics",
    description: "Live, on-chain-verifiable usage of Seidar on Stellar mainnet.",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Seidar Analytics — Live On-Chain Protocol Metrics" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Seidar Analytics",
    description: "Live, on-chain-verifiable usage of Seidar on Stellar mainnet.",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = { themeColor: "#0A0A0A", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark">
      <body>
        <ThemeRegistry>
          <AdminProvider>{children}</AdminProvider>
        </ThemeRegistry>
      </body>
    </html>
  );
}
