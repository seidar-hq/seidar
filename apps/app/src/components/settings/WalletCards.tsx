"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled, useTheme, type Theme } from "@mui/material/styles";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import { RemoveWalletDialog, RenameWalletDialog } from "@/components/wallet/WalletDialogs";
import { CopyButton, WalletAvatar, glassMenuPaperSx } from "@/components/wallet/WalletParts";
import { formatUsd, shortAddress } from "@/lib/format";
import { displayMeta } from "@/lib/wallets";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";

const Card = styled(Box)(({ theme }) => {
  const inset = theme.palette.surfaceBg.softInset;
  return {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    width: "100%",
    minHeight: "16rem",
    padding: "0.875rem",
    borderRadius: "1rem",
    border: `0.0625rem solid ${theme.palette.mode === "dark" ? "transparent" : theme.palette.border.row}`,
    gap: "0.75rem",
    background: `linear-gradient(180deg, ${theme.palette.overlay.success10} 0%, transparent 100%), ${inset}`,
  };
});

const SpaceRow = styled(Box)({ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" });

const pill = (theme: Theme) => {
  const dark = theme.palette.mode === "dark";
  return {
    backgroundColor: dark ? theme.palette.overlay.white10 : theme.palette.surfaceBg.pill,
    border: `0.0625rem solid ${dark ? theme.palette.overlay.white10 : theme.palette.border.chipOutline}`,
  };
};

const NamePill = styled(Box)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  height: "1.75rem",
  padding: "0 0.75rem",
  borderRadius: "3.125rem",
  ...pill(theme),
}));

const AddressPill = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.5rem",
  padding: "0.5rem 0.875rem",
  marginTop: "auto",
  borderRadius: "3.125rem",
  ...pill(theme),
}));

const Field = styled(Box)({ display: "flex", flexDirection: "column", gap: "0.125rem" });

const ActionItem = styled(MenuItem)({
  gap: "0.5rem",
  padding: 0,
  minHeight: 0,
  alignItems: "flex-start",
  "&:hover": { backgroundColor: "transparent" },
});

const ActionDivider = styled(Box)(({ theme }) => ({ marginTop: "1rem", borderTop: `0.0625rem dashed ${theme.palette.overlay.white20}` }));

const Grid = styled(Box)(({ theme }) => ({
  display: "grid",
  gap: "1rem",
  gridTemplateColumns: "repeat(auto-fill, minmax(13rem, 15rem))",
  [theme.breakpoints.down("sm")]: { gridTemplateColumns: "1fr" },
}));

/** Settings -> Connected wallet card (rename or disconnect). */
export default function WalletCards() {
  const theme = useTheme();
  const { activeWallet } = useWallet();
  const { byAddress } = useBalances(activeWallet ? [activeWallet.address] : []);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  if (!activeWallet) return null;

  const meta = displayMeta(activeWallet.walletId, activeWallet.peer);
  const bal = byAddress[activeWallet.address];
  const close = () => setAnchor(null);
  const actions = [
    { key: "rename", title: "Rename", subtitle: "Change the display name.", Icon: EditOutlinedIcon, onClick: () => setRenaming(activeWallet.address) },
    { key: "remove", title: "Disconnect", subtitle: "Disconnect this wallet.", Icon: DeleteOutlineRoundedIcon, onClick: () => setRemoving(activeWallet.address) },
  ];

  return (
    <>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
        <Typography variant="body4" color="common.black" sx={{ fontSize: "1.25rem" }}>
          Connected wallet
        </Typography>
      </Box>
      <Grid>
        <Card>
          <SpaceRow>
            <NamePill>
              <Typography variant="body1" color="common.black" sx={{ fontSize: "0.8125rem" }}>
                {meta?.name ?? "Wallet"}
              </Typography>
            </NamePill>
            <IconButton size="small" aria-label="Wallet actions" onClick={(e) => setAnchor(e.currentTarget)} sx={{ width: "1.5rem", height: "1.5rem", p: 0 }}>
              <MoreVertIcon fontSize="small" sx={{ color: "primary.main" }} />
            </IconButton>
          </SpaceRow>
          <WalletAvatar walletId={activeWallet.walletId} peer={activeWallet.peer} size="2.75rem" status="active" />
          <Field>
            <Typography variant="subtitle1" color="grey.200" sx={{ fontSize: "0.75rem" }}>
              Wallet Name
            </Typography>
            <Typography variant="body2" color="common.black" noWrap sx={{ fontSize: "0.9375rem" }}>
              {activeWallet.name || meta?.name}
            </Typography>
          </Field>
          <Field>
            <Typography variant="subtitle1" color="grey.200" sx={{ fontSize: "0.75rem" }}>
              Balance
            </Typography>
            <Typography variant="h1" color="common.black" noWrap sx={{ fontSize: "1.375rem" }}>
              {!bal || bal.loading ? "—" : formatUsd(bal.usd)}
            </Typography>
          </Field>
          <AddressPill>
            <Tooltip placement="top" arrow title={activeWallet.address}>
              <Typography variant="subtitle1" color="primary.main" sx={{ fontSize: "0.8125rem" }}>
                {shortAddress(activeWallet.address, 5, 5)}
              </Typography>
            </Tooltip>
            <CopyButton text={activeWallet.address} size="1.125rem" />
          </AddressPill>
          <Menu
            anchorEl={anchor}
            open={!!anchor}
            onClose={close}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
            slotProps={{
              paper: { elevation: 0, sx: glassMenuPaperSx(theme, "15rem") },
              list: { sx: { padding: "0.5rem", display: "flex", flexDirection: "column", gap: "1rem" } },
            }}
          >
            <Typography variant="caption" sx={{ textTransform: "uppercase", letterSpacing: "0.08em", color: "sidebar.heading", px: "0.125rem" }}>
              Wallet Actions
            </Typography>
            {actions.map(({ key, title, subtitle, Icon, onClick }, i) => (
              <Box key={key}>
                <ActionItem
                  onClick={() => {
                    close();
                    onClick();
                  }}
                >
                  <Icon sx={{ fontSize: "1.25rem", color: "sidebar.subText", mt: "0.125rem" }} />
                  <Box sx={{ display: "flex", flexDirection: "column" }}>
                    <Typography variant="subtitle1" color="sidebar.subText">
                      {title}
                    </Typography>
                    <Typography variant="subtitle3" color="grey.200">
                      {subtitle}
                    </Typography>
                  </Box>
                </ActionItem>
                {i < actions.length - 1 && <ActionDivider />}
              </Box>
            ))}
          </Menu>
        </Card>
      </Grid>
      <RemoveWalletDialog address={removing} onClose={() => setRemoving(null)} />
      <RenameWalletDialog address={renaming} onClose={() => setRenaming(null)} />
    </>
  );
}
