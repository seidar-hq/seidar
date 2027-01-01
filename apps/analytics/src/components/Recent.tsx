"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import { explorerTx } from "@/lib/api";
import { ago, shortHash, usd } from "@/lib/format";
import { kindMeta, protocolMeta } from "@/lib/meta";
import type { Summary } from "@/lib/types";
import { Card, CardTitle, Empty, Loading, MetaPill } from "./ui";

const INITIAL_ROWS = 10;

export default function Recent({ data }: { data: Summary | null }) {
  const [expanded, setExpanded] = useState(false);
  const allRows = data?.recent ?? [];
  const rows = expanded ? allRows : allRows.slice(0, INITIAL_ROWS);
  const hasMore = allRows.length > INITIAL_ROWS;

  const cell = {
    py: "0.75rem",
    px: "0.5rem",
    borderBottom: "1px solid rgba(255, 255, 255, 0.055)",
    whiteSpace: "nowrap" as const,
  };

  return (
    <Card>
      <CardTitle
        title="Latest transactions"
        sub="Confirmed Stellar mainnet transactions submitted through Seidar. Click any hash to verify on Stellar Expert."
        right={allRows.length > 0 ? <MetaPill text={`${rows.length} of ${allRows.length}`} /> : null}
      />

      {!data ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Loading key={i} h="2.25rem" w="100%" />
          ))}
        </Box>
      ) : !rows.length ? (
        <Empty h="10rem" text="No confirmed transactions recorded yet." />
      ) : (
        <>
          {/* Desktop table */}
          <Box sx={{ display: { xs: "none", sm: "block" }, overflowX: "auto" }}>
            <Box component="table" sx={{ width: "100%", borderCollapse: "collapse" }}>
              <Box component="thead">
                <Box component="tr">
                  {["When", "Action", "Protocol", "Value", "Transaction"].map((h, i) => (
                    <Box
                      component="th"
                      key={h}
                      sx={{
                        ...cell,
                        pt: 0,
                        pl: i === 0 ? 0 : "0.5rem",
                        pr: i === 4 ? 0 : "0.5rem",
                        textAlign: i >= 3 ? "right" : "left",
                        fontSize: "0.71875rem",
                        fontWeight: 500,
                        color: "#78787D",
                        letterSpacing: "0.02em",
                      }}
                    >
                      {h}
                    </Box>
                  ))}
                </Box>
              </Box>
              <Box component="tbody">
                {rows.map((r, idx) => {
                  const p = protocolMeta(r.protocol);
                  const k = kindMeta(r.kind);
                  const last = idx === rows.length - 1;
                  const rowCell = last ? { ...cell, borderBottom: 0 } : cell;
                  return (
                    <Box
                      component="tr"
                      key={r.hash}
                      sx={{
                        transition: "background-color 120ms ease",
                        "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.02)" },
                      }}
                    >
                      <Box component="td" sx={{ ...rowCell, pl: 0, fontSize: "0.8125rem", color: "#8E8E93" }}>
                        {ago(r.at)}
                      </Box>
                      <Box component="td" sx={rowCell}>
                        <Box
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.4rem",
                            px: "0.55rem",
                            height: "1.5rem",
                            borderRadius: "9999px",
                            backgroundColor: "#141414",
                            border: "1px solid rgba(255, 255, 255, 0.07)",
                          }}
                        >
                          <Box sx={{ width: "0.4375rem", height: "0.4375rem", borderRadius: "50%", backgroundColor: k.color }} />
                          <Typography sx={{ fontSize: "0.78125rem", fontWeight: 500, color: "#E5E5EA" }}>{k.label}</Typography>
                        </Box>
                      </Box>
                      <Box component="td" sx={rowCell}>
                        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                          <Box
                            component="img"
                            src={p.logo}
                            alt=""
                            sx={{ width: "1.25rem", height: "1.25rem", borderRadius: "50%", objectFit: "cover", backgroundColor: "#171717" }}
                          />
                          <Typography sx={{ fontSize: "0.84375rem", fontWeight: 500, color: "#F5F5F5" }}>{p.name}</Typography>
                        </Box>
                      </Box>
                      <Box component="td" className="seidar-display" sx={{ ...rowCell, textAlign: "right", fontSize: "0.875rem", color: r.volumeUsd > 0 ? "#FFFFFF" : "#636366" }}>
                        {r.volumeUsd > 0 ? usd(r.volumeUsd, false) : "—"}
                      </Box>
                      <Box component="td" sx={{ ...rowCell, pr: 0, textAlign: "right" }}>
                        <Box
                          component="a"
                          href={explorerTx(r.hash)}
                          target="_blank"
                          rel="noopener"
                          className="seidar-mono"
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.25rem",
                            fontSize: "0.78125rem",
                            color: "#AEBFFF",
                            "&:hover": { color: "#FFFFFF", textDecoration: "underline" },
                          }}
                        >
                          {shortHash(r.hash)}
                          <OpenInNewRoundedIcon sx={{ fontSize: "0.8125rem" }} />
                        </Box>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            </Box>
          </Box>

          {/* Mobile stacked cards (zero horizontal scroll, matching apps/app) */}
          <Box sx={{ display: { xs: "flex", sm: "none" }, flexDirection: "column", gap: "0.625rem" }}>
            {rows.map((r) => {
              const p = protocolMeta(r.protocol);
              const k = kindMeta(r.kind);
              return (
                <Box
                  key={r.hash}
                  sx={{
                    p: "0.875rem",
                    borderRadius: "0.875rem",
                    backgroundColor: "#111111",
                    border: "1px solid rgba(255, 255, 255, 0.06)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.625rem",
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
                      <Box
                        component="img"
                        src={p.logo}
                        alt=""
                        sx={{ width: "1.375rem", height: "1.375rem", borderRadius: "50%", objectFit: "cover", backgroundColor: "#171717", flexShrink: 0 }}
                      />
                      <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "#FFFFFF" }} noWrap>
                        {p.name}
                      </Typography>
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.3rem",
                          px: "0.45rem",
                          height: "1.3rem",
                          borderRadius: "9999px",
                          backgroundColor: "#171717",
                          border: "1px solid rgba(255, 255, 255, 0.07)",
                          flexShrink: 0,
                        }}
                      >
                        <Box sx={{ width: "0.375rem", height: "0.375rem", borderRadius: "50%", backgroundColor: k.color }} />
                        <Typography sx={{ fontSize: "0.6875rem", color: "#C7C7CC" }}>{k.label}</Typography>
                      </Box>
                    </Box>
                    <Typography className="seidar-display" sx={{ fontSize: "0.9375rem", color: r.volumeUsd > 0 ? "#FFFFFF" : "#636366", flexShrink: 0 }}>
                      {r.volumeUsd > 0 ? usd(r.volumeUsd, false) : "—"}
                    </Typography>
                  </Box>

                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                    <Typography sx={{ fontSize: "0.75rem", color: "#78787D" }}>{ago(r.at)}</Typography>
                    <Box
                      component="a"
                      href={explorerTx(r.hash)}
                      target="_blank"
                      rel="noopener"
                      className="seidar-mono"
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.25rem",
                        fontSize: "0.75rem",
                        color: "#AEBFFF",
                      }}
                    >
                      {shortHash(r.hash)}
                      <OpenInNewRoundedIcon sx={{ fontSize: "0.75rem" }} />
                    </Box>
                  </Box>
                </Box>
              );
            })}
          </Box>

          {hasMore && (
            <Box
              component="button"
              type="button"
              onClick={() => setExpanded((e) => !e)}
              sx={{
                mt: "0.875rem",
                pt: "0.75rem",
                border: 0,
                borderTop: "1px solid rgba(255, 255, 255, 0.06)",
                background: "transparent",
                color: "#8E8E93",
                fontSize: "0.78125rem",
                fontWeight: 500,
                cursor: "pointer",
                textAlign: "center",
                width: "100%",
                fontFamily: "inherit",
                "&:hover": { color: "#FFFFFF" },
              }}
            >
              {expanded ? "Show fewer transactions" : `Show all ${allRows.length} recent transactions`}
            </Box>
          )}
        </>
      )}
    </Card>
  );
}
