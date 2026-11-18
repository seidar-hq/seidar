"use client";

// Share a portfolio: clean obsidian-glass card rendered on canvas (1080 × 1350 PNG), so what you
// preview is exactly what Save image and Copy image produce. Two cards: Portfolio and Top Holdings.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import SvgIcon from "@mui/material/SvgIcon";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import ImageRoundedIcon from "@mui/icons-material/ImageRounded";
import LinkRoundedIcon from "@mui/icons-material/LinkRounded";
import TelegramIcon from "@mui/icons-material/Telegram";
import { useAlerts } from "@/components/common/Alerts";
import { addressHues } from "@/components/discover/discoverData";
import { dicebearAvatar } from "@/lib/avatar";
import { shortAddress } from "@/lib/format";
import { instantIcon, resolveIcon } from "@/lib/tokens";
import type { Portfolio } from "@/portfolio/usePortfolio";
import { usePerformance24h, usePortfolioSeries, usePriceChanges } from "@/portfolio/useSeries";

type ShareTab = "portfolio" | "holdings";

const TABS: { id: ShareTab; label: string; badge: string }[] = [
  { id: "portfolio", label: "Portfolio", badge: "Portfolio" },
  { id: "holdings", label: "Top Holdings", badge: "Top Holdings" },
];

type Holding = {
  key: string;
  code: string;
  issuer: string | null;
  usd: number;
  pct: number;
  change: number | null;
};

type CardData = {
  address: string;
  name: string;
  badge: string;
  tab: ShareTab;
  totalUsd: number;
  delta: number;
  pct: number;
  series: { t: number; v: number }[];
  holdings: Holding[];
  hostLabel: string;
};

const W = 1080;
const H = 1350;
const PAD = 64;

const C = {
  bgTop: "#14161A",
  bgBottom: "#0C0D10",
  surface: "rgba(255,255,255,0.032)",
  surfaceBorder: "rgba(255,255,255,0.08)",
  text: "#FFFFFF",
  sub: "#C7CBD4",
  muted: "#8B909A",
  line: "rgba(255,255,255,0.08)",
  green: "#01BA64",
  red: "#FF3B3F",
  allocPalette: ["#E5E7EB", "#9CA3AF", "#01BA64", "#6B7280", "#4B5563"],
};

const font = (weight: number, size: number) => `${weight} ${size}px "Public Sans", sans-serif`;

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
};

const usdFull = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usdShort = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const fitText = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number) => {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
  return `${s}…`;
};

const drawAvatar = (ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, address: string, cx: number, cy: number, r: number) => {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (img) {
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  } else {
    const [a, b] = addressHues(address);
    const base = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    base.addColorStop(0, `hsl(${a} 45% 42%)`);
    base.addColorStop(1, `hsl(${b} 45% 24%)`);
    ctx.fillStyle = base;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 2.5;
  ctx.stroke();
};

const drawToken = (ctx: CanvasRenderingContext2D, code: string, img: HTMLImageElement | null, cx: number, cy: number, r: number) => {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (img) {
    ctx.fillStyle = "#1D1F24";
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  } else {
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, "#2A2D35");
    g.addColorStop(1, "#181A1F");
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = "#E5E7EB";
    ctx.font = font(700, Math.round(r * 0.88));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((code || "?").slice(0, 1).toUpperCase(), cx, cy + 1);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  ctx.stroke();
};

/** Subtle silver-glass metallic wave in the top-right background matching ProfileHeader's motif. */
const drawHeaderWave = (ctx: CanvasRenderingContext2D) => {
  ctx.save();
  roundRect(ctx, 8, 8, W - 16, H - 16, 48);
  ctx.clip();

  // Translucent upper-right ribbon
  const upperGrad = ctx.createLinearGradient(340, 220, 1080, 40);
  upperGrad.addColorStop(0, "rgba(255,255,255,0)");
  upperGrad.addColorStop(0.45, "rgba(235,240,250,0.06)");
  upperGrad.addColorStop(0.7, "rgba(255,255,255,0.11)");
  upperGrad.addColorStop(1, "rgba(255,255,255,0.02)");

  ctx.beginPath();
  ctx.moveTo(300, 240);
  ctx.bezierCurveTo(520, 210, 680, 45, 910, 48);
  ctx.bezierCurveTo(1000, 49, 1060, 75, 1090, 105);
  ctx.lineTo(1090, 132);
  ctx.bezierCurveTo(1040, 102, 970, 82, 880, 84);
  ctx.bezierCurveTo(665, 86, 510, 232, 300, 246);
  ctx.closePath();
  ctx.fillStyle = upperGrad;
  ctx.fill();

  const rimGrad = ctx.createLinearGradient(340, 220, 1080, 40);
  rimGrad.addColorStop(0, "rgba(255,255,255,0)");
  rimGrad.addColorStop(0.55, "rgba(255,255,255,0.22)");
  rimGrad.addColorStop(1, "rgba(255,255,255,0.03)");
  ctx.beginPath();
  ctx.moveTo(300, 240);
  ctx.bezierCurveTo(520, 210, 680, 45, 910, 48);
  ctx.bezierCurveTo(1000, 49, 1060, 75, 1090, 105);
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Secondary lower ribbon fold
  const lowerGrad = ctx.createLinearGradient(420, 260, 1080, 95);
  lowerGrad.addColorStop(0, "rgba(255,255,255,0)");
  lowerGrad.addColorStop(0.55, "rgba(220,226,238,0.045)");
  lowerGrad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.beginPath();
  ctx.moveTo(410, 255);
  ctx.bezierCurveTo(600, 230, 755, 102, 950, 104);
  ctx.bezierCurveTo(1020, 105, 1068, 125, 1090, 145);
  ctx.lineTo(1090, 168);
  ctx.bezierCurveTo(1055, 146, 1005, 130, 932, 130);
  ctx.bezierCurveTo(745, 132, 590, 246, 410, 262);
  ctx.closePath();
  ctx.fillStyle = lowerGrad;
  ctx.fill();
  ctx.restore();
};

const drawHeader = (ctx: CanvasRenderingContext2D, d: CardData, avatar: HTMLImageElement | null) => {
  ctx.save();
  drawAvatar(ctx, avatar, d.address, PAD + 56, 124, 56);

  ctx.fillStyle = C.text;
  ctx.font = font(700, 46);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(fitText(ctx, d.name, 480), PAD + 140, 118);

  ctx.fillStyle = C.muted;
  ctx.font = font(500, 24);
  ctx.fillText(shortAddress(d.address, 6, 4), PAD + 140, 158);

  // Sleek monochrome frosted glass pill on the top-right
  ctx.font = font(600, 24);
  const bw = ctx.measureText(d.badge).width + 48;
  const bx = W - PAD - bw;
  const by = 96;
  roundRect(ctx, bx, by, bw, 50, 25);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#E5E7EB";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(d.badge, bx + bw / 2, by + 26);

  // Hairline rule under header
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, 224);
  ctx.lineTo(W - PAD, 224);
  ctx.stroke();
  ctx.restore();
};

const drawChart = (ctx: CanvasRenderingContext2D, series: CardData["series"]) => {
  const bx = PAD;
  const by = 528;
  const bw = W - PAD * 2;
  const bh = 540;

  // Inner glass card around the chart
  ctx.save();
  roundRect(ctx, bx, by, bw, bh, 28);
  ctx.fillStyle = C.surface;
  ctx.fill();
  ctx.strokeStyle = C.surfaceBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const x = bx + 36;
  const y = by + 44;
  const w = bw - 72;
  const h = bh - 110;

  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 8]);
  for (const f of [0, 0.5, 1]) {
    ctx.beginPath();
    ctx.moveTo(x, y + f * h);
    ctx.lineTo(x + w, y + f * h);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (series.length < 2) {
    ctx.setLineDash([10, 12]);
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y + h / 2);
    ctx.lineTo(x + w, y + h / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = C.muted;
    ctx.font = font(500, 26);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Not enough price history yet", x + w / 2, y + h / 2 - 24);
    ctx.restore();
    return;
  }

  let min = Infinity;
  let max = -Infinity;
  for (const p of series) {
    min = Math.min(min, p.v);
    max = Math.max(max, p.v);
  }
  const pad = (max - min) * 0.14 || Math.max(1, max * 0.01);
  min -= pad;
  max += pad;

  const px = (i: number) => x + (i / (series.length - 1)) * w;
  const py = (v: number) => y + h - ((v - min) / (max - min)) * h;
  const color = series[series.length - 1].v >= series[0].v ? C.green : C.red;

  ctx.save();
  roundRect(ctx, bx, by, bw, bh, 28);
  ctx.clip();

  ctx.beginPath();
  ctx.moveTo(px(0), y + h);
  for (let i = 0; i < series.length; i++) ctx.lineTo(px(i), py(series[i].v));
  ctx.lineTo(px(series.length - 1), y + h);
  ctx.closePath();
  const fill = ctx.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, rgba(color, 0.24));
  fill.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < series.length; i++) {
    if (i === 0) ctx.moveTo(px(i), py(series[i].v));
    else ctx.lineTo(px(i), py(series[i].v));
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 6.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();

  // Glowing end point dot
  const lx = px(series.length - 1);
  const ly = py(series[series.length - 1].v);
  const dotGlow = ctx.createRadialGradient(lx, ly, 0, lx, ly, 24);
  dotGlow.addColorStop(0, rgba(color, 0.45));
  dotGlow.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = dotGlow;
  ctx.beginPath();
  ctx.arc(lx, ly, 24, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(lx, ly, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#111317";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = C.muted;
  ctx.font = font(500, 22);
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(usdShort(max), x + w, y + 22);
  ctx.fillText(usdShort(min), x + w, y + h - 8);

  const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  ctx.textAlign = "left";
  ctx.fillText(time(series[0].t), x, by + bh - 26);
  ctx.textAlign = "right";
  ctx.fillText(time(series[series.length - 1].t), x + w, by + bh - 26);
  ctx.restore();
};

const drawPortfolio = (ctx: CanvasRenderingContext2D, d: CardData) => {
  ctx.save();
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 26);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("Net worth", PAD, 292);

  ctx.fillStyle = C.text;
  ctx.font = font(700, 88);
  ctx.fillText(usdFull(d.totalUsd), PAD, 392);

  const up = d.delta >= 0;
  const moveColor = up ? C.green : C.red;
  const move = `${up ? "+" : "−"}${usdFull(Math.abs(d.delta))} (${up ? "+" : "−"}${Math.abs(d.pct).toFixed(2)}%)`;

  ctx.font = font(600, 30);
  const pillW = ctx.measureText(move).width + 40;
  const pillY = 426;
  roundRect(ctx, PAD, pillY, pillW, 54, 27);
  ctx.fillStyle = rgba(moveColor, 0.12);
  ctx.fill();
  ctx.strokeStyle = rgba(moveColor, 0.28);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = moveColor;
  ctx.textBaseline = "middle";
  ctx.fillText(move, PAD + 20, pillY + 28);

  ctx.fillStyle = C.muted;
  ctx.font = font(500, 26);
  ctx.fillText("24h", PAD + pillW + 18, pillY + 28);
  ctx.restore();

  drawChart(ctx, d.series);
};

const drawHoldings = (ctx: CanvasRenderingContext2D, d: CardData, tokenImgs: Record<string, HTMLImageElement>) => {
  ctx.save();
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 26);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("Net worth", PAD, 290);

  ctx.fillStyle = C.text;
  ctx.font = font(700, 58);
  ctx.fillText(usdFull(d.totalUsd), PAD, 356);

  const rows = d.holdings.slice(0, 5);
  if (!rows.length) {
    ctx.fillStyle = C.text;
    ctx.font = font(600, 40);
    ctx.textAlign = "center";
    ctx.fillText("No holdings yet", W / 2, 680);
    ctx.restore();
    return;
  }

  // Segmented weight bar
  const barX = PAD;
  const barY = 392;
  const barW = W - PAD * 2;
  const barH = 12;
  const totalShownPct = rows.reduce((s, r) => s + r.pct, 0);
  const gap = 6;
  let curX = barX;
  const segCount = rows.length + (totalShownPct < 99.5 ? 1 : 0);
  const availW = barW - gap * Math.max(0, segCount - 1);
  rows.forEach((h, i) => {
    const sw = Math.max(12, (availW * Math.max(0, h.pct)) / 100);
    roundRect(ctx, curX, barY, Math.min(sw, barX + barW - curX), barH, 6);
    ctx.fillStyle = C.allocPalette[i % C.allocPalette.length];
    ctx.fill();
    curX += sw + gap;
  });
  if (totalShownPct < 99.5 && curX < barX + barW) {
    roundRect(ctx, curX, barY, barX + barW - curX, barH, 6);
    ctx.fillStyle = "rgba(255,255,255,0.1)";
    ctx.fill();
  }

  ctx.fillStyle = C.muted;
  ctx.font = font(500, 24);
  ctx.textAlign = "left";
  ctx.fillText("Top holdings", PAD, 456);

  rows.forEach((h, i) => {
    const y = 482 + i * 122;
    const rowH = 104;
    roundRect(ctx, PAD, y, W - PAD * 2, rowH, 24);
    ctx.fillStyle = C.surface;
    ctx.fill();
    ctx.strokeStyle = C.surfaceBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    drawToken(ctx, h.code, tokenImgs[h.key] ?? null, PAD + 52, y + rowH / 2, 30);

    ctx.fillStyle = C.text;
    ctx.font = font(600, 34);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(fitText(ctx, h.code, 360), PAD + 104, y + 48);

    ctx.fillStyle = C.muted;
    ctx.font = font(500, 23);
    ctx.fillText(`${h.pct.toFixed(1)}% of portfolio`, PAD + 104, y + 80);

    ctx.fillStyle = C.text;
    ctx.font = font(600, 34);
    ctx.textAlign = "right";
    ctx.fillText(usdShort(h.usd), W - PAD - 28, h.change != null ? y + 48 : y + 62);

    if (h.change != null) {
      const up = h.change >= 0;
      ctx.fillStyle = up ? C.green : C.red;
      ctx.font = font(500, 23);
      ctx.fillText(`${up ? "+" : "−"}${Math.abs(h.change).toFixed(2)}% (24h)`, W - PAD - 28, y + 80);
    }
  });
  ctx.restore();
};

const drawFooter = (ctx: CanvasRenderingContext2D, hostLabel: string) => {
  ctx.save();
  const x = PAD;
  const y = 1134;
  const w = W - PAD * 2;
  const h = 154;

  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, "rgba(255,255,255,0.065)");
  g.addColorStop(1, "rgba(255,255,255,0.025)");
  ctx.fillStyle = g;
  roundRect(ctx, x, y, w, h, 30);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Subtle top glass edge highlight
  const topLine = ctx.createLinearGradient(x, y, x + w, y);
  topLine.addColorStop(0, "rgba(255,255,255,0)");
  topLine.addColorStop(0.5, "rgba(255,255,255,0.28)");
  topLine.addColorStop(1, "rgba(255,255,255,0)");
  ctx.beginPath();
  ctx.moveTo(x + 30, y + 1);
  ctx.lineTo(x + w - 30, y + 1);
  ctx.strokeStyle = topLine;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = C.text;
  ctx.font = font(800, 62);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("seidar", x + 38, y + h / 2 - 2);

  ctx.font = font(500, 25);
  ctx.fillStyle = C.sub;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("Stellar DeFi, all in one place", x + w - 38, y + 72);

  ctx.font = font(500, 23);
  ctx.fillStyle = C.muted;
  ctx.fillText(hostLabel, x + w - 38, y + 110);
  ctx.restore();
};

const drawCard = (ctx: CanvasRenderingContext2D, d: CardData, avatar: HTMLImageElement | null, tokenImgs: Record<string, HTMLImageElement>) => {
  ctx.clearRect(0, 0, W, H);

  // Obsidian matte background
  roundRect(ctx, 8, 8, W - 16, H - 16, 48);
  const bg = ctx.createLinearGradient(0, 8, 0, H - 8);
  bg.addColorStop(0, C.bgTop);
  bg.addColorStop(1, C.bgBottom);
  ctx.fillStyle = bg;
  ctx.fill();

  // Subtle neutral studio sheen top-center (no blue hue)
  ctx.save();
  roundRect(ctx, 8, 8, W - 16, H - 16, 48);
  ctx.clip();
  const sheen = ctx.createRadialGradient(W * 0.5, -80, 0, W * 0.5, -80, W * 0.85);
  sheen.addColorStop(0, "rgba(255,255,255,0.08)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  drawHeaderWave(ctx);

  // Clean hairline neutral metal border
  roundRect(ctx, 8, 8, W - 16, H - 16, 48);
  const border = ctx.createLinearGradient(8, 8, W - 8, H - 8);
  border.addColorStop(0, "rgba(255,255,255,0.22)");
  border.addColorStop(0.5, "rgba(255,255,255,0.09)");
  border.addColorStop(1, "rgba(255,255,255,0.16)");
  ctx.strokeStyle = border;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  drawHeader(ctx, d, avatar);
  if (d.tab === "portfolio") drawPortfolio(ctx, d);
  else drawHoldings(ctx, d, tokenImgs);
  drawFooter(ctx, d.hostLabel);
};

const ShareDialog = styled(Dialog)({
  "& .MuiBackdrop-root": { backgroundColor: "rgba(0,0,0,0.72)" },
  "& .MuiDialog-paper": {
    width: "min(94vw, 62rem)",
    maxWidth: "none",
    maxHeight: "92vh",
    padding: "1.5rem",
    borderRadius: "1.75rem",
    border: "0.0625rem solid #323232",
    backgroundColor: "#1A1A1A",
    backgroundImage: "none",
    color: "#fff",
    overflow: "hidden",
  },
});

const XLogo = (props: React.ComponentProps<typeof SvgIcon>) => (
  <SvgIcon {...props} viewBox="0 0 24 24">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </SvgIcon>
);

function ActionButton({ icon, label, onClick, disabled }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.625rem",
        width: "100%",
        height: "3.5rem",
        borderRadius: "0.875rem",
        backgroundColor: "#292929",
        color: "#fff",
        fontSize: "0.9375rem",
        fontWeight: 600,
        transition: "background-color 160ms ease",
        "&:hover": { backgroundColor: "#333" },
        "&.Mui-disabled": { opacity: 0.55 },
      }}
    >
      {icon}
      {label}
    </ButtonBase>
  );
}

function SocialButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.5rem" }}>
      <IconButton
        onClick={onClick}
        aria-label={label}
        sx={{ width: "3.5rem", height: "3.5rem", backgroundColor: "#292929", color: "#fff", "&:hover": { backgroundColor: "#333" } }}
      >
        {icon}
      </IconButton>
      <Typography sx={{ fontSize: "0.75rem", fontWeight: 500, color: "#9E9E9E", whiteSpace: "nowrap" }}>{label}</Typography>
    </Box>
  );
}

const download = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export default function SharePortfolioDialog({
  address,
  name,
  avatar,
  portfolio,
  onClose,
}: {
  address: string;
  name: string;
  avatar?: string;
  portfolio: Portfolio;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ShareTab>("portfolio");
  const [busy, setBusy] = useState<"image" | "copy" | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const avatarRef = useRef<HTMLImageElement | null>(null);
  const tokenImgsRef = useRef<Record<string, HTMLImageElement>>({});
  const [assetTick, setAssetTick] = useState(0);
  const { successAlert, errorAlert } = useAlerts();

  const perf = usePerformance24h(portfolio.exposures);
  const { series } = usePortfolioSeries(portfolio.exposures, "1d");
  const { changes } = usePriceChanges(portfolio.exposures, "1d");

  useEffect(() => {
    avatarRef.current = null;
    let live = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!live) return;
      avatarRef.current = img;
      setAssetTick((n) => n + 1);
    };
    img.onerror = () => live && setAssetTick((n) => n + 1);
    img.src = avatar || dicebearAvatar(address);
    return () => {
      live = false;
    };
  }, [avatar, address]);

  const holdings = useMemo<Holding[]>(() => {
    const total = portfolio.totals.totalUsd;
    return portfolio.exposures
      .map((e) => {
        const usd = (e.assets + e.positions) * e.price;
        return {
          key: e.key,
          code: e.code,
          issuer: e.issuer,
          usd,
          pct: total > 0 ? (usd / total) * 100 : 0,
          change: changes[e.key] ?? null,
        };
      })
      .filter((h) => h.usd > 0.01)
      .sort((a, b) => b.usd - a.usd)
      .slice(0, 5);
  }, [portfolio.exposures, portfolio.totals.totalUsd, changes]);

  useEffect(() => {
    let live = true;
    for (const h of holdings) {
      if (tokenImgsRef.current[h.key]) continue;
      const loadUrl = (url: string) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          if (!live) return;
          tokenImgsRef.current[h.key] = img;
          setAssetTick((n) => n + 1);
        };
        img.src = url;
      };
      const direct = instantIcon({ code: h.code, issuer: h.issuer });
      if (direct) loadUrl(direct);
      else {
        void resolveIcon({ code: h.code, issuer: h.issuer }).then((urls) => {
          if (live && urls[0]) loadUrl(urls[0]);
        });
      }
    }
    return () => {
      live = false;
    };
  }, [holdings]);

  const shareOrigin = useMemo(() => {
    const configured = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
    if (configured) return configured;
    if (typeof window !== "undefined") {
      // Never leak a local dev hostname if deployed origin or fallback URL is expected; in browser on
      // any deployed domain, window.location.origin is automatically the live deployed origin.
      return window.location.origin;
    }
    return "https://app.seidar.xyz";
  }, []);

  const hostLabel = useMemo(() => {
    try {
      const h = new URL(shareOrigin).hostname;
      return h && h !== "localhost" && h !== "127.0.0.1" ? h : "app.seidar.xyz";
    } catch {
      return "app.seidar.xyz";
    }
  }, [shareOrigin]);

  const shareUrl = `${shareOrigin}/profile?address=${address}`;
  const shareText = `${name} on Seidar`;

  const data = useMemo<CardData>(() => {
    const mappedSeries = series.map((p) => ({ t: p.time, v: p.total }));
    const hasSeries = mappedSeries.length >= 2;
    const base = hasSeries ? mappedSeries[0].v : 0;
    const delta = hasSeries ? mappedSeries[mappedSeries.length - 1].v - base : perf.delta;
    const pct = hasSeries ? (base > 0 ? (delta / base) * 100 : 0) : perf.pct;
    return {
      address,
      name,
      badge: TABS.find((t) => t.id === tab)?.badge ?? "Portfolio",
      tab,
      totalUsd: portfolio.totals.totalUsd,
      delta,
      pct,
      series: mappedSeries,
      holdings,
      hostLabel,
    };
  }, [address, name, tab, portfolio.totals.totalUsd, perf.delta, perf.pct, series, holdings, hostLabel]);

  const drawStill = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return null;
    drawCard(ctx, data, avatarRef.current, tokenImgsRef.current);
    return canvas;
  }, [data]);

  useEffect(() => {
    drawStill();
  }, [drawStill, assetTick]);

  const filename = useCallback(
    (ext: string) => {
      const slug = (name || address).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "portfolio";
      return `seidar-${slug}-${tab}.${ext}`;
    },
    [name, address, tab],
  );

  const png = useCallback(
    () =>
      new Promise<Blob>((resolve, reject) => {
        const canvas = drawStill();
        if (!canvas) return reject(new Error("The card isn't ready yet"));
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't render the image"))), "image/png");
      }),
    [drawStill],
  );

  const saveImage = async () => {
    if (busy) return;
    setBusy("image");
    try {
      download(await png(), filename("png"));
      successAlert({ message: "Image saved" });
    } catch (e) {
      errorAlert({ message: e instanceof Error ? e.message : "Couldn't save the image" });
    } finally {
      setBusy(null);
      drawStill();
    }
  };

  const copyImage = async () => {
    if (busy) return;
    setBusy("copy");
    try {
      const blob = await png();
      if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
        download(blob, filename("png"));
        successAlert({ message: "Image downloaded — this browser can't copy images" });
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      successAlert({ message: "Image copied" });
    } catch {
      errorAlert({ message: "Couldn't copy the image. Try Save image instead." });
    } finally {
      setBusy(null);
      drawStill();
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      successAlert({ message: "Link copied" });
    } catch {
      errorAlert({ message: "Couldn't copy the link" });
    }
  };
  const openExternal = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
  const shareOnX = () => openExternal(`https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`);
  const shareOnTelegram = () => openExternal(`https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`);

  return (
    <ShareDialog open onClose={onClose} maxWidth={false}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", mb: "1.25rem" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: { xs: "1rem", sm: "1.75rem" }, overflowX: "auto", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
          {TABS.map((t) => (
            <ButtonBase
              key={t.id}
              onClick={() => setTab(t.id)}
              sx={{
                height: "2.75rem",
                px: 0,
                borderBottom: "0.125rem solid",
                borderColor: tab === t.id ? "#fff" : "transparent",
                color: tab === t.id ? "#fff" : "#9E9E9E",
                fontSize: "1.0625rem",
                fontWeight: 600,
                whiteSpace: "nowrap",
                transition: "color 160ms ease, border-color 160ms ease",
                "&:hover": { color: "#fff" },
              }}
            >
              {t.label}
            </ButtonBase>
          ))}
        </Box>
        <IconButton onClick={onClose} aria-label="Close" sx={{ flexShrink: 0, width: "2.5rem", height: "2.5rem", backgroundColor: "#292929", color: "#fff", "&:hover": { backgroundColor: "#333" } }}>
          <CloseRoundedIcon sx={{ fontSize: "1.25rem" }} />
        </IconButton>
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) 19rem" },
          gap: { xs: "1.25rem", md: "2rem" },
          alignItems: "start",
          overflowY: "auto",
          maxHeight: "calc(92vh - 7rem)",
          pr: { md: "0.25rem" },
        }}
      >
        <Box sx={{ display: "flex", justifyContent: "center" }}>
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            style={{ width: "100%", maxWidth: "21.5rem", height: "auto", display: "block", borderRadius: "1.25rem", boxShadow: "0 1rem 3rem rgba(0,0,0,0.45)" }}
          />
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <ActionButton icon={<ImageRoundedIcon sx={{ fontSize: "1.25rem" }} />} label={busy === "image" ? "Saving…" : "Save image"} onClick={() => void saveImage()} disabled={!!busy} />
            <ActionButton icon={<ContentCopyRoundedIcon sx={{ fontSize: "1.25rem" }} />} label={busy === "copy" ? "Copying…" : "Copy image"} onClick={() => void copyImage()} disabled={!!busy} />
          </Box>

          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", height: "3.25rem", px: "0.875rem", borderRadius: "0.875rem", backgroundColor: "#242424" }}>
            <LinkRoundedIcon sx={{ fontSize: "1.125rem", color: "#9E9E9E", flexShrink: 0 }} />
            <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: "0.8125rem", color: "#9E9E9E" }}>
              {shareUrl}
            </Typography>
            <IconButton size="small" onClick={() => void copyLink()} aria-label="Copy link" sx={{ color: "#fff", "&:hover": { backgroundColor: "#333" } }}>
              <ContentCopyRoundedIcon sx={{ fontSize: "1rem" }} />
            </IconButton>
          </Box>

          <Box sx={{ display: "flex", justifyContent: "space-around", gap: "0.5rem", mt: "0.75rem", px: "0.125rem" }}>
            <SocialButton icon={<LinkRoundedIcon sx={{ fontSize: "1.25rem" }} />} label="Copy link" onClick={() => void copyLink()} />
            <SocialButton icon={<XLogo sx={{ fontSize: "1.125rem" }} />} label="X (Twitter)" onClick={shareOnX} />
            <SocialButton icon={<TelegramIcon sx={{ fontSize: "1.25rem" }} />} label="Telegram" onClick={shareOnTelegram} />
          </Box>

          <Typography sx={{ mt: "0.25rem", fontSize: "0.75rem", color: "#6E6E6E", textAlign: "center" }}>
            1080 × 1350 PNG
          </Typography>
        </Box>
      </Box>
    </ShareDialog>
  );
}
