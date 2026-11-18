"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import ClickAwayListener from "@mui/material/ClickAwayListener";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Popper from "@mui/material/Popper";
import Typography from "@mui/material/Typography";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import CancelRoundedIcon from "@mui/icons-material/CancelRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import { GlassPaper, MODAL } from "@/components/common/GlassDialog";
import TokenLogo from "@/components/common/TokenLogo";
import type { MarketAsset } from "@/components/market/marketData";
import { shortAddress } from "@/lib/format";
import { GROUP_NAME_MAX, tokenWatchId } from "@/lib/tokenWatchlist";

type PickedToken = {
  id: string;
  code: string;
  name: string;
  issuer: string | null;
  contract: string | null;
  icon: string | null;
  verified: boolean;
  volumeScore: number;
};

const toPicked = (a: MarketAsset): PickedToken => ({
  id: tokenWatchId(a),
  code: a.code,
  name: a.name || a.code,
  issuer: a.issuer,
  contract: a.contract,
  icon: a.icon,
  verified: !!a.domain || a.cats.length > 0,
  volumeScore: a.volume7d ?? 0,
});

export default function NewGroupDialog({
  open,
  onClose,
  assets,
  existingNames,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  assets: MarketAsset[];
  existingNames: string[];
  onCreate: (name: string, tokenIds: string[]) => void;
}) {
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<PickedToken[]>([]);
  const [dropOpen, setDropOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setQuery("");
    setSelected([]);
    setDropOpen(false);
  }, [open]);

  const catalog = useMemo(() => {
    const byId = new Map<string, PickedToken>();
    for (const a of assets) {
      const p = toPicked(a);
      if (!byId.has(p.id)) byId.set(p.id, p);
    }
    return [...byId.values()].sort((a, b) => b.volumeScore - a.volumeScore);
  }, [assets]);

  const selectedIds = useMemo(() => new Set(selected.map((t) => t.id)), [selected]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const available = catalog.filter((t) => !selectedIds.has(t.id));
    if (!q) return available.slice(0, 18);
    const out = available.filter(
      (t) =>
        t.code.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        (t.issuer?.toLowerCase().includes(q) ?? false) ||
        (t.contract?.toLowerCase().includes(q) ?? false),
    );
    // If the user pastes CODE:ISSUER that isn't in the top catalog yet, let them add it too.
    const raw = query.trim();
    const m = /^([A-Za-z0-9]{1,12}):(G[A-Z2-7]{55})$/.exec(raw);
    if (m) {
      const customId = `${m[1]}:${m[2]}`;
      if (!selectedIds.has(customId) && !out.some((x) => x.id === customId)) {
        out.unshift({ id: customId, code: m[1], name: "Stellar asset", issuer: m[2], contract: null, icon: null, verified: false, volumeScore: 0 });
      }
    }
    return out.slice(0, 24);
  }, [catalog, query, selectedIds]);

  const trimmed = name.trim();
  const duplicate = trimmed.length > 0 && existingNames.some((n) => n.toLowerCase() === trimmed.toLowerCase());
  const canCreate = trimmed.length > 0 && trimmed.length <= GROUP_NAME_MAX && !duplicate;

  const addToken = (t: PickedToken) => {
    setSelected((prev) => (prev.some((x) => x.id === t.id) ? prev : [...prev, t]));
  };

  const removeToken = (id: string) => {
    setSelected((prev) => prev.filter((x) => x.id !== id));
  };

  const handleCreate = () => {
    if (!canCreate) return;
    onCreate(trimmed, selected.map((t) => t.id));
    onClose();
  };

  return (
    <GlassPaper
      open={open}
      onClose={onClose}
      aria-labelledby="new-list-title"
      slotProps={{
        paper: {
          sx: {
            maxWidth: "27.5rem",
            borderRadius: "1.375rem",
            p: "1.25rem 1.375rem",
            gap: "1rem",
            overflow: "visible",
          },
        },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
        <Typography id="new-list-title" sx={{ fontSize: "1.125rem", fontWeight: 700, color: "common.black" }}>
          New list
        </Typography>
        <IconButton
          aria-label="Close"
          onClick={onClose}
          size="small"
          sx={{ color: MODAL.muted, "&:hover": { color: "common.black", backgroundColor: MODAL.inset } }}
        >
          <CloseRoundedIcon sx={{ fontSize: "1.25rem" }} />
        </IconButton>
      </Box>

      <Box sx={{ display: "grid", gap: "0.45rem" }}>
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: MODAL.muted }}>List name</Typography>
        <Box
          sx={(t) => ({
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            minHeight: "2.875rem",
            px: "0.875rem",
            borderRadius: "0.75rem",
            backgroundColor: MODAL.inset,
            border: `0.0625rem solid ${duplicate ? MODAL.danger : MODAL.border}`,
            "&:focus-within": { borderColor: duplicate ? MODAL.danger : t.palette.primary.main },
          })}
        >
          <InputBase
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && canCreate) handleCreate();
            }}
            placeholder="Name your list"
            inputProps={{ maxLength: GROUP_NAME_MAX, "aria-label": "List name" }}
            sx={{ flex: 1, fontSize: "0.9375rem", color: "common.black" }}
          />
          {name && (
            <IconButton
              aria-label="Clear list name"
              onClick={() => setName("")}
              size="small"
              sx={{ p: "0.125rem", color: MODAL.muted, "&:hover": { color: "common.black" } }}
            >
              <CancelRoundedIcon sx={{ fontSize: "1.125rem" }} />
            </IconButton>
          )}
        </Box>
        {duplicate && (
          <Typography sx={{ fontSize: "0.75rem", color: MODAL.danger }}>
            You already have a list named &ldquo;{trimmed}&rdquo;.
          </Typography>
        )}
      </Box>

      <Box sx={{ display: "grid", gap: "0.5rem" }}>
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: MODAL.muted }}>
          Add tokens ({selected.length})
        </Typography>

        {selected.length > 0 && (
          <Box sx={{ display: "grid", gap: "0.125rem", maxHeight: "12.5rem", overflowY: "auto", pr: "0.125rem" }}>
            {selected.map((t) => (
              <Box
                key={t.id}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.75rem",
                  py: "0.5rem",
                  px: "0.25rem",
                  borderRadius: "0.625rem",
                }}
              >
                <TokenLogo code={t.code} issuer={t.issuer} contract={t.contract} src={t.icon} size="2rem" />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", lineHeight: 1.25 }}>
                    {t.code}
                  </Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: MODAL.muted }} noWrap>
                    {t.name}
                  </Typography>
                </Box>
                <IconButton
                  aria-label={`Remove ${t.code}`}
                  onClick={() => removeToken(t.id)}
                  size="small"
                  sx={{ color: MODAL.muted, "&:hover": { color: "common.black", backgroundColor: MODAL.inset } }}
                >
                  <DeleteOutlineRoundedIcon sx={{ fontSize: "1.125rem" }} />
                </IconButton>
              </Box>
            ))}
          </Box>
        )}

        <ClickAwayListener
          onClickAway={(e) => {
            if (searchBoxRef.current?.contains(e.target as Node)) return;
            setDropOpen(false);
          }}
        >
          <Box>
            <Box
              ref={searchBoxRef}
              onClick={() => setDropOpen(true)}
              sx={(t) => ({
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                minHeight: "2.875rem",
                px: "0.875rem",
                borderRadius: "0.75rem",
                backgroundColor: MODAL.inset,
                border: `0.0625rem solid ${dropOpen ? t.palette.primary.main : MODAL.border}`,
                cursor: "text",
                transition: "border-color 140ms ease",
              })}
            >
              <InputBase
                value={query}
                onFocus={() => setDropOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && dropOpen) {
                    e.stopPropagation();
                    setDropOpen(false);
                  }
                }}
                placeholder="Search token or paste address"
                inputProps={{ "aria-label": "Search token or paste address" }}
                sx={{ flex: 1, fontSize: "0.9375rem", color: "common.black" }}
              />
              <SearchRoundedIcon sx={{ fontSize: "1.1875rem", color: MODAL.muted, flexShrink: 0 }} />
            </Box>

            <Popper
              open={dropOpen}
              anchorEl={searchBoxRef.current}
              placement="top-start"
              modifiers={[
                { name: "offset", options: { offset: [0, 8] } },
                { name: "flip", enabled: true },
                { name: "preventOverflow", options: { padding: 12 } },
              ]}
              sx={{
                zIndex: (t) => t.zIndex.modal + 10,
                width: searchBoxRef.current?.offsetWidth ?? "24.75rem",
              }}
            >
              <Box
                sx={(t) => ({
                  borderRadius: "1rem",
                  backgroundColor: MODAL.bg,
                  border: `0.0625rem solid ${MODAL.border}`,
                  boxShadow: `0 1rem 2.5rem ${t.palette.shadow.heavy}`,
                  overflow: "hidden",
                })}
              >
                <Typography sx={{ px: "1rem", pt: "0.875rem", pb: "0.375rem", fontSize: "0.75rem", fontWeight: 600, color: MODAL.muted }}>
                  {query.trim() ? "Search results" : "Trending"}
                </Typography>
                <Box sx={{ maxHeight: "17rem", overflowY: "auto", pb: "0.5rem" }}>
                  {matches.map((t) => {
                    const addr = t.contract ?? t.issuer;
                    return (
                      <ButtonBase
                        key={t.id}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => addToken(t)}
                        sx={{
                          display: "flex",
                          width: "100%",
                          alignItems: "center",
                          gap: "0.75rem",
                          px: "1rem",
                          py: "0.55rem",
                          textAlign: "left",
                          "&:hover": { backgroundColor: "overlay.white08" },
                        }}
                      >
                        <TokenLogo code={t.code} issuer={t.issuer} contract={t.contract} src={t.icon} size="2.125rem" />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", lineHeight: 1.25 }}>
                            {t.code}
                          </Typography>
                          <Typography sx={{ fontSize: "0.75rem", color: MODAL.muted }} noWrap>
                            {t.name}
                            {addr ? ` · ${shortAddress(addr, 4, 4)}` : ""}
                          </Typography>
                        </Box>
                        <AddRoundedIcon sx={{ fontSize: "1.1875rem", color: "grey.100", flexShrink: 0 }} />
                      </ButtonBase>
                    );
                  })}
                  {!matches.length && (
                    <Typography sx={{ px: "1rem", py: "1rem", fontSize: "0.8125rem", color: MODAL.muted }}>
                      No matching tokens found.
                    </Typography>
                  )}
                </Box>
              </Box>
            </Popper>
          </Box>
        </ClickAwayListener>
      </Box>

      <Box sx={{ display: "flex", gap: "0.75rem", pt: "0.25rem" }}>
        <Button
          variant="outlined"
          color="cancel"
          fullWidth
          onClick={onClose}
          sx={{ height: "2.75rem", borderRadius: "999rem" }}
        >
          Cancel
        </Button>
        <Button
          variant="solid"
          color="primary"
          fullWidth
          disabled={!canCreate}
          onClick={handleCreate}
          sx={{ height: "2.75rem", borderRadius: "999rem" }}
        >
          Create list
        </Button>
      </Box>
    </GlassPaper>
  );
}
