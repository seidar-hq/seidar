"use client";

// Shared building blocks for the Automations page (cards, fields, the safety-ratio bar, the
// enable footer and the transaction-steps runner). Same surfaces and type as Earn.

import { useCallback, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import type { TxStep } from "@/lib/tx";

export const Panel = styled(Box)(({ theme }) => ({
  backgroundColor: theme.palette.surfaceBg.section,
  border: `0.0625rem solid ${theme.palette.border.main1000}`,
  borderRadius: "0.875rem",
  padding: "1.25rem",
  display: "flex",
  flexDirection: "column",
  gap: "1rem",
  minWidth: 0,
}));

export const Inset = styled(Box)(({ theme }) => ({
  backgroundColor: theme.palette.surfaceBg.softInset,
  border: `0.0625rem solid ${theme.palette.surfaceBg.softInsetStrong}`,
  borderRadius: "0.875rem",
  padding: "0.875rem 1rem",
  display: "flex",
  flexDirection: "column",
  gap: "0.625rem",
  minWidth: 0,
}));

export function PanelTitle({ icon, title, subtitle, right }: { icon?: React.ReactNode; title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.75rem" }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: "0.625rem", minWidth: 0 }}>
        {icon && <Box sx={{ color: "primary.main", display: "flex", mt: "0.0625rem", "& svg": { fontSize: "1.25rem" } }}>{icon}</Box>}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle2" color="common.black">
            {title}
          </Typography>
          {subtitle && <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", mt: "0.25rem" }}>{subtitle}</Typography>}
        </Box>
      </Box>
      {right}
    </Box>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <Typography sx={{ fontSize: "0.75rem", fontWeight: 500, color: "grey.200", mb: "0.375rem" }}>{children}</Typography>;
}

const FieldBox = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  height: "2.75rem",
  padding: "0 0.875rem",
  borderRadius: "0.75rem",
  border: `0.0625rem solid ${theme.palette.overlay.white08}`,
  backgroundColor: theme.palette.overlay.white04,
}));

/** A numeric / text input with a label and an optional unit. */
export function Field({ label, value, onChange, suffix, placeholder, help }: { label: string; value: string; onChange: (v: string) => void; suffix?: string; placeholder?: string; help?: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Label>{label}</Label>
      <FieldBox>
        <InputBase
          value={value}
          placeholder={placeholder ?? "0"}
          onChange={(e) => {
            const v = e.target.value.replace(/,/g, ".");
            if (/^\d{0,12}(\.\d{0,9})?$/.test(v)) onChange(v);
          }}
          inputProps={{ inputMode: "decimal", "aria-label": label }}
          sx={{ flex: 1, minWidth: 0, fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}
        />
        {suffix && <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", flexShrink: 0 }}>{suffix}</Typography>}
      </FieldBox>
      {help && <Typography sx={{ fontSize: "0.6875rem", color: "grey.200", mt: "0.25rem" }}>{help}</Typography>}
    </Box>
  );
}

/** A labelled free-text input (addresses). */
export function TextInput({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Label>{label}</Label>
      <FieldBox>
        <InputBase
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value.trim().slice(0, 64))}
          inputProps={{ "aria-label": label, spellCheck: false }}
          sx={{ flex: 1, minWidth: 0, fontSize: "0.8125rem", fontFamily: "monospace", color: "common.black" }}
        />
      </FieldBox>
    </Box>
  );
}

/** A labelled dropdown. */
export function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Label>{label}</Label>
      <Select
        value={options.some((o) => o.value === value) ? value : ""}
        onChange={(e) => onChange(e.target.value as T)}
        size="small"
        fullWidth
        displayEmpty
        sx={{
          height: "2.75rem",
          borderRadius: "0.75rem",
          backgroundColor: "overlay.white04",
          fontSize: "0.875rem",
          fontWeight: 500,
          "& fieldset": { borderColor: "overlay.white08" },
        }}
      >
        {options.length === 0 && (
          <MenuItem value="" disabled>
            Nothing to pick yet
          </MenuItem>
        )}
        {options.map((o) => (
          <MenuItem key={o.value} value={o.value} sx={{ fontSize: "0.875rem" }}>
            {o.label}
          </MenuItem>
        ))}
      </Select>
    </Box>
  );
}

/** Two or three mutually exclusive options as a pill track. */
export function Segment<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; disabled?: string }[]; onChange: (v: T) => void }) {
  return (
    <Box sx={{ display: "flex", gap: "0.375rem", p: "0.3125rem", borderRadius: "999rem", backgroundColor: "surfaceBg.softInset", width: "fit-content", maxWidth: "100%", flexWrap: "wrap" }}>
      {options.map((o) => (
        <Tooltip key={o.value} title={o.disabled ?? ""} arrow disableHoverListener={!o.disabled}>
          <span>
            <ButtonBase
              disabled={!!o.disabled}
              onClick={() => onChange(o.value)}
              sx={{
                height: "2rem",
                px: "0.875rem",
                borderRadius: "999rem",
                fontSize: "0.8125rem",
                fontWeight: 500,
                color: value === o.value ? "sidebar.white" : "grey.200",
                backgroundColor: value === o.value ? "sidebar.primary" : "transparent",
                opacity: o.disabled ? 0.45 : 1,
              }}
            >
              {o.label}
            </ButtonBase>
          </span>
        </Tooltip>
      ))}
    </Box>
  );
}

export function Stat({ label, value, sub, color }: { label: string; value: React.ReactNode; sub?: React.ReactNode; color?: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{label}</Typography>
      <Typography sx={{ fontSize: "1rem", fontWeight: 600, color: color ?? "common.black", mt: "0.125rem" }} noWrap>
        {value}
      </Typography>
      {sub && <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>{sub}</Typography>}
    </Box>
  );
}

export function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: "1rem", fontSize: "0.8125rem" }}>
      <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>{label}</Typography>
      <Typography sx={{ fontSize: "0.8125rem", color: "common.black", fontWeight: 500, textAlign: "right" }}>{value}</Typography>
    </Box>
  );
}

/** Safety-ratio bar: liquidation at 100%, the strategy's marks and the current ratio. */
export function RatioBar({ current, marks }: { current: number | null; marks: { at: number; label: string; tone: "red" | "amber" | "green" | "blue" }[] }) {
  const lo = 0.9;
  const top = Math.max(2.5, ...marks.map((m) => m.at + 0.4), current != null && current < 99 ? Math.min(current, 6) * 1.1 : 0);
  const at = (v: number) => `${(Math.min(Math.max((v - lo) / (top - lo), 0), 1) * 100).toFixed(2)}%`;
  const tone = { red: "error.main", amber: "warning.main", green: "green.main", blue: "primary.main" } as const;
  return (
    <Box sx={{ position: "relative", height: "3.25rem", mt: "0.25rem" }}>
      <Box
        sx={{
          position: "absolute",
          left: 0,
          right: 0,
          top: "1.25rem",
          height: "0.375rem",
          borderRadius: "999rem",
          background: (t) =>
            `linear-gradient(90deg, ${t.palette.error.main} 0%, ${t.palette.error.main} ${at(1)}, ${t.palette.warning.main} ${at(1.2)}, ${t.palette.green.main} 70%)`,
          opacity: 0.85,
        }}
      />
      {[{ at: 1, label: "100%", tone: "red" as const }, ...marks].map((m) => (
        <Box key={`${m.label}-${m.at}`} sx={{ position: "absolute", left: at(m.at), top: 0, transform: "translateX(-50%)", textAlign: "center" }}>
          <Typography sx={{ fontSize: "0.625rem", color: tone[m.tone], whiteSpace: "nowrap", lineHeight: 1.2 }}>{m.label}</Typography>
          <Box sx={{ width: "0.125rem", height: "0.875rem", mx: "auto", mt: "0.0625rem", backgroundColor: tone[m.tone], borderRadius: "999rem" }} />
        </Box>
      ))}
      {current != null && (
        <Box sx={{ position: "absolute", left: at(current >= 99 ? top : current), top: "1.6rem", transform: "translateX(-50%)", textAlign: "center" }}>
          <Box sx={{ width: "0.625rem", height: "0.625rem", mx: "auto", borderRadius: "50%", backgroundColor: "common.black", border: (t) => `0.125rem solid ${t.palette.surfaceBg.section}` }} />
          <Typography sx={{ fontSize: "0.625rem", color: "common.black", whiteSpace: "nowrap" }}>now {current >= 99 ? "∞" : `${(current * 100).toFixed(0)}%`}</Typography>
        </Box>
      )}
    </Box>
  );
}

/** Notes + reason it can't be enabled + the Enable button. */
export function EnableBar({ problem, disabled, onClick, notes, label = "Enable", busy }: { problem: string | null; disabled: string | null; onClick: () => void; notes: string[]; label?: string; busy?: boolean }) {
  const why = disabled ?? problem;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      {notes.map((n) => (
        <Typography key={n} sx={{ fontSize: "0.75rem", color: "grey.200", lineHeight: 1.5 }}>
          {n}
        </Typography>
      ))}
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem", flexWrap: "wrap" }}>
        <Tooltip title={why ?? ""} arrow disableHoverListener={!why}>
          <span>
            <Button variant="solid" color="primary" onClick={onClick} disabled={!!why || busy} sx={{ height: "2.75rem", px: "1.75rem", borderRadius: "999rem" }}>
              {label}
            </Button>
          </span>
        </Tooltip>
        {why && <Typography sx={{ fontSize: "0.8125rem", color: disabled ? "grey.200" : "warning.main", flex: "1 1 14rem" }}>{why}</Typography>}
      </Box>
    </Box>
  );
}

/** TxDialog state for multi-transaction flows. */
export function useFlow(after?: () => void) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [steps, setSteps] = useState<TxStep[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (t: string, fn: (onSteps: (s: TxStep[]) => void) => Promise<unknown>) => {
      setTitle(t);
      setSteps([]);
      setError(null);
      setOpen(true);
      setBusy(true);
      try {
        await fn(setSteps);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
        after?.();
      }
    },
    [after],
  );
  return { open, title, steps, error, busy, run, close: () => setOpen(false) };
}
