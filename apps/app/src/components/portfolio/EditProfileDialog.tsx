"use client";

// Edit profile: a unique username and a profile picture for this wallet, saved to Seidar. The wallet
// signs in when it connects (a message, no transaction or fee); a save only asks if that was declined
// or has expired.

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import PhotoCameraOutlinedIcon from "@mui/icons-material/PhotoCameraOutlined";
import GlassDialog, { MODAL } from "@/components/common/GlassDialog";
import { NAME_MAX, checkUsername, imageToAvatar, nameProblem, useProfile } from "@/lib/profile";
import { useWallet } from "@/wallet/WalletContext";
import Avatar from "./Avatar";

/** The profile picture: the saved image, or the wallet's DiceBear default. */
export function ProfileAvatar({ address, size }: { address: string; size: string }) {
  const { profile } = useProfile(address);
  return <Avatar address={address} src={profile.avatar} size={size} />;
}

type Check = { state: "idle" | "checking" | "ok" | "taken" | "invalid" | "offline"; text?: string };

export default function EditProfileDialog({ address, open, onClose, fallbackName }: { address: string; open: boolean; onClose: () => void; fallbackName: string }) {
  const { profile, save } = useProfile(address);
  const { wallets, activeWallet } = useWallet();
  const walletId = wallets.find((w) => w.address === address)?.walletId ?? activeWallet?.walletId ?? "watch";
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<string | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<Check>({ state: "idle" });
  const file = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(profile.name ?? "");
    setAvatar(profile.avatar);
    setErr(null);
    setCheck({ state: "idle" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Availability: checked against Seidar a moment after typing stops.
  useEffect(() => {
    if (!open) return;
    const n = name.trim();
    if (!n || n.toLowerCase() === (profile.name ?? "").toLowerCase()) return setCheck({ state: "idle" });
    const problem = nameProblem(n);
    if (problem) return setCheck({ state: "invalid", text: problem });
    setCheck({ state: "checking" });
    let live = true;
    const t = setTimeout(async () => {
      const r = await checkUsername(n, address);
      if (!live) return;
      setCheck(r == null ? { state: "offline", text: "Couldn't check right now" } : r.available ? { state: "ok", text: "Available" } : { state: "taken", text: r.reason ?? "That username is taken" });
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [name, open, address, profile.name]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      setAvatar(await imageToAvatar(f));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't read the image");
    }
  };

  const blocked = check.state === "invalid" || check.state === "taken" || check.state === "checking" || saving;
  const hint =
    check.state === "idle" || !name.trim()
      ? { color: MODAL.muted, text: `${3}–${NAME_MAX} characters: letters, numbers, _ and . Leave empty to use the default wallet name.` }
      : check.state === "checking"
        ? { color: MODAL.muted, text: "Checking…" }
        : check.state === "ok"
          ? { color: "#01BA64", text: "✓ Available" }
          : { color: check.state === "offline" ? MODAL.muted : MODAL.danger, text: check.text ?? "" };

  return (
    <GlassDialog
      open={open}
      onClose={() => !saving && onClose()}
      title="Edit profile"
      subtitle="Your username and picture show on your Seidar profile."
      primaryLabel={saving ? "Saving…" : "Save"}
      primaryDisabled={blocked}
      onPrimary={async () => {
        setSaving(true);
        setErr(null);
        try {
          await save({ name: name.trim(), avatar }, walletId);
          onClose();
        } catch (e) {
          setErr(e instanceof Error ? e.message : "Couldn't save your profile.");
        } finally {
          setSaving(false);
        }
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: "1rem" }}>
        <ButtonBase onClick={() => file.current?.click()} sx={{ position: "relative", borderRadius: "50%", flexShrink: 0, "&:hover .cam": { opacity: 1 } }} aria-label="Change picture">
          <Avatar address={address} src={avatar} size="5rem" />
          <Box className="cam" sx={{ position: "absolute", inset: 0, borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "rgba(0,0,0,0.45)", opacity: 0, transition: "opacity 160ms ease" }}>
            <PhotoCameraOutlinedIcon sx={{ color: "#fff", fontSize: "1.5rem" }} />
          </Box>
        </ButtonBase>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <ButtonBase onClick={() => file.current?.click()} sx={{ px: "1rem", height: "2.25rem", borderRadius: "999rem", fontSize: "0.875rem", color: "common.black", backgroundColor: MODAL.inset, "&:hover": { backgroundColor: MODAL.insetHover } }}>
            Upload picture
          </ButtonBase>
          {avatar && (
            <ButtonBase onClick={() => setAvatar(undefined)} sx={{ px: "1rem", height: "2rem", borderRadius: "999rem", fontSize: "0.8125rem", color: MODAL.muted, "&:hover": { color: "common.black" } }}>
              Use default
            </ButtonBase>
          )}
        </Box>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0] ?? undefined)} />
      </Box>

      <Box>
        <Typography sx={{ fontSize: "0.8125rem", color: MODAL.muted, mb: "0.5rem" }}>Username</Typography>
        <InputBase
          value={name}
          onChange={(e) => setName(e.target.value.replace(/\s/g, "").slice(0, NAME_MAX))}
          placeholder={fallbackName.replace(/\s/g, "_").slice(0, NAME_MAX)}
          fullWidth
          endAdornment={check.state === "checking" ? <CircularProgress size={16} sx={{ color: MODAL.muted }} /> : null}
          inputProps={{ maxLength: NAME_MAX, "aria-label": "Username", autoCapitalize: "off", spellCheck: false }}
          sx={{
            height: "3rem",
            px: "1rem",
            borderRadius: "0.875rem",
            backgroundColor: MODAL.inset,
            border: `0.0625rem solid ${check.state === "invalid" || check.state === "taken" ? MODAL.danger : check.state === "ok" ? "#01BA64" : MODAL.border}`,
            fontSize: "1rem",
          }}
        />
        <Typography sx={{ fontSize: "0.75rem", color: hint.color, mt: "0.375rem" }}>{hint.text}</Typography>
      </Box>

      {err && <Typography sx={{ fontSize: "0.8125rem", color: MODAL.danger }}>{err}</Typography>}
    </GlassDialog>
  );
}
