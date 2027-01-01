"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { int, pct, usd } from "@/lib/format";
import { kindMeta, protocolMeta } from "@/lib/meta";
import type { Summary, WindowId } from "@/lib/types";
import { Card, Empty, Loading, Segmented } from "./ui";

type Tab = "protocols" | "products";
type Metric = "volume" | "txs";

const TOP_LIMIT = 5;

/** Single compact tabbed breakdown card: Protocols | Products with Volume | Txs toggle. */
export default function Breakdown({ data, win }: { data: Summary | null; win: WindowId }) {
  const [tab, setTab] = useState<Tab>("protocols");
  const [metric, setMetric] = useState<Metric>("volume");
  const [expanded, setExpanded] = useState(false);

  const w = data?.windows?.[win];
  const raw =
    tab === "protocols"
      ? (w?.byProtocol ?? []).map((r) => {
          const m = protocolMeta(r.protocol);
          return { id: r.protocol, label: m.name, sub: m.category, logo: m.logo, color: m.color, v: metric === "volume" ? r.volumeUsd : r.txs };
        })
      : (w?.byKind ?? []).map((r) => {
          const m = kindMeta(r.kind);
          return { id: r.kind, label: m.label, sub: "", logo: null as string | null, color: m.color, v: metric === "volume" ? r.volumeUsd : r.txs };
        });

  const rows = raw.filter((r) => r.v > 0).sort((a, b) => b.v - a.v);
  const total = rows.reduce((s, r) => s + r.v, 0);
  const visible = expanded ? rows : rows.slice(0, TOP_LIMIT);
  const hasMore = rows.length > TOP_LIMIT;

  return (
    <Card sx={{ display: "flex", flexDirection: "column" }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.5rem",
          flexWrap: "wrap",
          mb: "0.5rem",
        }}
      >
        <Segmented<Tab>
          value={tab}
          onChange={(next) => {
            setTab(next);
            setExpanded(false);
          }}
          size="sm"
          options={[
            { id: "protocols", label: "Protocols" },
            { id: "products", label: "Products" },
          ]}
        />
        <Segmented<Metric>
          value={metric}
          onChange={setMetric}
          size="sm"
          options={[
            { id: "volume", label: "Vol" },
            { id: "txs", label: "Txs" },
          ]}
        />
      </Box>

      <Typography sx={{ fontSize: "0.75rem", color: "#8E8E93", mb: "1rem" }}>
        {tab === "protocols" ? "Where Seidar routes activity on Stellar" : "Share across Seidar product categories"}
      </Typography>

      {!data ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", flex: 1 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Loading key={i} h="2.35rem" w="100%" />
          ))}
        </Box>
      ) : !rows.length ? (
        <Empty h="14rem" text="No routed activity in this window yet." />
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", flex: 1 }}>
          {/* Compact stacked distribution bar */}
          <Box
            sx={{
              display: "flex",
              height: "0.375rem",
              borderRadius: "9999px",
              overflow: "hidden",
              mb: "1.125rem",
              backgroundColor: "#171717",
              gap: "2px",
            }}
          >
            {rows.map((r) => (
              <Box
                key={r.id}
                sx={{
                  width: `${(r.v / total) * 100}%`,
                  minWidth: "2px",
                  backgroundColor: r.color,
                  borderRadius: "9999px",
                }}
              />
            ))}
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
            {visible.map((r) => (
              <Box key={r.id}>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", mb: "0.375rem" }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
                    {r.logo ? (
                      <Box
                        component="img"
                        src={r.logo}
                        alt=""
                        sx={{
                          width: "1.375rem",
                          height: "1.375rem",
                          borderRadius: "50%",
                          objectFit: "cover",
                          backgroundColor: "#171717",
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <Box sx={{ width: "0.5625rem", height: "0.5625rem", borderRadius: "3px", backgroundColor: r.color, flexShrink: 0 }} />
                    )}
                    <Typography sx={{ fontSize: "0.84375rem", fontWeight: 500, color: "#F5F5F5" }} noWrap>
                      {r.label}
                    </Typography>
                  </Box>

                  <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: "0.45rem", flexShrink: 0 }}>
                    <Typography className="seidar-display" sx={{ fontSize: "0.84375rem", color: "#FFFFFF" }}>
                      {metric === "volume" ? usd(r.v) : int(r.v)}
                    </Typography>
                    <Typography sx={{ fontSize: "0.75rem", color: "#78787D", fontVariantNumeric: "tabular-nums", minWidth: "2.25rem", textAlign: "right" }}>
                      {pct(r.v, total)}
                    </Typography>
                  </Box>
                </Box>

                <Box sx={{ height: "0.25rem", borderRadius: "9999px", backgroundColor: "#171717", overflow: "hidden" }}>
                  <Box
                    sx={{
                      height: "100%",
                      width: `${Math.max(2, (r.v / rows[0].v) * 100)}%`,
                      borderRadius: "9999px",
                      backgroundColor: r.color,
                    }}
                  />
                </Box>
              </Box>
            ))}
          </Box>

          {hasMore && (
            <Box
              component="button"
              type="button"
              onClick={() => setExpanded((e) => !e)}
              sx={{
                mt: "1rem",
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
              {expanded ? "Show top 5" : `Show all ${rows.length}`}
            </Box>
          )}
        </Box>
      )}
    </Card>
  );
}
