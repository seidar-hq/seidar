import type { Metadata, Viewport } from "next";
import "./globals.css";
import ThemeRegistry from "@/theme/ThemeRegistry";
import AppShell from "@/components/layout/AppShell";
import { WalletProvider } from "@/wallet/WalletContext";
import { AgentProvider } from "@/components/agent/AgentContext";

export const metadata: Metadata = {
  metadataBase: new URL("https://app.seidar.xyz"),
  title: "Seidar | Stellar DeFi Portfolio and Execution Platform",
  description:
    "Connect your Stellar wallets, analyse positions and exposure, and trade, earn and bridge across Stellar DeFi without giving up custody.",
  icons: { icon: "/assets/favicon.png", apple: "/assets/favicon.png" },
  openGraph: {
    type: "website",
    siteName: "Seidar",
    url: "https://app.seidar.xyz",
    title: "Seidar | Stellar DeFi Portfolio and Execution Platform",
    description:
      "Connect your Stellar wallets, analyse positions and exposure, and trade, earn and bridge across Stellar DeFi without giving up custody.",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Seidar App — Trade, Earn & Manage Stellar DeFi" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Seidar | Stellar DeFi Portfolio and Execution Platform",
    description:
      "Connect your Stellar wallets, analyse positions and exposure, and trade, earn and bridge across Stellar DeFi without giving up custody.",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = { themeColor: "#0A0A0A", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // The wallet kit writes its CSS variables onto <html> before React hydrates.
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        <ThemeRegistry>
          <WalletProvider>
            <AgentProvider>
              <AppShell>{children}</AppShell>
            </AgentProvider>
          </WalletProvider>
        </ThemeRegistry>
      </body>
    </html>
  );
}
