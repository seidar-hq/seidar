"use client";

// A token's name that opens its token page: a faint underline on hover, click to go there
// (Ctrl / ⌘-click or middle-click opens a new tab; Enter works from the keyboard).
//
// It navigates itself rather than being an <a>, so it can sit inside rows that are links already
// (a feed row links to its transaction) without nesting links. When only a symbol is known
// ("SHX"), the issuer comes from the market list; a symbol it can't place stays plain text.

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import { alpha, type SxProps, type Theme } from "@mui/material/styles";
import { assetHref, useMarketAssets } from "@/components/market/marketData";

type Props = {
  code: string;
  issuer?: string | null;
  contract?: string | null;
  children?: React.ReactNode;
  sx?: SxProps<Theme>;
};

export default function TokenName({ code, issuer = null, contract = null, children, sx }: Props) {
  const router = useRouter();
  const { assets } = useMarketAssets();
  const href = useMemo(() => {
    if (issuer || contract || code.toUpperCase() === "XLM") return assetHref({ code, issuer, contract });
    const matches = assets.filter((a) => a.code.toUpperCase() === code.toUpperCase());
    // Only when the symbol is unambiguous (a fake "USDC" must never send someone to the wrong page).
    const m = matches.length === 1 ? matches[0] : matches.find((a) => a.marketCap != null && matches.every((b) => b === a || (b.marketCap ?? 0) * 100 < (a.marketCap ?? 0)));
    return m ? assetHref(m) : null;
  }, [code, issuer, contract, assets]);

  const label = children ?? code;
  if (!href) return <>{label}</>;
  const go = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if ("metaKey" in e && (e.metaKey || e.ctrlKey || ("button" in e && e.button === 1))) window.open(href, "_blank", "noopener");
    else router.push(href);
  };
  return (
    <Box
      component="span"
      role="link"
      tabIndex={0}
      onClick={go}
      onAuxClick={(e) => e.button === 1 && go(e)}
      onKeyDown={(e) => e.key === "Enter" && go(e)}
      title={`Open ${code}`}
      sx={[
        {
          cursor: "pointer",
          textDecorationLine: "underline",
          textDecorationStyle: "solid",
          textDecorationThickness: "0.0625rem",
          textUnderlineOffset: "0.2em",
          // Invisible until hover, then faint: a hint, not a highlight.
          textDecorationColor: "transparent",
          transition: "text-decoration-color 160ms ease",
          "&:hover, &:focus-visible": { textDecorationColor: (t: Theme) => alpha(t.palette.common.black, 0.35) },
          "&:focus-visible": { outline: "none" },
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {label}
    </Box>
  );
}
