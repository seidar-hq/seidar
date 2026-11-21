"use client";

// The Following modal on your own profile: one list of the wallets you follow, with their saved
// name/picture (or the DiceBear default). Rows open that wallet's public profile; the Following
// pill beside a row unfollows. There is no Followers tab: public profiles don't show follow counts.

import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import { DialogCloseButton, MODAL } from "@/components/common/GlassDialog";
import { shortAddress } from "@/lib/format";
import { defaultWalletName } from "@/lib/walletName";
import type { FollowPerson } from "@/lib/follows";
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
    borderRadius: "1.5rem",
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
  busy,
  onOpen,
  onUnfollow,
}: {
  person: FollowPerson;
  busy: boolean;
  onOpen: () => void;
  onUnfollow: () => void;
}) {
  const name = person.username ?? defaultWalletName(person.address);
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
          <Typography noWrap sx={{ fontSize: "0.8125rem", color: MODAL.muted }}>
            {shortAddress(person.address, 4, 4)}
          </Typography>
        </Box>
      </ButtonBase>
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
