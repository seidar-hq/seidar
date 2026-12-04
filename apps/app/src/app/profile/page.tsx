"use client";

import { Suspense } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useSearchParams } from "next/navigation";
import { PortfolioPageSkeleton } from "@/components/layout/PageSkeletons";
import PublicProfile from "@/components/portfolio/PublicProfile";

// /profile?address=G…: the public, read-only profile and portfolio of any wallet. Static export:
// the address is a query parameter, so the route stays a plain exported page.
const WALLET = /^G[A-Z2-7]{55}$/;

function Profile() {
  const address = (useSearchParams().get("address") ?? "").trim().toUpperCase();
  if (!WALLET.test(address))
    return (
      <Box sx={{ py: "5rem", textAlign: "center" }}>
        <Typography sx={{ fontSize: "1.375rem", fontWeight: 700, color: "common.black" }}>Profile not found</Typography>
        <Typography sx={{ mt: "0.5rem", fontSize: "0.9375rem", color: "grey.200" }}>Open a profile from the search bar, or link one with a wallet address.</Typography>
        <Button component={Link} href="/portfolio" variant="solid" color="primary" sx={{ mt: "1.5rem", height: "2.75rem", px: "1.25rem", borderRadius: "999rem", textTransform: "none" }}>
          Go to your portfolio
        </Button>
      </Box>
    );
  return <PublicProfile key={address} address={address} />;
}

export default function Page() {
  return (
    <Suspense fallback={<PortfolioPageSkeleton />}>
      <Profile />
    </Suspense>
  );
}
