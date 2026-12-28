"use client";

// The Following modal on your own profile: one list of the wallets you follow, with their saved
// custom nickname, Seidar username, or Stellar address. Rows open that wallet's public profile;
// the edit button lets you assign a custom nickname; the Following pill unfollows.

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import { DialogCloseButton, MODAL } from "@/components/common/GlassDialog";
import { setFollowLabel, useFollowLabels } from "@/lib/followLabels";
import { shortAddress } from "@/lib/format";
import type { FollowPerson } from "@/lib/follows";
import { cleanProfileUsername } from "@/lib/walletName";
import ProfileAvatar from "@/components/common/ProfileAvatar";

const FollowingPaper = styled(Dialog)(({ theme }) => ({
  "& .MuiBackdrop-root": { backgroundColor: "rgba(0, 0, 0, 0.72)" },
  "& .MuiDialog-paper": {
    width: "min(94vw, 36rem)",
    maxWidth: "36rem",
    maxHeight: "min(85vh, 46rem)",
    padding: 0,
    display: "flex",
    flexDirection: "column",
    borderRadius: "24px",
    border: `0.0625rem solid ${MODAL.border}`,
    backgroundColor: MODAL.bg,
    backgroundImage: "none",
    boxShadow: `0 1rem 3rem ${theme.palette.shadow.heavy}`,
    color: theme.palette.common.black,
    overflow: "hidden",
  },
}));

const Empty = ({ text }: { text: string }) => (
  <Box sx={{ py: "3rem", px: "2rem", textAlign: "center" }}>
    <Typography sx={{ color: MODAL.muted, fontSize: "0.9375rem" }}>{text}</Typography>
  </Box>
);

function PersonRow({
  person,
  customLabel,
  busy,
  onOpen,
  onUnfollow,
}: {
  person: FollowPerson;
  customLabel?: string;
  busy: boolean;
  onOpen: () => void;
  onUnfollow: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const shortAddr = shortAddress(person.address, 4, 4);
  const profileName = cleanProfileUsername(person.address, person.username);
  const name = customLabel || profileName || shortAddr;
  const hasNamedTitle = Boolean(customLabel || profileName);

  const startEdit = () => {
    setDraft(customLabel ?? profileName ?? "");
    setEditing(true);
  };

  const commitEdit = () => {
    setFollowLabel(person.address, draft);
    setEditing(false);
  };

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: "0.25rem",
        borderRadius: "0.875rem",
        "&:hover": { backgroundColor: MODAL.inset },
      }}
    >
      {editing ? (
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            gap: "0.625rem",
            p: "0.625rem 0.75rem",
          }}
        >
          <ProfileAvatar address={person.address} src={person.avatar} size="2.75rem" />
          <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.15rem" }}>
            <InputBase
              autoFocus
              value={draft}
              placeholder={profileName ?? shortAddr}
              onChange={(e) => setDraft(e.target.value.slice(0, 32))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitEdit();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setEditing(false);
                }
              }}
              inputProps={{ "aria-label": "Custom wallet name", maxLength: 32 }}
              sx={{
                fontSize: "0.9375rem",
                fontWeight: 600,
                color: "common.black",
                px: "0.5rem",
                py: "0.2rem",
                borderRadius: "0.5rem",
                backgroundColor: "rgba(255, 255, 255, 0.06)",
                border: "1px solid rgba(255, 255, 255, 0.16)",
                "& input": { p: 0 },
              }}
            />
            <Typography noWrap sx={{ fontSize: "0.75rem", color: MODAL.muted, pl: "0.25rem" }}>
              {shortAddr} · Leave blank to reset
            </Typography>
          </Box>
          <Tooltip title="Save name" arrow>
            <IconButton
              size="small"
              onClick={commitEdit}
              aria-label="Save wallet name"
              sx={{ color: "#37AE7F", "&:hover": { backgroundColor: "rgba(55, 174, 127, 0.12)" } }}
            >
              <CheckRoundedIcon sx={{ fontSize: "1.125rem" }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Cancel" arrow>
            <IconButton
              size="small"
              onClick={() => setEditing(false)}
              aria-label="Cancel rename"
              sx={{ mr: "0.25rem", color: MODAL.muted, "&:hover": { color: "common.black", backgroundColor: "overlay.white08" } }}
            >
              <CloseRoundedIcon sx={{ fontSize: "1.0625rem" }} />
            </IconButton>
          </Tooltip>
        </Box>
      ) : (
        <>
          <ButtonBase
            onClick={onOpen}
            aria-label={`Open ${name}'s profile`}
            sx={{
              flex: 1,
              minWidth: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-start",
              gap: "0.75rem",
              p: "0.75rem",
              borderRadius: "0.875rem",
              textAlign: "left",
            }}
          >
            <ProfileAvatar address={person.address} src={person.avatar} size="2.75rem" />
            <Box sx={{ minWidth: 0 }}>
              <Typography noWrap sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>
                {name}
              </Typography>
              {hasNamedTitle && (
                <Typography noWrap sx={{ fontSize: "0.8125rem", color: MODAL.muted }}>
                  {shortAddr}
                </Typography>
              )}
            </Box>
          </ButtonBase>

          <Tooltip title="Rename wallet" arrow>
            <IconButton
              size="small"
              onClick={startEdit}
              aria-label={`Rename ${name}`}
              sx={{
                flexShrink: 0,
                width: "2rem",
                height: "2rem",
                color: MODAL.muted,
                borderRadius: "0.625rem",
                "&:hover": { color: "common.black", backgroundColor: "overlay.white08" },
              }}
            >
              <EditOutlinedIcon sx={{ fontSize: "1rem" }} />
            </IconButton>
          </Tooltip>

          <Tooltip title="Unfollow" arrow>
            <span>
              <ButtonBase
                disabled={busy}
                onClick={onUnfollow}
                aria-label={`Unfollow ${name}`}
                sx={(th) => ({
                  mr: "0.75rem",
                  flexShrink: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.375rem",
                  height: "2rem",
                  borderRadius: "0.625rem",
                  px: "0.875rem",
                  fontSize: "0.8125rem",
                  fontWeight: 600,
                  color: "common.black",
                  backgroundColor: "transparent",
                  border: `0.0625rem solid ${th.palette.overlay.white16}`,
                  boxShadow: "none",
                  transition: "background-color 160ms ease, border-color 160ms ease, opacity 160ms ease",
                  "&:hover": {
                    backgroundColor: "overlay.white08",
                    borderColor: "overlay.white20",
                  },
                  "&.Mui-disabled": { opacity: 0.5 },
                })}
              >
                <CheckRoundedIcon sx={{ fontSize: "1rem" }} />
                Following
              </ButtonBase>
            </span>
          </Tooltip>
        </>
      )}
    </Box>
  );
}

export default function FollowingDialog({
  open,
  onClose,
  count,
  people,
  loading,
  error,
  busy,
  onUnfollow,
}: {
  open: boolean;
  onClose: () => void;
  count: number | null;
  people: FollowPerson[] | null;
  loading: boolean;
  error: string | null;
  busy: string | null;
  onUnfollow: (person: FollowPerson) => void;
}) {
  const router = useRouter();
  const labels = useFollowLabels();

  const openProfile = (address: string) => {
    onClose();
    router.push(`/profile?address=${address}`);
  };

  return (
    <FollowingPaper open={open} onClose={onClose} maxWidth={false}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "1rem",
          px: "1.5rem",
          borderBottom: `0.0625rem solid ${MODAL.border}`,
        }}
      >
        <Box sx={{ display: "flex", flex: 1, minWidth: 0, pt: "1.25rem" }}>
          <Box
            sx={{
              pb: "0.875rem",
              mb: "-0.0625rem",
              borderBottom: (th) => `0.125rem solid ${th.palette.primary.main}`,
            }}
          >
            <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black", whiteSpace: "nowrap" }}>
              Following{count != null ? ` (${count})` : ""}
            </Typography>
          </Box>
        </Box>
        <DialogCloseButton onClick={onClose} aria-label="Close following" sx={{ flexShrink: 0 }} />
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", px: "0.75rem", py: "0.75rem" }}>
        {loading && !people ? (
          <Box sx={{ display: "grid", placeItems: "center", py: "3rem" }}>
            <CircularProgress size={24} />
          </Box>
        ) : error ? (
          <Empty text={error} />
        ) : people && people.length > 0 ? (
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.125rem" }}>
            {people.map((person) => (
              <PersonRow
                key={person.address}
                person={person}
                customLabel={labels[person.address]}
                busy={busy === person.address}
                onOpen={() => openProfile(person.address)}
                onUnfollow={() => onUnfollow(person)}
              />
            ))}
          </Box>
        ) : (
          <Empty text="You're not following anyone yet." />
        )}
      </Box>
    </FollowingPaper>
  );
}
