"use client";

import Dialog from "@mui/material/Dialog";
import SettingsView from "./SettingsView";

export default function SettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={false}
      sx={{ "& .MuiBackdrop-root": { backgroundColor: "rgba(0, 0, 0, 0.6)" } }}
      PaperProps={{
        sx: (theme) => ({
          width: "min(960px, 94vw)",
          maxWidth: "960px",
          borderRadius: "1.5rem",
          p: 0,
          m: "1rem",
          overflow: "hidden",
          backgroundColor: "transparent",
          backgroundImage: "none",
          border: `0.0625rem solid ${theme.palette.mode === "dark" ? "rgba(255, 255, 255, 0.10)" : theme.palette.border.main1000}`,
          boxShadow: "0 1.5rem 4rem rgba(0, 0, 0, 0.55)",
        }),
      }}
    >
      <SettingsView layout="modal" onClose={onClose} />
    </Dialog>
  );
}
