"use client";

// Portfolio's profile header (the Fomo-style top of the middle column): avatar, name,
// address, stats and the portfolio switcher. Net worth sits in the balance card.

import { useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import { useProfile } from "@/lib/profile";
import ProfileAvatar from "@/components/common/ProfileAvatar";
import EditProfileDialog from "./EditProfileDialog";
import IosShareRoundedIcon from "@mui/icons-material/IosShareRounded";
import SharePortfolioDialog from "./SharePortfolioDialog";
import Shimmer from "@/components/common/Shimmer";
import { useAccountInfo } from "@/components/discover/discoverData";
import { useFollow, useFollowing } from "@/lib/follows";
import { formatUsd, shortAddress } from "@/lib/format";
import { defaultWalletName } from "@/lib/walletName";
import type { usePortfolio } from "@/portfolio/usePortfolio";
import { useWallet } from "@/wallet/WalletContext";
import FollowButton from "./FollowButton";
import FollowingDialog from "./FollowingDialog";

type P = ReturnType<typeof usePortfolio>;

const Stat = ({ value, label, onClick }: { value: React.ReactNode; label: string; onClick?: () => void }) => {
  const body = (
    <>
      <Typography sx={{ fontSize: "1.25rem", fontWeight: 600, color: "common.black", lineHeight: 1.2 }}>{value}</Typography>
      <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>{label}</Typography>
    </>
  );
  return onClick ? (
    <ButtonBase
      onClick={onClick}
      aria-label={`View ${label.toLowerCase()}`}
      sx={{
        display: "block",
        minWidth: "4.5rem",
        px: "0.5rem",
        py: "0.25rem",
        my: "-0.25rem",
        borderRadius: "0.75rem",
        textAlign: "center",
        "&:hover": { backgroundColor: "overlay.white08" },
      }}
    >
      {body}
    </ButtonBase>
  ) : (
    <Box sx={{ textAlign: "center", minWidth: "4.5rem" }}>{body}</Box>
  );
};

const Meta = ({ children }: { children: React.ReactNode }) => (
  <Typography component="span" sx={{ fontSize: "0.875rem", color: "grey.200", whiteSpace: "nowrap" }}>
    {children}
  </Typography>
);

/** Subtle metallic 3D ribbon wave in the upper-right negative space of the portfolio header. */
const HeaderWave = () => (
  <Box
    aria-hidden
    sx={{
      position: "absolute",
      top: { xs: "-1rem", sm: "-1.625rem" },
      right: { xs: "-1rem", sm: "0" },
      width: { xs: "23rem", sm: "36rem", md: "44rem" },
      height: { xs: "7.75rem", sm: "9.75rem" },
      pointerEvents: "none",
      userSelect: "none",
      zIndex: 0,
      opacity: { xs: 0.6, sm: 0.92 },
      maskImage: "radial-gradient(ellipse 70% 76% at 56% 46%, #000 32%, rgba(0,0,0,0.52) 68%, transparent 100%)",
      WebkitMaskImage: "radial-gradient(ellipse 70% 76% at 56% 46%, #000 32%, rgba(0,0,0,0.52) 68%, transparent 100%)",
    }}
  >
    <Box component="svg" viewBox="0 0 680 160" fill="none" sx={{ width: "100%", height: "100%", display: "block" }}>
      <defs>
        <linearGradient id="seidarWaveUpper" x1="36" y1="142" x2="644" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="24%" stopColor="#D8E0F2" stopOpacity="0.05" />
          <stop offset="46%" stopColor="#EBF0FA" stopOpacity="0.14" />
          <stop offset="57%" stopColor="#FFFFFF" stopOpacity="0.26" />
          <stop offset="70%" stopColor="#C9D4EC" stopOpacity="0.11" />
          <stop offset="86%" stopColor="#D8E0F2" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="seidarWaveSheen" x1="290" y1="95" x2="495" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.04" />
          <stop offset="56%" stopColor="#FFFFFF" stopOpacity="0.18" />
          <stop offset="70%" stopColor="#E4ECFF" stopOpacity="0.05" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="seidarWaveLower" x1="76" y1="150" x2="652" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="34%" stopColor="#9BA7C0" stopOpacity="0.04" />
          <stop offset="58%" stopColor="#E4ECFF" stopOpacity="0.13" />
          <stop offset="76%" stopColor="#B8C4DC" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="seidarWaveRim" x1="24" y1="144" x2="664" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="28%" stopColor="#FFFFFF" stopOpacity="0.14" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.38" />
          <stop offset="58%" stopColor="#FFFFFF" stopOpacity="0.62" />
          <stop offset="72%" stopColor="#E4ECFF" stopOpacity="0.22" />
          <stop offset="90%" stopColor="#FFFFFF" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="seidarWaveMidRim" x1="40" y1="146" x2="656" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="36%" stopColor="#D8E0F2" stopOpacity="0.09" />
          <stop offset="58%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="78%" stopColor="#C9D4EC" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="seidarWaveSubRim" x1="80" y1="152" x2="660" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="44%" stopColor="#E4ECFF" stopOpacity="0.08" />
          <stop offset="64%" stopColor="#FFFFFF" stopOpacity="0.18" />
          <stop offset="86%" stopColor="#9BA7C0" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <filter id="seidarWaveGlow" x="230" y="-24" width="340" height="128" filterUnits="userSpaceOnUse">
          <feGaussianBlur stdDeviation="15" />
        </filter>
      </defs>

      {/* Soft metallic sheen at the ribbon crest */}
      <ellipse cx="422" cy="34" rx="102" ry="20" transform="rotate(-7 422 34)" fill="#FFFFFF" fillOpacity="0.14" filter="url(#seidarWaveGlow)" />

      {/* Lower under-fold ribbon plane (tapered ends, wider mid-arch) */}
      <path
        d="M 64 152 C 208 138, 326 44, 456 42 C 546 41, 610 70, 672 108 L 672 124 C 606 86, 534 62, 444 64 C 318 66, 202 148, 64 154 Z"
        fill="url(#seidarWaveLower)"
      />

      {/* Main upper twisted translucent ribbon */}
      <path
        d="M 10 146 C 162 132, 282 16, 440 18 C 540 19, 612 54, 674 92 L 674 108 C 606 68, 530 42, 428 43 C 274 45, 158 144, 10 148 Z"
        fill="url(#seidarWaveUpper)"
      />

      {/* Diagonal specular silk sheen across the upper ribbon crest */}
      <path
        d="M 10 146 C 162 132, 282 16, 440 18 C 540 19, 612 54, 674 92 L 674 108 C 606 68, 530 42, 428 43 C 274 45, 158 144, 10 148 Z"
        fill="url(#seidarWaveSheen)"
      />

      {/* Specular top ridge, inner twist spine & lower under-fold rim highlights */}
      <path
        d="M 10 146 C 162 132, 282 16, 440 18 C 540 19, 612 54, 674 92"
        stroke="url(#seidarWaveRim)"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <path
        d="M 10 148 C 158 144, 274 45, 428 43 C 530 42, 606 68, 674 108"
        stroke="url(#seidarWaveMidRim)"
        strokeWidth="0.95"
        strokeLinecap="round"
      />
      <path
        d="M 64 154 C 202 148, 318 66, 444 64 C 534 62, 606 86, 672 124"
        stroke="url(#seidarWaveSubRim)"
        strokeWidth="0.8"
        strokeLinecap="round"
      />
    </Box>
  </Box>
);

export default function ProfileHeader({
  portfolio,
  publicAddress,
}: {
  portfolio: P;
  /** Set when viewing someone else's profile: read-only, for this wallet. */
  publicAddress?: string;
}) {
  const { activeWallet, portfolioAddresses } = useWallet();
  const own = !publicAddress;
  const address = publicAddress ?? activeWallet?.address ?? portfolioAddresses[0] ?? null;
  const { info } = useAccountInfo(address);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareTip, setShareTip] = useState(false);
  const [followingOpen, setFollowingOpen] = useState(false);
  const { profile } = useProfile(address);
  const following = useFollowing(own ? address : null);
  const canFollow = !own && Boolean(address) && activeWallet?.address !== address;
  const follow = useFollow(canFollow ? address : null);

  const joined = info?.created ? new Date(info.created).toLocaleDateString([], { month: "short", year: "numeric" }) : null;
  const name = profile.name ?? info?.label ?? (address ? defaultWalletName(address) : "Wallet");

  return (
    <Box sx={{ position: "relative", display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      <HeaderWave />
      {/* Identity + stats */}
      <Box sx={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: "1rem", px: { xs: "0.5rem", sm: "1rem" }, flexWrap: "wrap" }}>
        <Box sx={{ borderRadius: "50%", lineHeight: 0 }}>
          {address ? <ProfileAvatar address={address} src={profile.avatar} size="5.5rem" /> : <Box sx={{ width: "5.5rem", height: "5.5rem", borderRadius: "50%", backgroundColor: "overlay.white08" }} />}
        </Box>
        <Box sx={{ minWidth: 0, flex: "1 1 10rem", pb: "0.25rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
            <Typography sx={{ fontSize: { xs: "1.25rem", sm: "1.5rem" }, fontWeight: 600, color: "common.black" }} noWrap>
              {name}
            </Typography>
            {own && address && (
              <ButtonBase
                onClick={() => setEditing(true)}
                aria-label="Edit profile"
                sx={{
                  flexShrink: 0,
                  gap: "0.375rem",
                  px: "0.75rem",
                  height: "2rem",
                  borderRadius: "999rem",
                  fontSize: "0.8125rem",
                  fontWeight: 500,
                  color: "grey.200",
                  border: (th) => `0.0625rem solid ${th.palette.overlay.white16}`,
                  transition: "color 160ms ease, background-color 160ms ease",
                  "&:hover": { color: "common.black", backgroundColor: "overlay.white08" },
                }}
              >
                <EditOutlinedIcon sx={{ fontSize: "0.9375rem" }} />
                Edit
              </ButtonBase>
            )}
          </Box>
          {address && (
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", flexWrap: "wrap" }}>
              <Typography sx={{ fontSize: "1rem", color: "grey.200" }}>{shortAddress(address, 4, 4)}</Typography>
              <Tooltip title={copied ? "Copied" : "Copy address"} arrow placement="bottom">
                <IconButton
                  size="small"
                  onClick={() => {
                    void navigator.clipboard?.writeText(address);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  sx={{ color: "grey.200" }}
                >
                  <ContentCopyOutlinedIcon sx={{ fontSize: "0.875rem" }} />
                </IconButton>
              </Tooltip>
            </Box>
          )}
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: { xs: "0.75rem", sm: "1.5rem" }, rowGap: "0.75rem", pb: "0.25rem", width: { xs: "100%", sm: "auto" }, justifyContent: { xs: "space-between", sm: "flex-end" } }}>
          <Stat
            value={
              <Shimmer on={portfolio.assetsLoading} width="4.25rem" height="1.5rem">
                {formatUsd(portfolio.totals.totalUsd)}
              </Shimmer>
            }
            label="Total balance"
          />
          <Stat
            value={
              <Shimmer on={portfolio.positionsLoading} width="3.75rem" height="1.5rem">
                {formatUsd(portfolio.totals.positionsUsd)}
              </Shimmer>
            }
            label="Positions"
          />
          {own && address && (
            <Stat
              value={following.count ?? "–"}
              label="Following"
              onClick={() => {
                setFollowingOpen(true);
                void following.load();
              }}
            />
          )}
          <Tooltip title="Share portfolio" arrow placement="top" open={shareTip && !sharing} onOpen={() => setShareTip(true)} onClose={() => setShareTip(false)}>
            <ButtonBase
              onClick={() => {
                setShareTip(false);
                setSharing(true);
              }}
              aria-label="Share portfolio"
              sx={{
                height: "2.25rem",
                px: "0.875rem",
                gap: "0.375rem",
                borderRadius: "0.75rem",
                backgroundColor: "overlay.white08",
                border: (th) => `0.0625rem solid ${th.palette.overlay.white16}`,
                color: "common.black",
                fontSize: "0.875rem",
                fontWeight: 500,
                transition: "background-color 160ms ease, border-color 160ms ease",
                "&:hover": {
                  backgroundColor: "overlay.white16",
                  borderColor: "overlay.white20",
                },
              }}
            >
              <IosShareRoundedIcon sx={{ fontSize: "1rem" }} />
              <Typography component="span" sx={{ fontSize: "0.875rem", fontWeight: 500, lineHeight: 1 }}>
                Share
              </Typography>
            </ButtonBase>
          </Tooltip>
          {canFollow && <FollowButton follow={follow} />}
        </Box>
      </Box>

      <Box sx={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: "1.25rem", flexWrap: "wrap", px: { xs: "0.5rem", sm: "1rem" } }}>
        {joined && <Meta>On Stellar since {joined}</Meta>}
        {info?.payments != null && <Meta>{info.payments.toLocaleString()} payments</Meta>}
        {info?.activity?.monthly && <Meta>Activity: {info.activity.monthly}</Meta>}
      </Box>


      {own && address && <EditProfileDialog address={address} open={editing} onClose={() => setEditing(false)} fallbackName={defaultWalletName(address)} />}
      {own && address && (
        <FollowingDialog
          open={followingOpen}
          onClose={() => setFollowingOpen(false)}
          count={following.count}
          people={following.people}
          loading={following.loading}
          error={following.error}
          busy={following.busy}
          onUnfollow={following.unfollow}
        />
      )}
      {sharing && address && (
        <SharePortfolioDialog address={address} name={name} avatar={profile.avatar} portfolio={portfolio} onClose={() => setSharing(false)} />
      )}
    </Box>
  );
}
