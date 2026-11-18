"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import { alpha } from "@mui/material/styles";
import NotificationsActiveRoundedIcon from "@mui/icons-material/NotificationsActiveRounded";
import NotificationsNoneOutlinedIcon from "@mui/icons-material/NotificationsNoneOutlined";
import type { FollowState } from "@/lib/follows";

export default function FollowButton({ follow }: { follow: FollowState }) {
  if (!follow.isFollowing) {
    return (
      <ButtonBase
        disabled={follow.busy}
        onClick={() => void follow.toggle()}
        sx={{
          height: "2.25rem",
          px: "1.125rem",
          borderRadius: "0.625rem",
          fontSize: "0.875rem",
          fontWeight: 700,
          backgroundColor: "sidebar.primary",
          color: "sidebar.white",
          boxShadow: "none",
          transition: "background-color 160ms ease, opacity 160ms ease",
          "&:hover": {
            backgroundColor: "#295BE0",
          },
          "&.Mui-disabled": { opacity: 0.6 },
        }}
      >
        {follow.busy ? "…" : "Follow"}
      </ButtonBase>
    );
  }

  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
      <ButtonBase
        disabled={follow.busy}
        onClick={() => void follow.toggle()}
        sx={(th) => ({
          height: "2.25rem",
          px: "1.125rem",
          borderRadius: "0.625rem",
          fontSize: "0.875rem",
          fontWeight: 700,
          color: "common.black",
          backgroundColor: "transparent",
          border: `0.0625rem solid ${th.palette.overlay.white16}`,
          boxShadow: "none",
          transition: "background-color 160ms ease, border-color 160ms ease, opacity 160ms ease",
          "&:hover": {
            backgroundColor: "overlay.white08",
            borderColor: "overlay.white20",
          },
          "&.Mui-disabled": { opacity: 0.6 },
        })}
      >
        {follow.busy ? "…" : "Following"}
      </ButtonBase>
      <Tooltip arrow placement="top" title={follow.notify ? "Trade alerts on — click to turn off" : "Alert me when this wallet makes a trade"}>
        <span>
          <IconButton
            aria-label={follow.notify ? "Disable trade alerts" : "Enable trade alerts"}
            aria-pressed={follow.notify}
            disabled={follow.notifyBusy}
            onClick={() => void follow.toggleNotify()}
            sx={(th) => ({
              width: "2.25rem",
              height: "2.25rem",
              borderRadius: "0.625rem",
              boxShadow: "none",
              backgroundColor: follow.notify ? alpha(th.palette.primary.main, 0.16) : "transparent",
              border: `0.0625rem solid ${follow.notify ? th.palette.primary.main : th.palette.overlay.white16}`,
              color: follow.notify ? "primary.main" : "common.black",
              "&:hover": {
                backgroundColor: follow.notify ? alpha(th.palette.primary.main, 0.24) : th.palette.overlay.white08,
              },
            })}
          >
            {follow.notify ? (
              <NotificationsActiveRoundedIcon sx={{ fontSize: "1.0625rem" }} />
            ) : (
              <NotificationsNoneOutlinedIcon sx={{ fontSize: "1.0625rem" }} />
            )}
          </IconButton>
        </span>
      </Tooltip>
    </Box>
  );
}
