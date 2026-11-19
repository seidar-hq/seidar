"use client";

// Profile picture with the full fallback chain: a saved picture, else the wallet's DiceBear Gaze
// avatar, else the old address gradient when even that can't load (offline or blocked).

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import { WalletAvatar } from "@/components/discover/parts";
import { dicebearAvatar } from "@/lib/avatar";

export default function Avatar({
  address,
  src,
  size,
  animated = true,
}: {
  address: string;
  src?: string | null;
  size: string;
  animated?: boolean;
}) {
  // 0: the saved picture (or DiceBear when there is none); 1: DiceBear after a broken saved
  // picture; 2: the address gradient when even DiceBear can't load.
  const [step, setStep] = useState<0 | 1 | 2>(0);

  useEffect(() => setStep(0), [address, src]);

  if (step === 2) return <WalletAvatar address={address} size={size} />;

  return (
    <Box
      component="img"
      src={step === 0 && src ? src : dicebearAvatar(address, animated)}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setStep((s) => (s === 0 && src ? 1 : 2))}
      sx={{
        width: size,
        height: size,
        borderRadius: "50%",
        objectFit: "cover",
        display: "block",
        flexShrink: 0,
        backgroundColor: "overlay.white08",
      }}
    />
  );
}
