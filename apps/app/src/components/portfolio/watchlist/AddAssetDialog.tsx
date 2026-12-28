"use client";

// "Add asset" for a watchlist list: search Seidar's market list by code, name, issuer or contract;
// a click adds the token to the list (or takes it out again). Stays open so several can be added.

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import AddCircleOutlineRoundedIcon from "@mui/icons-material/AddCircleOutlineRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import { DialogCloseButton, GlassPaper, MODAL } from "@/components/common/GlassDialog";
import TokenLogo from "@/components/common/TokenLogo";
import { compactUsd, priceText, useMarketAssets } from "@/components/market/marketData";
import { shortAddress } from "@/lib/format";
import { tokenWatchId } from "@/lib/tokenWatchlist";

export default function AddAssetDialog({
  open,
  onClose,
  listName,
  inList,
  onToggle,
}: {
  open: boolean;
  onClose: () => void;
  listName: string;
  inList: (id: string) => boolean;
  onToggle: (id: string) => void;
}) {
  const { assets, loading } = useMarketAssets();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = assets.filter((a) => a.price != null);
    const hit = s
      ? all.filter((a) => a.code.toLowerCase().includes(s) || a.name.toLowerCase().includes(s) || (a.issuer ?? "").toLowerCase() === s || (a.contract ?? "").toLowerCase() === s || (a.domain ?? "").toLowerCase().includes(s))
      : all;
    // Exact code first, then by market cap.
    return hit.sort((a, b) => Number(b.code.toLowerCase() === s) - Number(a.code.toLowerCase() === s) || (b.marketCap ?? 0) - (a.marketCap ?? 0)).slice(0, 60);
  }, [assets, q]);

  return (
    <GlassPaper open={open} onClose={onClose} sx={{ "& .MuiDialog-paper": { gap: "1rem", height: "min(40rem, 90vh)" } }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <Typography sx={{ flex: 1, fontSize: "1.25rem", fontWeight: 700 }} noWrap>
          Add to {listName}
        </Typography>
        <DialogCloseButton onClick={onClose} aria-label="Close">
          <CloseRoundedIcon />
        </DialogCloseButton>
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", px: "0.875rem", height: "3rem", borderRadius: "1rem", backgroundColor: MODAL.inset }}>
        <SearchRoundedIcon sx={{ color: MODAL.muted, fontSize: "1.25rem" }} />
        <InputBase autoFocus fullWidth placeholder="Search by name, code, issuer or contract" value={q} onChange={(e) => setQ(e.target.value)} sx={{ fontSize: "0.9375rem" }} />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", mx: "-0.5rem", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
        {loading && !shown.length ? (
          <Typography sx={{ p: "1.5rem", textAlign: "center", color: MODAL.muted, fontSize: "0.875rem" }}>Loading tokens…</Typography>
        ) : !shown.length ? (
          <Typography sx={{ p: "1.5rem", textAlign: "center", color: MODAL.muted, fontSize: "0.875rem" }}>No token matches “{q.trim()}”</Typography>
        ) : (
          shown.map((a) => {
            const id = tokenWatchId(a);
            const on = inList(id);
            return (
              <ButtonBase
                key={a.id}
                onClick={() => onToggle(id)}
                aria-pressed={on}
                sx={{ display: "flex", width: "100%", gap: "0.75rem", px: "0.5rem", py: "0.625rem", borderRadius: "0.875rem", textAlign: "left", "&:hover": { backgroundColor: MODAL.inset } }}
              >
                <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} src={a.icon} size="2.25rem" />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600 }} noWrap>
                    {a.code}
                  </Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: MODAL.muted }} noWrap>
                    {a.name && a.name !== a.code
                      ? a.name
                      : a.code.toUpperCase() === "XLM" && !a.issuer
                        ? "Stellar Lumens"
                        : a.issuer
                          ? shortAddress(a.issuer)
                          : a.contract
                            ? shortAddress(a.contract)
                            : a.code}
                  </Typography>
                </Box>
                <Box sx={{ textAlign: "right", mr: "0.25rem" }}>
                  <Typography sx={{ fontSize: "0.875rem", fontWeight: 500 }}>{priceText(a.price)}</Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: MODAL.muted }}>{a.marketCap != null ? `${compactUsd(a.marketCap)} MC` : ""}</Typography>
                </Box>
                {on ? <CheckCircleRoundedIcon sx={{ color: "primary.main", fontSize: "1.375rem" }} /> : <AddCircleOutlineRoundedIcon sx={{ color: MODAL.muted, fontSize: "1.375rem" }} />}
              </ButtonBase>
            );
          })
        )}
      </Box>
    </GlassPaper>
  );
}
