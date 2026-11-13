"use client";

// Layout for the legal pages (Privacy Policy, Terms of Use): title, dates, a short summary, a table of
// contents that links to each section, then the sections. Long-form reading: narrow column, large
// line height, quiet colours.

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";

const Page = styled("main")(({ theme }) => ({
  display: "flex",
  justifyContent: "center",
  width: "100%",
  padding: "160px 40px 120px",
  background: theme.palette.primary.blackBackground,
  [theme.breakpoints.down("md")]: { padding: "120px 20px 72px" },
}));

const Column = styled(Box)({ width: "100%", maxWidth: "860px", display: "flex", flexDirection: "column", gap: "40px" });

export const legalText = {
  color: "#C9CBD1",
  fontSize: "17px",
  lineHeight: 1.75,
  "& a": { color: "#AEBFFF", textDecoration: "underline", textUnderlineOffset: "3px" },
  "& strong": { color: "#FFFFFF", fontWeight: 600 },
  "& ul, & ol": { margin: "8px 0 0", paddingLeft: "22px", display: "grid", gap: "8px" },
  "& p + p, & p + ul, & ul + p, & p + ol, & ol + p": { marginTop: "14px" },
  "& p": { margin: 0 },
} as const;

export type LegalSection = { id: string; title: string; body: React.ReactNode };

export default function LegalPage({ title, updated, summary, sections }: { title: string; updated: string; summary: React.ReactNode; sections: LegalSection[] }) {
  return (
    <Page>
      <Column>
        <Box>
          <Typography component="h1" sx={{ fontSize: { xs: "40px", md: "56px" }, fontWeight: 600, lineHeight: 1.1, letterSpacing: "-0.02em", color: "#FFFFFF" }}>
            {title}
          </Typography>
          <Typography sx={{ mt: "16px", fontSize: "15px", color: "#9E9E9E" }}>Last updated {updated}</Typography>
        </Box>

        <Box sx={{ p: { xs: "20px", md: "28px 32px" }, borderRadius: "24px", background: "#17171C", border: "1px solid rgba(255,255,255,0.08)", ...legalText }}>
          <Typography sx={{ fontSize: "13px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "#AEBFFF", mb: "12px" }}>In short</Typography>
          {summary}
        </Box>

        <Box component="nav" aria-label="Contents" sx={{ borderTop: "1px solid rgba(255,255,255,0.08)", borderBottom: "1px solid rgba(255,255,255,0.08)", py: "24px" }}>
          <Typography sx={{ fontSize: "13px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "#9E9E9E", mb: "12px" }}>Contents</Typography>
          <Box component="ol" sx={{ m: 0, pl: "22px", columns: { xs: 1, md: 2 }, columnGap: "40px", "& li": { breakInside: "avoid", py: "4px", color: "#9E9E9E", fontSize: "15px" } }}>
            {sections.map((s) => (
              <li key={s.id}>
                <Box component="a" href={`#${s.id}`} sx={{ color: "#E5E5E5", textDecoration: "none", "&:hover": { color: "#FFFFFF", textDecoration: "underline" } }}>
                  {s.title}
                </Box>
              </li>
            ))}
          </Box>
        </Box>

        {sections.map((s, i) => (
          <Box key={s.id} component="section" id={s.id} sx={{ scrollMarginTop: "120px" }}>
            <Typography component="h2" sx={{ fontSize: { xs: "22px", md: "26px" }, fontWeight: 600, color: "#FFFFFF", mb: "14px", letterSpacing: "-0.01em" }}>
              {i + 1}. {s.title}
            </Typography>
            <Box sx={legalText}>{s.body}</Box>
          </Box>
        ))}
      </Column>
    </Page>
  );
}
