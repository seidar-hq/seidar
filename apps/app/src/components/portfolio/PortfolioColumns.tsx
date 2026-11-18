"use client";

// The Portfolio page shell: the profile and its sections in the main column, the action card
// (swap, send, receive, assets) and news in the pinned right column. Public profiles use the same
// shell, so the right column is always there whichever wallet is open.

import Box from "@mui/material/Box";
import SwapWidget from "@/components/swap/SwapWidget";
import SwapLockedWidget from "@/components/swap/SwapLockedWidget";
import { useAgent } from "@/components/agent/AgentContext";
import { pinnedColumnAt, usePinnedColumn } from "@/components/earn/EarnUI";
import { useWallet } from "@/wallet/WalletContext";
import News from "./News";
import TokensList from "./TokensList";

const NARROW = "@media (max-width: 54.25rem)";

// Laid out like the vault and lending pages: the page scrolls the main column (and the full-width
// footer below), while the action column on the right is pinned: a screen-tall scroll area of its own
// that starts behind the header. The grid has no top margin here, so it reaches up by AppShell's
// 6.5rem padding only.
const SPLIT = "(min-width: 54.3125rem)";
const PINNED = {
  [`@media ${SPLIT}`]: { ...pinnedColumnAt(SPLIT)[`@media ${SPLIT}`], marginTop: "-6.5rem", paddingTop: "6.5rem", paddingBottom: 0 },
};

/** The action card's tabs beyond Swap / Send / Receive. */
const EXTRA_TABS = [
  { id: "tokens", label: "Assets", node: <TokensList /> },
  // Feed is hidden for now; its code stays in ./feed. To show it again, import Feed from "./feed/Feed" and add:
  // { id: "feed", label: "Feed", node: <Box sx={{ height: "33.5rem", display: "flex", flexDirection: "column" }}><Feed /></Box> },
];

export default function PortfolioColumns({ children, actionsEnabled = true }: { children: React.ReactNode; actionsEnabled?: boolean }) {
  const { signedIn } = useWallet();
  // While the agent is open it sits over the right-hand column (see AppShell), so leave it empty.
  const { open: agentOpen } = useAgent();
  const rightCol = usePinnedColumn();

  return (
    <Box sx={{ minHeight: "100vh" }}>
      <Box
        sx={{
          display: "grid",
          gap: "1rem",
          alignItems: "start",
          gridTemplateColumns: "minmax(12.5rem, 1fr) 25rem",
          [NARROW]: { gridTemplateColumns: "1fr" },
        }}
      >
        {/* The profile and its sections on the left; on phones it comes first, the actions after it. */}
        <Box sx={{ minWidth: 0 }}>{children}</Box>
        {/* Actions (swap, send, receive, assets) and news on the right. */}
        <Box sx={{ minWidth: 0, ...PINNED }} {...rightCol}>
          <Box sx={actionsEnabled ? { [`@media ${SPLIT}`]: { mt: "8.125rem" } } : undefined}>
            {agentOpen ? null : signedIn && actionsEnabled ? <SwapWidget extraTabs={EXTRA_TABS} /> : <SwapLockedWidget />}
            <News />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
