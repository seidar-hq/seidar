"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/material/styles";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import { shortAddress } from "@/lib/format";
import {
  displayMeta,
  isPhone,
  openWalletDeepLink,
  walletDeepLinkUrl,
  walletMeta,
  type WalletChoice,
  type WalletConnection,
  type WalletKind,
  type WalletPeer,
} from "@/lib/wallets";
import { CopyButton } from "./WalletParts";

export type ConnectDetail =
  | { phase: "connecting"; choice: WalletChoice; uri: string | null; nativeModal?: boolean }
  | { phase: "connected"; choice: WalletChoice; connection: WalletConnection }
  | { phase: "signing"; choice: WalletChoice; connection: WalletConnection }
  | { phase: "error"; choice: WalletChoice; kind: "connect"; message: string }
  | { phase: "error"; choice: WalletChoice; kind: "sign"; message: string; connection: WalletConnection };

type Props = {
  open: boolean;
  choices: WalletChoice[];
  choicesLoading: boolean;
  choicesError: string | null;
  detail: ConnectDetail | null;
  onClose: () => void;
  onBack: () => void;
  onRetry: () => void;
  onRefreshChoices: () => void;
  onSelect: (choice: WalletChoice) => void;
  onSignIn: () => void;
};

/*
  Exact rounded-square perimeter for rect x=2 y=2 width=94 height=94 rx=20 ry=20:
  Straight sides = 4 * (94 - 40) = 216
  4 corner arcs  = 2 * pi * 20   = 125.66
  Total perimeter ≈ 341.7 -> dasharray 110 232 (sum 342), offset -64 -> -406
*/
const SQUIRCLE_ORBIT = keyframes`
  from { stroke-dashoffset: -64; }
  to { stroke-dashoffset: -406; }
`;

function WalletSquareIcon({
  walletId,
  peer,
  size,
  radius,
}: {
  walletId: WalletKind;
  peer?: WalletPeer;
  size: string;
  radius: string;
}) {
  const meta = displayMeta(walletId, peer);
  const fallback = walletMeta(walletId)?.logo ?? "/assets/defaultWallet.svg";
  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: radius,
        flexShrink: 0,
        overflow: "hidden",
        display: "grid",
        placeItems: "center",
        backgroundColor: meta?.bg ?? "#252525",
      }}
    >
      <Box
        component="img"
        src={meta?.logo ?? fallback}
        alt={meta?.name ?? "Wallet"}
        onError={(e) => {
          const img = e.currentTarget as HTMLImageElement;
          if (!img.src.endsWith(fallback)) img.src = fallback;
        }}
        sx={
          meta?.bleed
            ? { width: "100%", height: "100%", objectFit: "cover", display: "block" }
            : { width: "74%", height: "74%", objectFit: "contain", display: "block" }
        }
      />
    </Box>
  );
}

function HeaderIconBtn({
  onClick,
  label,
  size = "1.75em",
  children,
}: {
  onClick?: () => void;
  label: string;
  size?: string;
  children: React.ReactNode;
}) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      aria-label={label}
      sx={{
        width: size,
        height: size,
        borderRadius: "50%",
        border: "none",
        background: "transparent",
        color: "#dcdcdc",
        display: "grid",
        placeItems: "center",
        cursor: "pointer",
        padding: 0,
        flexShrink: 0,
        transition: "background-color 0.15s ease, color 0.15s ease",
        "&:hover": {
          backgroundColor: "rgba(255, 255, 255, 0.07)",
          color: "#ffffff",
        },
      }}
    >
      {children}
    </Box>
  );
}

function RetryButton({ onClick, spinning }: { onClick: () => void; spinning: boolean }) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        minWidth: "104px",
        height: "38px",
        px: "14px",
        borderRadius: "9px",
        backgroundColor: "#1f1f1f",
        border: "1px solid #484848",
        color: "#f0f0f0",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "7px",
        cursor: "pointer",
        fontFamily: "inherit",
        fontSize: "13.5px",
        fontWeight: 500,
        letterSpacing: "-0.005em",
        transition: "background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease",
        "&:hover": {
          backgroundColor: "#272727",
          borderColor: "#5b5b5b",
        },
        "&:active": {
          transform: "scale(0.96)",
        },
      }}
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{
          color: "#e8e8e8",
          flexShrink: 0,
          transition: "transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)",
          transform: spinning ? "rotate(360deg)" : "rotate(0deg)",
        }}
        aria-hidden="true"
      >
        <path d="M13.5 8A5.5 5.5 0 1 1 11.9 4.1L13.5 5.6" />
        <path d="M13.5 2.5V5.6H10.4" />
      </svg>
      <span>Try again</span>
    </Box>
  );
}

export default function ConnectWalletDialog({
  open,
  choices,
  choicesLoading,
  choicesError,
  detail,
  onClose,
  onBack,
  onRetry,
  onRefreshChoices,
  onSelect,
  onSignIn,
}: Props) {
  const isDetail = !!detail;
  const mobileDevice = isPhone();
  // On phones, WalletConnect uses Reown AppKit's native wallet picker & deep-linking sheet, so hide
  // Seidar's MUI Dialog while AppKit is open to avoid covering it with MUI's z-index 1300 backdrop.
  const nativeWcModalActive =
    detail?.phase === "connecting" && detail.choice.id === "wallet_connect" && !!detail.nativeModal && !!detail.uri;
  const [spinning, setSpinning] = useState(false);
  const [orbitKey, setOrbitKey] = useState(0);

  const qrUri =
    detail?.phase === "connecting" && detail.choice.id === "wallet_connect" && !detail.nativeModal ? detail.uri : null;
  const [qr, setQr] = useState<string | null>(null);
  const [qrError, setQrError] = useState(false);

  useEffect(() => {
    if (!qrUri) {
      setQr(null);
      setQrError(false);
      return;
    }
    let alive = true;
    setQr(null);
    setQrError(false);
    (async () => {
      try {
        const mod = (await import("qrcode")) as unknown as {
          toDataURL?: (text: string, options?: Record<string, unknown>) => Promise<string>;
          default?: { toDataURL?: (text: string, options?: Record<string, unknown>) => Promise<string> };
        };
        const toDataURL = mod.toDataURL ?? mod.default?.toDataURL;
        if (!toDataURL) throw new Error("qrcode unavailable");
        const url = await toDataURL(qrUri, {
          width: 420,
          margin: 1,
          errorCorrectionLevel: "M",
          color: { dark: "#0A0A0A", light: "#FFFFFF" },
        });
        if (alive) setQr(url);
      } catch {
        if (alive) setQrError(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [qrUri]);

  const peer = detail && "connection" in detail ? detail.connection.peer : undefined;
  const meta = detail ? displayMeta(detail.choice.id, peer) : undefined;
  const displayName = meta?.name ?? detail?.choice.name ?? "";
  const address = detail && "connection" in detail ? detail.connection.address : null;
  const canOpenWalletApp =
    detail?.phase === "signing" && detail.choice.id === "wallet_connect" && mobileDevice && !!walletDeepLinkUrl(peer);

  const pick = (choice: WalletChoice) => {
    if (!choice.available) {
      if (choice.url) window.open(choice.url, "_blank", "noopener,noreferrer");
      return;
    }
    onSelect(choice);
  };

  const triggerRetry = () => {
    setSpinning(true);
    setOrbitKey((k) => k + 1);
    onRetry();
    window.setTimeout(() => setSpinning(false), 480);
  };

  return (
    <Dialog
      open={open && !nativeWcModalActive}
      onClose={(_, reason) => reason !== "backdropClick" && onClose()}
      maxWidth={false}
      aria-label="Connect Wallet"
      sx={{
        "& .MuiBackdrop-root": {
          backgroundColor: "rgba(6, 6, 9, 0.48)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
        },
      }}
      PaperProps={{
        sx: {
          fontSize: isDetail ? "16px" : "clamp(15.6px, min(1.285vw, 2.76vh), 21.6px)",
          width: isDetail ? "min(370px, 92vw)" : "min(22.5em, 92vw)",
          maxWidth: "92vw",
          height: "auto",
          maxHeight: "90vh",
          m: "20px",
          p: 0,
          borderRadius: "16px",
          backgroundColor: "#1f1f1f",
          backgroundImage: "none",
          border: "1px solid #323232",
          boxShadow: "0 26px 70px rgba(0, 0, 0, 0.68)",
          color: "#f3f3f3",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          transition: "width 200ms cubic-bezier(0.22, 1, 0.36, 1)",
        },
      }}
    >
      {!detail ? (
        /* ==================== WALLET LIST VIEW ==================== */
        <Box sx={{ display: "flex", flexDirection: "column", width: "100%", maxHeight: "90vh" }}>
          {/* Header: 4.05em tall */}
          <Box
            component="header"
            sx={{
              height: "4.05em",
              px: "1.45em",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexShrink: 0,
            }}
          >
            <Tooltip
              title="Connect any Stellar wallet to trade, earn, and sign transactions. Seidar never asks for your recovery phrase."
              arrow
              placement="bottom-start"
            >
              <Box component="span" sx={{ display: "inline-flex" }}>
                <HeaderIconBtn label="About Stellar wallets">
                  <svg
                    style={{ width: "0.96em", height: "0.96em" }}
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="10" cy="10" r="7.5" />
                    <path d="M7.9 7.8C8.1 6.7 9 6 10.1 6C11.3 6 12.2 6.8 12.2 7.8C12.2 8.7 11.6 9.2 10.8 9.6C10.2 9.9 10 10.3 10 11" />
                    <circle cx="10" cy="13.5" r="0.7" fill="currentColor" stroke="none" />
                  </svg>
                </HeaderIconBtn>
              </Box>
            </Tooltip>

            <Typography
              component="h1"
              sx={{
                fontSize: "1.02em",
                fontWeight: 500,
                letterSpacing: "-0.016em",
                color: "#f3f3f3",
                lineHeight: 1.2,
              }}
            >
              Connect Wallet
            </Typography>

            <HeaderIconBtn onClick={onClose} label="Close">
              <svg
                style={{ width: "0.84em", height: "0.84em" }}
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" />
              </svg>
            </HeaderIconBtn>
          </Box>

          {/* Wallet List (no footer branding; clean bottom padding) */}
          <Box
            sx={{
              px: "0.97em",
              pb: "1.05em",
              display: "flex",
              flexDirection: "column",
              gap: "0.49em",
              overflowY: "auto",
              scrollbarWidth: "thin",
              scrollbarColor: "#383838 transparent",
            }}
          >
            {choicesLoading && choices.length === 0 ? (
              <Box
                sx={{
                  py: "2.8em",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "0.65em",
                }}
              >
                <CircularProgress size={24} sx={{ color: "#0988f0" }} />
                <Typography sx={{ fontSize: "0.82em", color: "#8a8a8a" }}>Loading wallets…</Typography>
              </Box>
            ) : choicesError ? (
              <Box sx={{ py: "1.6em", px: "0.5em", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.9em" }}>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "0.55em",
                    width: "100%",
                    p: "0.7em 0.8em",
                    borderRadius: "10px",
                    backgroundColor: "rgba(240, 68, 56, 0.10)",
                    border: "1px solid rgba(240, 68, 56, 0.25)",
                  }}
                >
                  <ErrorOutlineRoundedIcon sx={{ fontSize: "1.1em", color: "#f04438", flexShrink: 0, mt: "0.08em" }} />
                  <Typography sx={{ fontSize: "0.78em", color: "#f0f0f0", lineHeight: 1.45 }}>{choicesError}</Typography>
                </Box>
                <RetryButton onClick={onRefreshChoices} spinning={false} />
              </Box>
            ) : choices.length === 0 ? (
              <Box sx={{ py: "2.4em", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.85em" }}>
                <Typography sx={{ fontSize: "0.84em", color: "#8a8a8a", textAlign: "center" }}>
                  No wallets are available in this browser.
                </Typography>
                <RetryButton onClick={onRefreshChoices} spinning={false} />
              </Box>
            ) : (
              choices.map((choice) => (
                <ButtonBase
                  key={choice.id}
                  onClick={() => pick(choice)}
                  aria-label={choice.available ? `Connect ${choice.name}` : `Install ${choice.name}`}
                  sx={{
                    width: "100%",
                    height: "3.45em",
                    px: "0.92em",
                    pl: "0.73em",
                    borderRadius: "9px",
                    backgroundColor: "transparent",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.6em",
                    textAlign: "left",
                    fontSize: "1em",
                    flexShrink: 0,
                    transition: "background-color 0.14s ease",
                    "&:hover": { backgroundColor: "#262626" },
                    "&:active": { backgroundColor: "#2b2b2b" },
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.68em", minWidth: 0 }}>
                    {/* Increased wallet icon sizing (2.25em) + reduced edge roundness (0.34em) */}
                    <WalletSquareIcon walletId={choice.id} size="2.25em" radius="0.34em" />
                    <Typography
                      component="span"
                      noWrap
                      sx={{
                        fontSize: "0.96em",
                        fontWeight: 500,
                        letterSpacing: "-0.014em",
                        color: "#f0f0f0",
                        lineHeight: 1.15,
                      }}
                    >
                      {choice.name}
                    </Typography>
                  </Box>

                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.68em", flexShrink: 0 }}>
                    {choice.available ? (
                      <>
                        {choice.id === "wallet_connect" && (
                          <Box
                            component="span"
                            sx={{
                              height: "1.24em",
                              px: "0.46em",
                              borderRadius: "0.26em",
                              backgroundColor: "#1f2538",
                              color: "#6f62ef",
                              fontSize: "0.65em",
                              fontWeight: 600,
                              letterSpacing: "0.025em",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              lineHeight: 1,
                            }}
                          >
                            {mobileDevice ? "MOBILE" : "QR CODE"}
                          </Box>
                        )}
                        <svg
                          style={{ width: "0.84em", height: "0.84em", color: "#828282", flexShrink: 0 }}
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M6 3.5L10.5 8L6 12.5" />
                        </svg>
                      </>
                    ) : (
                      <Box
                        component="span"
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.24em",
                          height: "1.45em",
                          px: "0.52em",
                          borderRadius: "0.3em",
                          border: "1px solid #383838",
                          backgroundColor: "#252525",
                          color: "#b0b0b0",
                          fontSize: "0.68em",
                          fontWeight: 500,
                          lineHeight: 1,
                        }}
                      >
                        Install
                        <OpenInNewRoundedIcon sx={{ fontSize: "0.95em" }} />
                      </Box>
                    )}
                  </Box>
                </ButtonBase>
              ))
            )}
          </Box>
        </Box>
      ) : (
        /* ==================== CONNECTING / DETAIL VIEW (370 x 322 spec) ==================== */
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%" }}>
          {/* Header: 68px tall */}
          <Box
            component="header"
            sx={{
              width: "100%",
              height: "68px",
              px: "24px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexShrink: 0,
            }}
          >
            <HeaderIconBtn onClick={onBack} label="Back to wallets" size="28px">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 3.2L5.2 8L10 12.8" />
              </svg>
            </HeaderIconBtn>

            <Typography
              component="h1"
              noWrap
              sx={{
                fontSize: "16px",
                fontWeight: 500,
                letterSpacing: "-0.015em",
                color: "#f3f3f3",
              }}
            >
              {displayName}
            </Typography>

            <HeaderIconBtn onClick={onClose} label="Close" size="28px">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" />
              </svg>
            </HeaderIconBtn>
          </Box>

          {/* Body */}
          <Box
            sx={{
              width: "100%",
              minHeight: "254px",
              padding: "14px 24px 26px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
            }}
          >
            {/* 1. WalletConnect pairing (mobile opens native AppKit modal; desktop shows QR + Copy link) */}
            {detail.phase === "connecting" && detail.choice.id === "wallet_connect" && (
              detail.nativeModal ? (
                <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "14px", width: "100%" }}>
                  <CircularProgress size={28} sx={{ color: "#346CFF" }} />
                  <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "#f3f3f3" }}>
                    Opening WalletConnect…
                  </Typography>
                  <Typography sx={{ fontSize: "13px", color: "#8a8a8a", lineHeight: 1.4 }}>
                    Preparing mobile wallet connection.
                  </Typography>
                </Box>
              ) : (
                <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "14px", width: "100%" }}>
                  <Box
                    sx={{
                      width: "212px",
                      height: "212px",
                      flexShrink: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      p: "12px",
                      borderRadius: "14px",
                      backgroundColor: "#ffffff",
                      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
                    }}
                  >
                    {qr ? (
                      <Box component="img" src={qr} alt="WalletConnect pairing QR code" sx={{ width: "100%", height: "100%", display: "block" }} />
                    ) : qrError ? (
                      <Typography sx={{ fontSize: "12px", lineHeight: 1.45, color: "#111111" }}>
                        Couldn&apos;t draw QR code. Copy the pairing link below into your wallet.
                      </Typography>
                    ) : (
                      <CircularProgress size={26} sx={{ color: "#111111" }} />
                    )}
                  </Box>

                  {qr ? (
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
                      <Box>
                        <Typography sx={{ fontSize: "16px", fontWeight: 600, letterSpacing: "-0.018em", color: "#f3f3f3", mb: "6px" }}>
                          Scan with your wallet
                        </Typography>
                        <Typography sx={{ fontSize: "13.5px", color: "#8a8a8a", lineHeight: 1.35 }}>
                          Open your Stellar wallet&apos;s WalletConnect scanner and approve the connection.
                        </Typography>
                      </Box>
                      {detail.uri && (
                        <Box
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            px: "10px",
                            py: "5px",
                            borderRadius: "999px",
                            backgroundColor: "#161616",
                            border: "1px solid #2e2e2e",
                          }}
                        >
                          <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "#b5b5b5" }}>Copy pairing link</Typography>
                          <CopyButton text={detail.uri} size="0.85rem" />
                        </Box>
                      )}
                    </Box>
                  ) : qrError && detail.uri ? (
                    <Box
                      sx={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        p: "8px 10px",
                        borderRadius: "8px",
                        backgroundColor: "#151515",
                        border: "1px solid #2e2e2e",
                        textAlign: "left",
                      }}
                    >
                      <Typography sx={{ fontSize: "11px", lineHeight: 1.4, color: "#9c9c9c", wordBreak: "break-all", flex: 1, maxHeight: "56px", overflow: "auto" }}>
                        {detail.uri}
                      </Typography>
                      <CopyButton text={detail.uri} />
                    </Box>
                  ) : (
                    <Typography sx={{ fontSize: "14px", color: "#8a8a8a" }}>
                      {detail.uri ? "Generating QR code…" : "Creating a pairing code…"}
                    </Typography>
                  )}
                </Box>
              )
            )}

            {/* 2. Extension / Web wallet connecting OR signing — Exact metamask-connecting-modal.html */}
            {((detail.phase === "connecting" && detail.choice.id !== "wallet_connect") || detail.phase === "signing") && (
              <>
                {/* 98x98 Squircle Blue Orbit Loader + Centered Wallet Mark */}
                <Box
                  sx={{
                    position: "relative",
                    width: "98px",
                    height: "98px",
                    display: "grid",
                    placeItems: "center",
                    mb: "14px",
                  }}
                >
                  <Box
                    key={orbitKey}
                    component="svg"
                    viewBox="0 0 98 98"
                    aria-hidden="true"
                    sx={{
                      position: "absolute",
                      inset: 0,
                      width: "98px",
                      height: "98px",
                      overflow: "visible",
                      "& rect": {
                        fill: "none",
                        stroke: "#0988f0",
                        strokeWidth: 2.75,
                        strokeLinecap: "round",
                        strokeDasharray: "110 232",
                        strokeDashoffset: -64,
                        animation: `${SQUIRCLE_ORBIT} 1.45s linear infinite`,
                      },
                    }}
                  >
                    <rect x="2" y="2" width="94" height="94" rx="20" ry="20" />
                  </Box>

                  <Box sx={{ position: "relative", zIndex: 2 }}>
                    <WalletSquareIcon walletId={detail.choice.id} peer={peer} size="58px" radius="12px" />
                  </Box>
                </Box>

                <Typography
                  component="h2"
                  sx={{
                    fontSize: "16px",
                    fontWeight: 600,
                    letterSpacing: "-0.018em",
                    color: "#f3f3f3",
                    lineHeight: 1.25,
                    mb: "10px",
                  }}
                >
                  Continue in {displayName}
                </Typography>

                <Typography
                  sx={{
                    fontSize: "14px",
                    fontWeight: 400,
                    letterSpacing: "-0.01em",
                    color: "#8a8a8a",
                    lineHeight: 1.35,
                    mb: canOpenWalletApp ? "18px" : "24px",
                  }}
                >
                  {detail.phase === "signing"
                    ? "Approve the free sign-in message in your wallet"
                    : "Accept connection request in the wallet"}
                </Typography>

                {canOpenWalletApp ? (
                  <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", width: "100%" }}>
                    <Box
                      component="button"
                      type="button"
                      onClick={() => openWalletDeepLink(peer)}
                      sx={{
                        width: "100%",
                        height: "40px",
                        borderRadius: "10px",
                        border: "none",
                        backgroundColor: "#346CFF",
                        color: "#ffffff",
                        fontFamily: "inherit",
                        fontSize: "14px",
                        fontWeight: 600,
                        cursor: "pointer",
                        transition: "background-color 0.15s ease, transform 0.12s ease",
                        "&:hover": { backgroundColor: "#255BE8" },
                        "&:active": { transform: "scale(0.985)" },
                      }}
                    >
                      Open {displayName}
                    </Box>
                    <RetryButton onClick={triggerRetry} spinning={spinning} />
                  </Box>
                ) : (
                  <RetryButton onClick={triggerRetry} spinning={spinning} />
                )}
              </>
            )}

            {/* 3. Connected -> Prompt SEP-53 Sign in */}
            {detail.phase === "connected" && address && (
              <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%", gap: "16px" }}>
                <Box sx={{ position: "relative", display: "inline-flex" }}>
                  <WalletSquareIcon walletId={detail.choice.id} peer={detail.connection.peer} size="60px" radius="12px" />
                  <CheckCircleRoundedIcon
                    sx={{
                      position: "absolute",
                      right: "-4px",
                      bottom: "-4px",
                      fontSize: "20px",
                      color: "#29ba64",
                      backgroundColor: "#1f1f1f",
                      borderRadius: "50%",
                    }}
                  />
                </Box>

                <Box>
                  <Typography sx={{ fontSize: "16px", fontWeight: 600, letterSpacing: "-0.018em", color: "#f3f3f3", mb: "4px" }}>
                    Connected to {displayName}
                  </Typography>
                  <Typography sx={{ fontSize: "13px", color: "#8a8a8a", lineHeight: 1.4 }}>
                    Sign a free message to save your profile, watchlist, and preferences.
                  </Typography>
                </Box>

                <Box
                  sx={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    px: "14px",
                    py: "10px",
                    borderRadius: "10px",
                    backgroundColor: "#161616",
                    border: "1px solid #2e2e2e",
                    textAlign: "left",
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "11px", color: "#8a8a8a", lineHeight: 1.3 }}>Wallet address</Typography>
                    <Typography sx={{ fontSize: "13.5px", fontWeight: 500, color: "#f0f0f0", fontVariantNumeric: "tabular-nums" }} noWrap>
                      {shortAddress(address, 6, 6)}
                    </Typography>
                  </Box>
                  <CopyButton text={address} />
                </Box>

                <Box
                  component="button"
                  type="button"
                  onClick={onSignIn}
                  sx={{
                    width: "100%",
                    height: "40px",
                    borderRadius: "10px",
                    border: "none",
                    backgroundColor: "#346CFF",
                    color: "#ffffff",
                    fontFamily: "inherit",
                    fontSize: "14px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "background-color 0.15s ease, transform 0.12s ease",
                    "&:hover": { backgroundColor: "#255BE8" },
                    "&:active": { transform: "scale(0.985)" },
                  }}
                >
                  Sign in
                </Box>
              </Box>
            )}

            {/* 4. Error state */}
            {detail.phase === "error" && (
              <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%", gap: "16px" }}>
                <WalletSquareIcon walletId={detail.choice.id} peer={peer} size="56px" radius="12px" />

                <Box>
                  <Typography sx={{ fontSize: "16px", fontWeight: 600, letterSpacing: "-0.018em", color: "#f3f3f3", mb: "4px" }}>
                    {detail.kind === "sign" ? "Sign-in didn't complete" : "Connection didn't complete"}
                  </Typography>
                  <Typography sx={{ fontSize: "13px", color: "#8a8a8a" }}>
                    {detail.choice.id === "wallet_connect" || mobileDevice
                      ? "Check your wallet and try again"
                      : "Check your wallet extension and try again"}
                  </Typography>
                </Box>

                <Box
                  sx={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    width: "100%",
                    p: "11px 13px",
                    borderRadius: "10px",
                    backgroundColor: "rgba(240, 68, 56, 0.10)",
                    border: "1px solid rgba(240, 68, 56, 0.25)",
                    textAlign: "left",
                  }}
                >
                  <ErrorOutlineRoundedIcon sx={{ fontSize: "18px", color: "#f04438", flexShrink: 0, mt: "1px" }} />
                  <Typography sx={{ fontSize: "12.5px", color: "#f0f0f0", lineHeight: 1.45 }}>
                    {detail.message}
                  </Typography>
                </Box>

                <RetryButton onClick={triggerRetry} spinning={spinning} />
              </Box>
            )}
          </Box>
        </Box>
      )}
    </Dialog>
  );
}
