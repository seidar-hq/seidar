"use client";

import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Activity from "@/components/Activity";
import Breakdown from "@/components/Breakdown";
import Coverage from "@/components/Coverage";
import { HeroBar, Kpis } from "@/components/Overview";
import Recent from "@/components/Recent";
import { Footer, Header } from "@/components/Shell";
import AdminPanel from "@/admin/AdminPanel";
import { useAdmin } from "@/admin/AdminContext";
import { fetchSummary } from "@/lib/api";
import type { Summary, WindowId } from "@/lib/types";

const REFRESH_MS = 60_000;

export default function Page() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [win, setWin] = useState<WindowId>("all");
  const { revision } = useAdmin();

  useEffect(() => {
    let live = true;
    const load = () =>
      fetchSummary()
        .then((s) => {
          if (!live) return;
          setData(s);
          setError(null);
        })
        .catch((e: Error) => live && setError(e.message));
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [revision]);

  return (
    <Box sx={{ minHeight: "100vh", backgroundColor: "#0A0A0A" }}>
      <Header />
      <Box
        sx={{
          maxWidth: "82rem",
          mx: "auto",
          px: { xs: "1rem", sm: "1.75rem", md: "2.375rem" },
          pt: { xs: "5rem", sm: "5.75rem" },
          pb: "1.5rem",
        }}
      >
        <HeroBar data={data} error={error} win={win} onWin={setWin} />

        {error && !data && (
          <Alert
            severity="error"
            sx={{
              mb: "1rem",
              borderRadius: "1rem",
              backgroundColor: "rgba(232, 91, 91, 0.1)",
              border: "1px solid rgba(232, 91, 91, 0.25)",
              color: "#FFD4D4",
            }}
          >
            {error}
          </Alert>
        )}

        <Kpis data={data} win={win} />

        <Box
          sx={{
            mt: "0.875rem",
            display: "grid",
            gap: "0.875rem",
            gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1.85fr) minmax(0, 1fr)" },
            alignItems: "stretch",
          }}
        >
          <Activity data={data} win={win} />
          <Breakdown data={data} win={win} />
        </Box>

        <Box sx={{ mt: "0.875rem" }}>
          <Recent data={data} />
        </Box>

        <Box sx={{ mt: "0.875rem" }}>
          <Coverage data={data} />
        </Box>

        <Footer />
      </Box>
      <AdminPanel />
    </Box>
  );
}
