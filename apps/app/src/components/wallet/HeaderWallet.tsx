"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import Skeleton from "@/components/common/Skeleton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled, useTheme, type Theme } from "@mui/material/styles";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import PowerSettingsNewRoundedIcon from "@mui/icons-material/PowerSettingsNewRounded";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import ConnectWalletButton from "@/components/common/ConnectWalletButton";
import { MODAL } from "@/components/common/GlassDialog";
import { SwapModalFlow } from "@/components/swap/SwapWidget";
import { ReceiveFlow, SendFlow } from "@/components/swap/TransferFlows";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import { formatUsd, shortAddress } from "@/lib/format";
import { useProfile } from "@/lib/profile";
import { displayMeta } from "@/lib/wallets";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import AccountModal from "./AccountModal";
import { CopyButton, UserWalletAvatar, glassMenuPaperSx } from "./WalletParts";

const pillLine = (dark: boolean, t: Theme) => (dark ? t.palette.overlay.white08 : t.palette.border.main600);

const WalletPill = styled(ButtonBase)(({ theme }) => {
  const line = pillLine(theme.palette.mode === "dark", theme);
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.375rem",
    height: "2.75rem",
    padding: "0 0.5rem 0 0.375rem",
    maxWidth: "100%",
    borderRadius: "999rem",
    backgroundColor: theme.palette.mode === "dark" ? theme.palette.surfaceBg.section : theme.palette.grey[800],
    borderTop: `0.0625rem solid ${line}`,
    borderBottom: `0.0625rem solid ${line}`,
    "&:hover": { backgroundColor: theme.palette.mode === "dark" ? theme.palette.surfaceBg.softInset : theme.palette.grey[300] },
  };
});

const DisconnectRow = styled(ButtonBase)({
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  gap: "0.875rem",
  width: "100%",
  padding: "0.25rem",
  borderRadius: "999rem",
  backgroundColor: MODAL.inset,
  transition: "background-color 0.15s",
  "&:hover": { backgroundColor: MODAL.insetHover },
});

export default function HeaderWallet() {
  const theme = useTheme();
  const { activeWallet, disconnect, ready, signedIn } = useWallet();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [actionModal, setActionModal] = useState<"deposit" | "send" | "swap" | null>(null);
  const address = activeWallet?.address ?? null;
  const { byAddress } = useBalances(address ? [address] : []);
  const { profile } = useProfile(address);
  const swapTokens = useSwapTokens(actionModal === "send" || actionModal === "swap" ? address : null);

  if (!ready) return <Skeleton variant="rounded" width="4.5rem" height="2.75rem" sx={{ borderRadius: "999rem" }} />;
  if (!activeWallet || !signedIn) return <ConnectWalletButton />;

  const bal = byAddress[activeWallet.address];
  const meta = displayMeta(activeWallet.walletId, activeWallet.peer);

  return (
    <>
      <WalletPill onClick={(e) => setAnchor(e.currentTarget)} aria-label="Wallet menu">
        <UserWalletAvatar
          address={activeWallet.address}
          avatar={profile.avatar}
          walletId={activeWallet.walletId}
          peer={activeWallet.peer}
          size="2rem"
        />
        <KeyboardArrowDownRoundedIcon
          sx={{
            fontSize: "1.125rem",
            color: "grey.200",
            transition: "transform 0.2s ease",
            transform: anchor ? "rotate(180deg)" : "none",
          }}
        />
      </WalletPill>

      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            elevation: 0,
            sx: glassMenuPaperSx(theme, "20.5rem"),
          },
          list: { sx: { padding: "0.875rem", display: "flex", flexDirection: "column", gap: "0.75rem" } },
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <UserWalletAvatar
            address={activeWallet.address}
            avatar={profile.avatar}
            walletId={activeWallet.walletId}
            peer={activeWallet.peer}
            size="2.5rem"
          />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
              <Typography variant="subtitle1" sx={{ color: "#E3E3E3" }} noWrap>
                {shortAddress(activeWallet.address, 6, 6)}
              </Typography>
              <CopyButton text={activeWallet.address} size="0.875rem" />
            </Box>
            <Typography variant="subtitle3" sx={{ color: MODAL.muted }}>
              {activeWallet.name || meta?.name}
            </Typography>
          </Box>
          <Tooltip title="Account details" arrow placement="top">
            <IconButton
              aria-label="Account details"
              onClick={() => {
                setAnchor(null);
                setAccountOpen(true);
              }}
              sx={{
                color: "#E3E3E3",
                backgroundColor: MODAL.inset,
                width: "2rem",
                height: "2rem",
                "&:hover": { backgroundColor: MODAL.insetHover },
              }}
            >
              <VisibilityOutlinedIcon sx={{ fontSize: "1.125rem" }} />
            </IconButton>
          </Tooltip>
        </Box>

        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: "0.75rem",
            px: "0.25rem",
            py: "0.25rem",
          }}
        >
          <Typography
            sx={{
              fontSize: "1.625rem",
              fontWeight: 700,
              color: "#E3E3E3",
              lineHeight: 1.15,
              fontVariantNumeric: "tabular-nums",
              minWidth: 0,
            }}
            noWrap
          >
            {bal && !bal.loading ? formatUsd(bal.usd) : "—"}
          </Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.5rem" }}>
            <ButtonBase
              onClick={() => {
                setAnchor(null);
                setActionModal("deposit");
              }}
              sx={{
                height: "2.25rem",
                px: "0.625rem",
                borderRadius: "999rem",
                backgroundColor: "primary.main",
                color: "#FFFFFF",
                fontSize: "0.875rem",
                fontWeight: 600,
                transition: "opacity 0.15s",
                "&:hover": { opacity: 0.9 },
              }}
            >
              Deposit
            </ButtonBase>
            <ButtonBase
              onClick={() => {
                setAnchor(null);
                setActionModal("send");
              }}
              sx={{
                height: "2.25rem",
                px: "0.625rem",
                borderRadius: "999rem",
                backgroundColor: MODAL.inset,
                border: "0.0625rem solid rgba(255, 255, 255, 0.08)",
                color: "#E3E3E3",
                fontSize: "0.875rem",
                fontWeight: 600,
                transition: "background-color 0.15s",
                "&:hover": { backgroundColor: MODAL.insetHover },
              }}
            >
              Send
            </ButtonBase>
            <ButtonBase
              onClick={() => {
                setAnchor(null);
                setActionModal("swap");
              }}
              sx={{
                height: "2.25rem",
                px: "0.625rem",
                borderRadius: "999rem",
                backgroundColor: MODAL.inset,
                border: "0.0625rem solid rgba(255, 255, 255, 0.08)",
                color: "#E3E3E3",
                fontSize: "0.875rem",
                fontWeight: 600,
                transition: "background-color 0.15s",
                "&:hover": { backgroundColor: MODAL.insetHover },
              }}
            >
              Swap
            </ButtonBase>
          </Box>
        </Box>

        <DisconnectRow
          onClick={() => {
            setAnchor(null);
            disconnect(activeWallet.address);
          }}
        >
          <Box
            sx={{
              width: "2.875rem",
              height: "2.875rem",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: MODAL.dangerBg,
            }}
          >
            <PowerSettingsNewRoundedIcon sx={{ color: MODAL.danger, fontSize: "1.25rem" }} />
          </Box>
          <Typography sx={{ fontSize: "1.0625rem", fontWeight: 500, color: "#E3E3E3" }}>Disconnect</Typography>
        </DisconnectRow>
      </Menu>

      <Dialog
        open={actionModal !== null}
        onClose={(_, reason) => reason !== "backdropClick" && setActionModal(null)}
        maxWidth={false}
        sx={{ "& .MuiBackdrop-root": { backgroundColor: "rgba(0, 0, 0, 0.6)" } }}
        PaperProps={{
          sx: {
            width: "min(33rem, 94vw)",
            maxWidth: "33rem",
            maxHeight: "86vh",
            display: "flex",
            flexDirection: "column",
            p: 0,
            m: "1rem",
            borderRadius: "1.5rem",
            overflow: "hidden",
            backgroundColor: MODAL.bg,
            backgroundImage: "none",
            border: `0.0625rem solid ${MODAL.border}`,
            boxShadow: `0 0.5rem 2.5rem ${theme.palette.shadow.heavy}`,
            color: theme.palette.common.black,
          },
        }}
      >
        {actionModal === "deposit" && <ReceiveFlow onClose={() => setActionModal(null)} />}
        {actionModal === "send" && <SendFlow tokens={swapTokens} onClose={() => setActionModal(null)} />}
        {actionModal === "swap" && <SwapModalFlow tokens={swapTokens} onClose={() => setActionModal(null)} />}
      </Dialog>

      <AccountModal open={accountOpen} onClose={() => setAccountOpen(false)} />
    </>
  );
}
