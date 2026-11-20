"use client";

// The Portfolio page shell: the profile and its sections in the main column, the action card
// (swap, send, receive, assets) and news in the pinned right column. Public profiles use the same
// shell, so the right column is always there whichever wallet is open.

import Box from "@mui/material/Box";
import SwapWidget from "@/components/swap/SwapWidget";
import SwapLockedWidget from "@/components/swap/SwapLockedWidget";
import { useAgent } from "@/components/agent/AgentContext";
import { useWallet } from "@/wallet/WalletContext";
import News from "./News";
import TokensList from "./TokensList";
import Feed from "./feed/Feed";

const NARROW = "@media (max-width: 54.25rem)";

// Laid out like the vault and lending pages: the page scrolls the main column (and the full-width
// footer below), while the action column on the right is pinned: a screen-tall scroll area of its own
// that starts behind the header. The grid has no top margin here, so it reaches up by AppShell's
// 6.5rem padding only.
// Desktop/tablet split breakpoint: Column 2 stretches to Column 1's exact row height so its bottom can never diverge or cut off early.
const SPLIT = "@media (min-width: 54.3125rem)";

/** The action card's tabs beyond Swap / Send / Receive. */
const EXTRA_TABS = [
  { id: "tokens", label: "Assets", node: <TokensList /> },
  {
    id: "feed",
    label: "Feed",
    node: (
      <Box sx={{ height: "34.25rem", display: "flex", flexDirection: "column" }}>
        <Feed />
      </Box>
    ),
  },
];

export default function PortfolioColumns({ children, actionsEnabled = true }: { children: React.ReactNode; actionsEnabled?: boolean }) {
  const { signedIn } = useWallet();
  // While the agent is open it sits over the right-hand column (see AppShell), so leave it empty.
  const { open: agentOpen } = useAgent();

  return (
    <Box sx={{ minHeight: "100vh" }}>
      <Box
        sx={{
          display: "grid",
          gap: "1rem",
          alignItems: "start",
          [SPLIT]: { alignItems: "stretch" },
          gridTemplateColumns: "minmax(12.5rem, 1fr) 26.5rem",
          [NARROW]: { gridTemplateColumns: "1fr" },
        }}
      >
        {/* The profile and its sections on the left; on phones it comes first, the actions after it. */}
        <Box sx={{ minWidth: 0 }}>{children}</Box>
        {/* Actions (swap, send, receive, assets) and news on the right.
            INVARIANT: On desktop split layout, Column 2 MUST stretch to Column 1's exact grid row height
            and scroll internally via position:absolute; inset:0 instead of 100dvh sticky clipping, so its
            bottom edge stays pixel-aligned with Column 1 across all tabs and viewport sizes. */}
        <Box sx={{ minWidth: 0, [SPLIT]: { position: "relative", minHeight: 0 } }}>
          <Box
            sx={{
              [SPLIT]: {
                position: "absolute",
                inset: 0,
                overflowY: "auto",
                overflowX: "hidden",
                scrollbarWidth: "none",
                "&::-webkit-scrollbar": { display: "none" },
              },
            }}
          >
            {agentOpen ? null : signedIn && actionsEnabled ? <SwapWidget extraTabs={EXTRA_TABS} /> : <SwapLockedWidget />}
            <News />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
