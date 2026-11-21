"use client";

// The shared profile/wallet picture: a saved image when there is one, otherwise the default
// identicon from lib/avatar.ts, with a plain neutral disc as the last resort. Do not draw
// address-derived art anywhere else: change lib/avatar.ts to change the default everywhere.

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import { profileAvatarUrl } from "@/lib/avatar";

export default function ProfileAvatar({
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
  // 0: the saved picture (or the default when there is none); 1: the default after a broken saved
  // picture; 2: a plain disc when even the default can't load (offline or blocked).
  const [step, setStep] = useState<0 | 1 | 2>(0);

  useEffect(() => setStep(0), [address, src]);

  if (step === 2) {
    return (
      <Box
        aria-hidden
        sx={{
          width: size,
          height: size,
          flexShrink: 0,
          borderRadius: "50%",
          backgroundColor: "overlay.white08",
        }}
      />
    );
  }

  return (
    <Box
      component="img"
      src={step === 0 && src ? src : profileAvatarUrl(address, animated)}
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
