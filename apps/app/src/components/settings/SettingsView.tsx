"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import InputBase from "@mui/material/InputBase";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import AddPhotoAlternateOutlinedIcon from "@mui/icons-material/AddPhotoAlternateOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import PersonOutlineRoundedIcon from "@mui/icons-material/PersonOutlineRounded";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import UnfoldMoreRoundedIcon from "@mui/icons-material/UnfoldMoreRounded";
import { useAlerts } from "@/components/common/Alerts";
import ConnectWalletButton from "@/components/common/ConnectWalletButton";
import ProfileAvatar from "@/components/common/ProfileAvatar";
import { checkUsername, imageToAvatar, NAME_MAX, nameProblem, useProfile } from "@/lib/profile";
import { useAppPreferences, type AppLanguage, type DisplayCurrency, type NumberFormatMode } from "@/lib/preferences";
import { defaultWalletName } from "@/lib/walletName";
import { useWallet } from "@/wallet/WalletContext";

export type SettingsTabId = "general" | "profile";

type CheckState = { state: "idle" | "checking" | "ok" | "taken" | "invalid" | "offline"; text?: string };

const CURRENCY_OPTIONS: { value: DisplayCurrency; label: string }[] = [
  { value: "USD", label: "USD" },
  { value: "EUR", label: "EUR" },
  { value: "GBP", label: "GBP" },
  { value: "NGN", label: "NGN" },
  { value: "CAD", label: "CAD" },
  { value: "JPY", label: "JPY" },
];

const LANGUAGE_OPTIONS: { value: AppLanguage; label: string }[] = [
  { value: "en-US", label: "US English" },
  { value: "en-GB", label: "UK English" },
];

const NUMBER_FORMAT_OPTIONS: { value: NumberFormatMode; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "compact", label: "Compact" },
  { value: "standard", label: "Standard" },
];

function PillSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const currentLabel = options.find((o) => o.value === value)?.label ?? value;

  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-label={ariaLabel}
        sx={{
          height: "38px",
          px: "16px",
          gap: "6px",
          borderRadius: "999rem",
          backgroundColor: dark ? "#22201C" : theme.palette.grey[800],
          border: `0.0625rem solid ${dark ? "#333333" : theme.palette.border.main1000}`,
          color: dark ? "#F1F1F1" : theme.palette.common.black,
          fontSize: "14.5px",
          fontWeight: 500,
          flexShrink: 0,
          transition: "background-color 0.15s ease",
          "&:hover": { backgroundColor: dark ? "#303030" : theme.palette.grey[300] },
        }}
      >
        <span>{currentLabel}</span>
        <UnfoldMoreRoundedIcon sx={{ fontSize: "17px", color: dark ? "#9E9E9E" : theme.palette.grey[600] }} />
      </ButtonBase>

      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            elevation: 0,
            sx: {
              mt: "0.375rem",
              minWidth: "9.5rem",
              borderRadius: "0.875rem",
              backgroundColor: dark ? "#191815" : theme.palette.surfaceBg.section,
              backgroundImage: "none",
              border: `0.0625rem solid ${dark ? "#323232" : theme.palette.border.main1000}`,
              boxShadow: `0 0.75rem 2rem ${theme.palette.shadow.heavy}`,
            },
          },
          list: { sx: { p: "0.375rem" } },
        }}
      >
        {options.map((opt) => (
          <MenuItem
            key={opt.value}
            selected={opt.value === value}
            onClick={() => {
              onChange(opt.value);
              setAnchor(null);
            }}
            sx={{
              borderRadius: "0.5rem",
              fontSize: "14.5px",
              minHeight: "36px",
              justifyContent: "space-between",
              gap: "0.75rem",
            }}
          >
            <span>{opt.label}</span>
            {opt.value === value && <CheckRoundedIcon sx={{ fontSize: "17px", color: "#01BA64" }} />}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

function GeneralPane() {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const { prefs, setPref } = useAppPreferences();

  const cardBg = dark ? "#11100E" : theme.palette.surfaceBg.section;
  const cardBorder = dark ? "#282828" : theme.palette.border.main1000;
  const dividerColor = dark ? "#252525" : theme.palette.border.main1000;
  const muted = dark ? "#9E9E9E" : theme.palette.grey[600];

  const rowSx = {
    display: "flex",
    alignItems: { xs: "flex-start", sm: "center" },
    justifyContent: "space-between",
    flexDirection: { xs: "column", sm: "row" },
    gap: "16px",
    px: "22px",
    py: "20px",
  } as const;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <Box>
        <Typography sx={{ fontSize: "22px", fontWeight: 600, color: "common.black", lineHeight: 1.25 }}>General</Typography>
        <Typography sx={{ mt: "4px", fontSize: "14.5px", color: muted }}>
          Display currency, language, and number formatting.
        </Typography>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <Box>
          <Typography sx={{ fontSize: "17.5px", fontWeight: 600, color: "common.black" }}>Display and formatting</Typography>
          <Typography sx={{ mt: "4px", fontSize: "14.5px", color: muted }}>
            Control how Seidar looks and how values and numbers are shown.
          </Typography>
        </Box>

        <Box
          sx={{
            borderRadius: "14px",
            backgroundColor: cardBg,
            border: `0.0625rem solid ${cardBorder}`,
            overflow: "hidden",
          }}
        >
          <Box sx={{ ...rowSx, borderBottom: `0.0625rem solid ${dividerColor}` }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontSize: "16px", fontWeight: 600, color: "common.black", lineHeight: 1.3 }}>Display currency</Typography>
              <Typography sx={{ mt: "4px", fontSize: "14px", color: muted, lineHeight: 1.4 }}>
                Convert values shown across the app into your preferred currency.
              </Typography>
            </Box>
            <PillSelect
              ariaLabel="Display currency"
              value={prefs.currency}
              options={CURRENCY_OPTIONS}
              onChange={(v) => setPref("currency", v)}
            />
          </Box>

          <Box sx={{ ...rowSx, borderBottom: `0.0625rem solid ${dividerColor}` }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontSize: "16px", fontWeight: 600, color: "common.black", lineHeight: 1.3 }}>Language</Typography>
              <Typography sx={{ mt: "4px", fontSize: "14px", color: muted, lineHeight: 1.4 }}>
                Choose the language used for navigation and settings.
              </Typography>
            </Box>
            <PillSelect
              ariaLabel="Language"
              value={prefs.language}
              options={LANGUAGE_OPTIONS}
              onChange={(v) => setPref("language", v)}
            />
          </Box>

          <Box sx={rowSx}>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontSize: "16px", fontWeight: 600, color: "common.black", lineHeight: 1.3 }}>Number format</Typography>
              <Typography sx={{ mt: "4px", fontSize: "14px", color: muted, lineHeight: 1.4 }}>
                Choose how numbers and compact values are formatted.
              </Typography>
            </Box>
            <PillSelect
              ariaLabel="Number format"
              value={prefs.numberFormat}
              options={NUMBER_FORMAT_OPTIONS}
              onChange={(v) => setPref("numberFormat", v)}
            />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

function ProfilePane() {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const { successAlert } = useAlerts();
  const { activeWallet, signedIn, wallets } = useWallet();
  const address = activeWallet && signedIn ? activeWallet.address : null;
  const walletId =
    (address && wallets.find((w) => w.address === address)?.walletId) || activeWallet?.walletId || "watch";
  const { profile, save } = useProfile(address);

  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [check, setCheck] = useState<CheckState>({ state: "idle" });
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setName(profile.name ?? "");
    setAvatar(profile.avatar);
    setErr(null);
    setCheck({ state: "idle" });
  }, [address, profile.name, profile.avatar]);

  useEffect(() => {
    if (!address) return;
    const trimmed = name.trim();
    const savedName = (profile.name ?? "").trim();
    if (!trimmed || trimmed.toLowerCase() === savedName.toLowerCase()) {
      setCheck({ state: "idle" });
      return;
    }
    const problem = nameProblem(trimmed);
    if (problem) {
      setCheck({ state: "invalid", text: problem });
      return;
    }
    setCheck({ state: "checking" });
    let live = true;
    const timer = setTimeout(async () => {
      const r = await checkUsername(trimmed, address);
      if (!live) return;
      setCheck(
        r == null
          ? { state: "offline", text: "Couldn't check right now" }
          : r.available
            ? { state: "ok", text: "✓ Available" }
            : { state: "taken", text: r.reason ?? "That username is taken" },
      );
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [name, address, profile.name]);

  const muted = dark ? "#9E9E9E" : theme.palette.grey[600];

  const onPickAvatar = async (file: File | undefined) => {
    if (!file) return;
    try {
      const next = await imageToAvatar(file);
      setAvatar(next);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't read the image");
    }
  };

  if (!address) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: "24px" }}>
        <Box>
          <Typography sx={{ fontSize: "22px", fontWeight: 600, color: "common.black", lineHeight: 1.25 }}>Profile</Typography>
          <Typography sx={{ mt: "4px", fontSize: "14.5px", color: muted }}>
            Photo and username.
          </Typography>
        </Box>
        <Box
          sx={{
            p: "24px",
            borderRadius: "14px",
            backgroundColor: dark ? "#11100E" : theme.palette.surfaceBg.section,
            border: `0.0625rem solid ${dark ? "#282828" : theme.palette.border.main1000}`,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: "16px",
          }}
        >
          <Typography sx={{ fontSize: "15px", color: muted }}>
            Connect a wallet to set your Seidar username and profile picture.
          </Typography>
          <ConnectWalletButton />
        </Box>
      </Box>
    );
  }

  const trimmed = name.trim();
  const savedName = (profile.name ?? "").trim();
  const nameChanged = trimmed !== savedName;
  const avatarChanged = (avatar ?? undefined) !== (profile.avatar ?? undefined);
  const dirty = nameChanged || avatarChanged;
  const invalid = check.state === "invalid" || check.state === "taken" || check.state === "checking";
  const canSave = dirty && !invalid && !saving;

  const helper =
    check.state === "idle" || !trimmed
      ? { color: muted, text: `Use 3–${NAME_MAX} letters, numbers, underscores, or periods.` }
      : check.state === "checking"
        ? { color: muted, text: "Checking availability…" }
        : check.state === "ok"
          ? { color: "#01BA64", text: check.text ?? "✓ Available" }
          : { color: check.state === "offline" ? muted : "#FF5A5F", text: check.text ?? "" };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setErr(null);
    try {
      await save({ name: trimmed, avatar }, walletId);
      successAlert({ message: "Profile saved" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save your profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "26px" }}>
      <Box>
        <Typography sx={{ fontSize: "22px", fontWeight: 600, color: "common.black", lineHeight: 1.25 }}>Profile</Typography>
        <Typography sx={{ mt: "4px", fontSize: "14.5px", color: muted }}>
          Photo and username.
        </Typography>
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", gap: "20px" }}>
        <ButtonBase
          onClick={() => fileRef.current?.click()}
          aria-label="Change profile picture"
          sx={{
            position: "relative",
            width: "84px",
            height: "84px",
            borderRadius: "50%",
            overflow: "hidden",
            flexShrink: 0,
            "&:hover .upload-overlay": { backgroundColor: "rgba(0,0,0,0.58)" },
          }}
        >
          <ProfileAvatar address={address} src={avatar} size="84px" />
          <Box
            className="upload-overlay"
            sx={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              backgroundColor: "rgba(0,0,0,0.38)",
              transition: "background-color 0.16s ease",
            }}
          >
            <AddPhotoAlternateOutlinedIcon sx={{ color: "#FFFFFF", fontSize: "24px" }} />
          </Box>
        </ButtonBase>

        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "6px" }}>
          <ButtonBase
            onClick={() => fileRef.current?.click()}
            sx={{
              fontSize: "19px",
              fontWeight: 600,
              color: "common.black",
              borderRadius: "0.5rem",
              "&:hover": { opacity: 0.85 },
            }}
          >
            Profile picture
          </ButtonBase>
          <Box sx={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <ButtonBase
              onClick={() => fileRef.current?.click()}
              sx={{ fontSize: "14px", color: muted, "&:hover": { color: "common.black" } }}
            >
              Upload photo
            </ButtonBase>
            {avatar && (
              <ButtonBase
                onClick={() => setAvatar(undefined)}
                sx={{ fontSize: "14px", color: muted, "&:hover": { color: "common.black" } }}
              >
                Use default
              </ButtonBase>
            )}
          </Box>
        </Box>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void onPickAvatar(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <Typography sx={{ fontSize: "16px", fontWeight: 600, color: "common.black" }}>Username</Typography>
        <InputBase
          value={name}
          onChange={(e) => setName(e.target.value.replace(/\s/g, "").slice(0, NAME_MAX))}
          placeholder={defaultWalletName(address).replace(/\s/g, "_").slice(0, NAME_MAX)}
          fullWidth
          endAdornment={check.state === "checking" ? <CircularProgress size={16} sx={{ color: muted }} /> : null}
          inputProps={{ maxLength: NAME_MAX, "aria-label": "Username", autoCapitalize: "off", spellCheck: false }}
          sx={{
            height: "48px",
            px: "16px",
            borderRadius: "12px",
            backgroundColor: dark ? "#171717" : theme.palette.surfaceBg.softInset,
            border: `0.0625rem solid ${
              check.state === "invalid" || check.state === "taken"
                ? "#FF5A5F"
                : check.state === "ok"
                  ? "#01BA64"
                  : dark
                    ? "#292929"
                    : theme.palette.border.main1000
            }`,
            fontSize: "15.5px",
            color: "common.black",
          }}
        />
        <Typography sx={{ fontSize: "13.5px", color: helper.color }}>{helper.text}</Typography>
        {err && <Typography sx={{ fontSize: "13.5px", color: "#FF5A5F" }}>{err}</Typography>}
        <Box sx={{ pt: "4px" }}>
          <ButtonBase
            disabled={!canSave}
            onClick={() => void handleSave()}
            sx={{
              height: "40px",
              px: "20px",
              borderRadius: "999rem",
              fontSize: "14.5px",
              fontWeight: 600,
              backgroundColor: canSave
                ? dark
                  ? "#E5E5E5"
                  : theme.palette.common.black
                : dark
                  ? "#737373"
                  : theme.palette.grey[300],
              color: dark ? "#171717" : theme.palette.common.white,
              opacity: canSave ? 1 : 0.72,
              cursor: canSave ? "pointer" : "default",
              transition: "background-color 0.15s ease, opacity 0.15s ease",
              "&:hover": canSave ? { opacity: 0.9 } : undefined,
            }}
          >
            {saving ? "Saving…" : avatarChanged && !nameChanged ? "Save profile" : "Save username"}
          </ButtonBase>
        </Box>
      </Box>
    </Box>
  );
}

const SETTINGS_TABS: { id: SettingsTabId; label: string; Icon: typeof SettingsOutlinedIcon }[] = [
  { id: "general", label: "General", Icon: SettingsOutlinedIcon },
  { id: "profile", label: "Profile", Icon: PersonOutlineRoundedIcon },
];

export default function SettingsView({
  layout,
  onClose,
}: {
  layout: "modal" | "page";
  onClose?: () => void;
}) {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const [tab, setTab] = useState<SettingsTabId>("general");

  const railBg = dark ? "#11100E" : theme.palette.surfaceBg.section;
  const paneBg = dark ? "#191815" : theme.palette.surfaceBg.main;
  const railBorder = dark ? "rgba(255, 255, 255, 0.08)" : theme.palette.border.main1000;
  const muted = dark ? "#9E9E9E" : theme.palette.grey[600];

  if (layout === "page") {
    return (
      <Box sx={{ minHeight: "100vh", pt: "0.5rem" }}>
        <Box
          sx={{
            borderRadius: "1.5rem",
            backgroundColor: dark ? "#11100E" : theme.palette.surfaceBg.section,
            border: `0.0625rem solid ${railBorder}`,
            overflow: "hidden",
            display: "flex",
            flexDirection: { xs: "column", md: "row" },
            minHeight: { md: "490px" },
          }}
        >
          <Box
            sx={{
              width: { xs: "100%", md: "232px" },
              flexShrink: 0,
              backgroundColor: railBg,
              borderRight: { md: `0.0625rem solid ${railBorder}` },
              borderBottom: { xs: `0.0625rem solid ${railBorder}`, md: 0 },
              p: { xs: "20px 16px 16px", md: "26px 16px" },
              display: "flex",
              flexDirection: "column",
              gap: "20px",
            }}
          >
            <Box sx={{ px: "6px" }}>
              <Typography sx={{ fontSize: "20px", fontWeight: 600, color: "common.black", lineHeight: 1.25 }}>Settings</Typography>
              <Typography sx={{ mt: "4px", fontSize: "13px", color: muted }}>Account and app preferences</Typography>
            </Box>

            <Box
              sx={{
                display: "flex",
                flexDirection: { xs: "row", md: "column" },
                gap: { xs: "8px", md: "4px" },
              }}
            >
              {SETTINGS_TABS.map(({ id, label, Icon }) => {
                const active = tab === id;
                return (
                  <ButtonBase
                    key={id}
                    onClick={() => setTab(id)}
                    sx={{
                      position: "relative",
                      flex: { xs: 1, md: "0 0 auto" },
                      justifyContent: { xs: "center", md: "flex-start" },
                      gap: "12px",
                      height: "44px",
                      px: "14px",
                      borderRadius: "10px",
                      backgroundColor: active ? (dark ? "#292929" : theme.palette.overlay.white05Solid) : "transparent",
                      color: active ? "common.black" : muted,
                      fontSize: "16px",
                      fontWeight: active ? 600 : 500,
                      transition: "background-color 0.15s ease, color 0.15s ease",
                      "&:hover": { color: "common.black", backgroundColor: dark ? "#242424" : theme.palette.overlay.black06 },
                    }}
                  >
                    {active && (
                      <Box
                        sx={{
                          display: { xs: "none", md: "block" },
                          position: "absolute",
                          left: 0,
                          top: "50%",
                          transform: "translateY(-50%)",
                          width: "3px",
                          height: "22px",
                          borderRadius: "999rem",
                          backgroundColor: "#01BA64",
                        }}
                      />
                    )}
                    <Icon sx={{ fontSize: "19px" }} />
                    <span>{label}</span>
                  </ButtonBase>
                );
              })}
            </Box>
          </Box>

          <Box sx={{ flex: 1, minWidth: 0, backgroundColor: paneBg, p: { xs: "20px 16px 28px", md: "26px 34px" } }}>
            {tab === "general" ? <GeneralPane /> : <ProfilePane />}
          </Box>
        </Box>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        display: "flex",
        width: "100%",
        height: "min(490px, 84vh)",
        overflow: "hidden",
        backgroundColor: paneBg,
      }}
    >
      <Box
        sx={{
          width: "232px",
          flexShrink: 0,
          backgroundColor: railBg,
          borderRight: `0.0625rem solid ${railBorder}`,
          p: "26px 16px",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Box sx={{ px: "6px" }}>
          <Typography sx={{ fontSize: "20px", fontWeight: 600, color: "common.black", lineHeight: 1.25 }}>Settings</Typography>
          <Typography sx={{ mt: "4px", fontSize: "13px", color: muted }}>Account and app preferences</Typography>
        </Box>

        <Box sx={{ mt: "22px", display: "flex", flexDirection: "column", gap: "4px" }}>
          {SETTINGS_TABS.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <ButtonBase
                key={id}
                onClick={() => setTab(id)}
                sx={{
                  position: "relative",
                  justifyContent: "flex-start",
                  gap: "12px",
                  height: "44px",
                  px: "14px",
                  borderRadius: "10px",
                  backgroundColor: active ? (dark ? "#292929" : theme.palette.grey[800]) : "transparent",
                  color: active ? "common.black" : muted,
                  fontSize: "16px",
                  fontWeight: active ? 600 : 500,
                  transition: "background-color 0.15s ease, color 0.15s ease",
                  "&:hover": { color: "common.black", backgroundColor: dark ? "#242424" : theme.palette.grey[100] },
                }}
              >
                {active && (
                  <Box
                    sx={{
                      position: "absolute",
                      left: 0,
                      top: "50%",
                      transform: "translateY(-50%)",
                      width: "3px",
                      height: "22px",
                      borderRadius: "999rem",
                      backgroundColor: "#01BA64",
                    }}
                  />
                )}
                <Icon sx={{ fontSize: "19px" }} />
                <span>{label}</span>
              </ButtonBase>
            );
          })}
        </Box>
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, backgroundColor: paneBg, position: "relative", overflowY: "auto", p: "26px 34px" }}>
        {onClose && (
          <ButtonBase
            onClick={onClose}
            aria-label="Close settings"
            sx={{
              position: "absolute",
              top: "20px",
              right: "20px",
              width: "34px",
              height: "34px",
              borderRadius: "50%",
              backgroundColor: dark ? "#2B2B2B" : theme.palette.grey[800],
              color: muted,
              transition: "background-color 0.15s ease, color 0.15s ease",
              "&:hover": { backgroundColor: dark ? "#363636" : theme.palette.grey[300], color: "common.black" },
            }}
          >
            <CloseRoundedIcon sx={{ fontSize: "17px" }} />
          </ButtonBase>
        )}
        <Box sx={{ pr: onClose ? "42px" : 0 }}>{tab === "general" ? <GeneralPane /> : <ProfilePane />}</Box>
      </Box>
    </Box>
  );
}
