"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import SaveAltIcon from "@mui/icons-material/SaveAlt";
import PillSwitch from "@/components/common/PillSwitch";
import { PortfolioPageSkeleton } from "@/components/layout/PageSkeletons";
import { SpotLocked } from "@/components/trade/TradeLocked";
import { StickyCardCap } from "@/components/common/SectionCard";
import { useWallet } from "@/wallet/WalletContext";
import ActivityTable from "./ActivityTable";
import TransactionFilter from "./TransactionFilter";
import { category, isDust, useActivity, type ActivityItem } from "./useActivity";

const TRANSACTIONS_TEXT = "Connect a wallet to view your swaps, transfers and on-chain activity.";
const ILLUSTRATION = "/assets/allTransactionsLocked.svg";

function toCsv(items: ActivityItem[]) {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const head = ["date", "type", "status", "assets", "protocol", "counterparty", "wallet", "fee_xlm", "tx_hash"];
  const rows = items.map((i) =>
    [
      i.at,
      i.action,
      i.ok ? "success" : "failed",
      i.legs.map((l) => `${l.dir === "in" ? "+" : "-"}${l.amount} ${l.code}${l.issuer ? `:${l.issuer}` : ""}`).join(" "),
      i.protocol ?? "",
      i.counterparty ?? "",
      i.wallet,
      i.feeXlm != null ? String(i.feeXlm) : "",
      i.hash,
    ]
      .map((v) => esc(String(v)))
      .join(","),
  );
  return [head.join(","), ...rows].join("\n");
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function ConnectedHistory({ filter, showDust, fill, addresses }: { filter: string; showDust: boolean; fill: boolean; addresses?: string[] }) {
  const { portfolioAddresses } = useWallet();
  const list = addresses ?? portfolioAddresses;
  const act = useActivity(list, "all");
  const rows = useMemo(
    () =>
      act.items.filter((i) => (showDust || !isDust(i)) && (filter === "all" || category(i) === filter)),
    [act.items, filter, showDust],
  );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", ...(fill ? { height: "100%", minHeight: 0 } : {}) }}>
      <ActivityTable items={rows} loading={act.loading} multi={list.length > 1} fill={fill} />
      {act.error && (
        <Typography variant="subtitle3" color="error.main" sx={{ textAlign: "center" }}>
          {act.error}
        </Typography>
      )}
      <Box sx={{ display: "flex", justifyContent: "center", gap: "0.75rem", flexShrink: 0 }}>
        {act.hasMore && (
          <Button variant="outlined" color="cancel" size="small" disabled={act.loading} onClick={() => void act.loadMore()} sx={{ height: "2.5rem", textTransform: "none" }}>
            {act.loading ? "Loading…" : "Load older activity"}
          </Button>
        )}
        <Button
          variant="solid"
          size="small"
          endIcon={<SaveAltIcon />}
          disabled={!rows.length}
          onClick={() => download(`seidar-activity-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows))}
          sx={{ height: "2.5rem", textTransform: "none" }}
        >
          Download CSV
        </Button>
      </Box>
    </Box>
  );
}

/**
 * The history card: dust and type filters, the activity table (swaps, transfers, protocol actions), older
 * pages and CSV export. Lives in the Portfolio's Activity section; with `height` it keeps that
 * height and the table scrolls inside it.
 */
export function HistoryCard({ height, addresses }: { height?: string; /** Wallets to read instead of the connected portfolio (public profiles). */ addresses?: string[] }) {
  const theme = useTheme();
  const [filter, setFilter] = useState("all");
  const [showDust, setShowDust] = useState(false);
  const { isConnected } = useWallet();
  const fill = !!height;
  const viewable = isConnected || !!addresses?.length;

  return (
    <Box
      className="seidar-card"
      sx={{
        backgroundColor: theme.palette.surfaceBg.section,
        border: (t) => `1px solid ${t.palette.border.main1000}`,
        borderRadius: "24px",
        ...(fill ? { height, display: "flex", flexDirection: "column" } : {}),
        [theme.breakpoints.down("sm")]: {
          "& th": { fontSize: "13px !important", lineHeight: "18px !important" },
          "& td .MuiTypography-body1, & td .MuiTypography-body3": { fontSize: "14px !important", lineHeight: "19px !important" },
          "& td .MuiTypography-caption, & td .MuiTypography-subtitle3": { fontSize: "12.5px !important", lineHeight: "17px !important" },
        },
      }}
      padding="1rem"
      width="100%"
      mt="1rem"
    >
      <StickyCardCap />
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem", mb: "1rem", flexShrink: 0 }}>
        <Typography sx={{ fontSize: { xs: "17px", sm: "1.125rem" }, fontWeight: 600, color: "common.black" }}>Transactions</Typography>
        {viewable && (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
              <PillSwitch
                id="transactions-show-dust"
                checked={showDust}
                onChange={setShowDust}
                ariaLabel="Show dust"
              />
              <Typography
                component="label"
                htmlFor="transactions-show-dust"
                variant="subtitle3"
                color="grey.200"
                sx={{ cursor: "pointer", userSelect: "none" }}
              >
                Show dust
              </Typography>
            </Box>
            <TransactionFilter value={filter} onChange={setFilter} />
          </Box>
        )}
      </Box>
      <Box sx={{ width: "100%", ...(fill ? { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" } : { minHeight: "630px" }) }}>
        {viewable ? (
          <ConnectedHistory filter={filter} showDust={showDust} fill={fill} addresses={addresses} />
        ) : (
          <SpotLocked text={TRANSACTIONS_TEXT} illustration={ILLUSTRATION} bare />
        )}
      </Box>
    </Box>
  );
}

/** The old History page: it moved into the Portfolio's Activity section, so the URL goes there. */
function ToActivity() {
  useEffect(() => {
    window.location.replace("/portfolio?tab=activity");
  }, []);
  return null;
}

export default function Transactions() {
  return (
    <Suspense fallback={<PortfolioPageSkeleton />}>
      <ToActivity />
    </Suspense>
  );
}
