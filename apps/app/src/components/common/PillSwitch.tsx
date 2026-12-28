"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";

/** Sleek pill switch matching the Lending "Use as collateral" toggle. */
export default function PillSwitch({
  checked,
  onChange,
  disabled = false,
  id,
  ariaLabel,
  activeColor = "#37AE7F",
  activeBorder = "rgba(55, 174, 127, 0.75)",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
  ariaLabel: string;
  activeColor?: string;
  activeBorder?: string;
}) {
  return (
    <ButtonBase
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      disableRipple
      sx={{
        width: "42px",
        height: "24px",
        borderRadius: "9999px",
        p: "2px",
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "flex-start",
        backgroundColor: (t) =>
          checked
            ? activeColor
            : t.palette.mode === "dark"
              ? "rgba(255, 255, 255, 0.10)"
              : "rgba(15, 23, 42, 0.14)",
        border: (t) =>
          checked
            ? `1px solid ${activeBorder}`
            : `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.16)"}`,
        transition: "background-color 180ms ease, border-color 180ms ease",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
        "&:focus-visible": {
          outline: `2px solid ${activeColor}`,
          outlineOffset: "2px",
        },
      }}
    >
      <Box
        component="span"
        sx={{
          width: "18px",
          height: "18px",
          borderRadius: "50%",
          backgroundColor: "#FFFFFF",
          boxShadow: "0 1px 3px rgba(0, 0, 0, 0.35)",
          transform: checked ? "translateX(18px)" : "translateX(0px)",
          transition: "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)",
          display: "block",
        }}
      />
    </ButtonBase>
  );
}
