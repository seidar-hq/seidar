"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import ListItemButton from "@mui/material/ListItemButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { styled, useTheme, type SxProps, type Theme } from "@mui/material/styles";
import type { SvgIconComponent } from "@mui/icons-material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import FeedbackOutlinedIcon from "@mui/icons-material/FeedbackOutlined";
import WaterOutlinedIcon from "@mui/icons-material/WaterOutlined";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import PublicOutlinedIcon from "@mui/icons-material/PublicOutlined";
import { AUTOMATIONS_ENABLED, DISCOVER_ENABLED, EXPLORE_ENABLED, PREDICT_ENABLED } from "@/lib/features";
import TravelExploreOutlinedIcon from "@mui/icons-material/TravelExploreOutlined";
import AutoModeOutlinedIcon from "@mui/icons-material/AutoModeOutlined";
import SettingsModal from "@/components/settings/SettingsModal";
import HeaderWallet from "@/components/wallet/HeaderWallet";
import { DerivativesDropdownIcon, PredictDropdownIcon, SearchIcon, SwapDropdownIcon } from "@/components/icons/HeaderIcons";
import { useThemeMode } from "@/theme/ThemeModeContext";
import FeedbackDialog from "./FeedbackDialog";
import SearchDialog from "./SearchDialog";
import { HIGHLIGHT_SEARCH_TOPICS, SEARCH_TOPICS, useTypewriterState } from "./useTypewriter";

const Root = styled(AppBar)(({ theme }) => ({
  position: "fixed",
  top: 0,
  zIndex: theme.zIndex.appBar,
  width: "100%",
  height: "4.25rem",
  padding: "0 2.375rem",
  backgroundColor: theme.palette.mode === "dark" ? theme.palette.surfaceBg.main : theme.palette.overlay.white15,
  backdropFilter: "blur(15px)",
  WebkitBackdropFilter: "blur(15px)",
  backgroundImage: "none",
  boxShadow: "none",
  display: "flex",
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "1.5rem",
  [theme.breakpoints.down("md")]: { gap: "0.75rem" },
  [theme.breakpoints.down("sm")]: { padding: "0.625rem 1rem 0.25rem", height: "4.625rem" },
}));

const NavGroup = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  marginLeft: "1.25rem",
  minWidth: 0,
  flex: "0 1 auto",
  [theme.breakpoints.down("xl")]: { marginLeft: "0.75rem" },
}));

// Brand lockup pairing the glossy Seidar tab icon with the Seidar wordmark.
function SeidarBrandLogo({
  dark,
  size = "desktop",
  onClick,
  clickable = false,
}: {
  dark: boolean;
  size?: "desktop" | "drawer";
  onClick?: () => void;
  clickable?: boolean;
}) {
  const iconSize = size === "drawer" ? "28px" : "2.15rem";
  const wordH = size === "drawer" ? "20px" : "1.35rem";
  return (
    <Box
      onClick={onClick}
      aria-label="Seidar"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: size === "drawer" ? "8px" : "0.35rem",
        flexShrink: 0,
        cursor: clickable ? "pointer" : "default",
        userSelect: "none",
      }}
    >
      <Box
        component="img"
        src="/assets/favicon.png"
        alt=""
        sx={{
          width: iconSize,
          height: iconSize,
          objectFit: "contain",
          display: "block",
          flexShrink: 0,
        }}
      />
      <Box
        component="svg"
        viewBox="46 4 87 24"
        fill="none"
        aria-hidden
        sx={{
          height: wordH,
          width: "auto",
          display: "block",
          flexShrink: 0,
        }}
      >
        <path
          d="M55.83399247925311 26.533540802213Q54.312618862378976 26.533540802213 52.90311095262794 26.159842885546333Q51.4936030428769 25.78614496887967 50.33928185511756 25.041185814315355Q49.18496066735823 24.29622665975104 48.43822938278008 23.18288597856155Q47.69149809820193 22.06954529737206 47.517386324343015 20.58361428077455H51.08468404218534Q51.31373184647303 21.618981241355463 51.98758428423237 22.328719311894883Q52.6614367219917 23.038457382434302 53.69835429633471 23.404623746542185Q54.735271870677735 23.77079011065007 56.0147497406639 23.77079011065007Q57.139609266943296 23.77079011065007 58.119154132088525 23.42832598547718Q59.09869899723375 23.085861860304288 59.70565352697095 22.413560036307054Q60.31260805670816 21.74125821230982 60.31260805670816 20.755067859612723Q60.31260805670816 19.62932226832642 59.53220630186722 19.00043762966805Q58.75180454702628 18.371552991009683 57.280050570539416 18.001177818118947L53.266619121715074 17.045113675656985Q51.71689142461964 16.69910529045643 50.558804460580916 16.01617068637621Q49.400717496542185 15.333236082295988 48.76297220781466 14.22188904737206Q48.12522691908714 13.110542012448132 48.12522691908714 11.486384854771785Q48.12522691908714 9.655774550484093 49.137334673236516 8.308069674965422Q50.14944242738589 6.960364799446751 51.89410442600277 6.227589038727524Q53.63876642461964 5.494813278008298 55.825574861687414 5.494813278008298Q58.318961791148 5.494813278008298 60.03128241701245 6.327049835753803Q61.7436030428769 7.159286393499308 62.64052234612725 8.546421161825727Q63.5374416493776 9.933555930152146 63.55339081950207 11.587396265560166H60.06140862724758Q59.94311894882434 10.362411393499308 59.33682896784232 9.641154477869986Q58.7305389868603 8.919897562240664 57.7979555670816 8.59626231846473Q56.86537214730291 8.272627074688796 55.7227913208852 8.272627074688796Q53.713195885200555 8.272627074688796 52.73475860131397 9.136983488934993Q51.756321317427386 10.00133990318119 51.756321317427386 11.170059647302905Q51.756321317427386 12.253274118257261 52.47890733056708 12.895892764522822Q53.20149334370678 13.538511410788383 54.69096862033195 13.884076763485478L58.50326331258645 14.779002420470263Q60.41804979253112 15.179060771092669 61.5834467928769 15.99977848374827Q62.74884379322268 16.820496196403873 63.274723374827104 17.9502290802213Q63.80060295643153 19.079961964038727 63.80060295643153 20.438742652143844Q63.80060295643153 22.225049706085755 62.791374913554634 23.60022259681881Q61.782146870677735 24.975395487551868 59.99340313796681 25.754468144882434Q58.20465940525588 26.533540802213 55.83399247925311 26.533540802213ZM73.60757045297372 26.533540802213Q71.49120418395573 26.533540802213 69.88078103388658 25.63152662517289Q68.27035788381743 24.72951244813278 67.36945128803596 23.056621715076073Q66.4685446922545 21.383730982019365 66.4685446922545 19.078189834024897Q66.4685446922545 16.827141683955738 67.28815482365145 15.071625389004147Q68.10776495504841 13.316109094052559 69.66059387966806 12.311754408713693Q71.21342280428769 11.307399723374827 73.40731976141079 11.307399723374827Q75.5706474757953 11.307399723374827 77.04971148858921 12.226692168049793Q78.52877550138312 13.145984612724758 79.28990534232365 14.802040110650069Q80.05103518326418 16.45809560857538 80.05103518326418 18.667055670816044V19.717042704011064H69.91046421161825Q69.90293265905947 20.961521006224068 70.31273772475795 21.923123054979254Q70.72254279045643 22.88472510373444 71.53395682053942 23.432313278008298Q72.3453708506224 23.979901452282157 73.53225492738589 23.979901452282157Q74.74882218188105 23.979901452282157 75.64707058264176 23.437186635546333Q76.54531898340248 22.894471818810512 76.84569502074689 21.764738934993083H80.0014155428769Q79.74800095089903 23.295416234439834 78.78440525587828 24.36290305152144Q77.82080956085753 25.430389868603044 76.45626945020746 25.98196533540802Q75.09172933955739 26.533540802213 73.60757045297372 26.533540802213ZM69.90869208160443 17.570107192254497H76.79563234785616Q76.79563234785616 16.512145573997234 76.42171291493776 15.651776452282157Q76.04779348201936 14.79140733056708 75.29419519363762 14.288565439142461Q74.54059690525588 13.785723547717842 73.39402878630705 13.785723547717842Q72.2487897648686 13.785723547717842 71.47193227005533 14.338406595781466Q70.69507477524205 14.89108964384509 70.2985606846473 15.761426996887966Q69.90204659405255 16.631764349930844 69.90869208160443 17.570107192254497ZM83.22492003803596 26.25V11.590940525587829H86.53658800138312V26.25ZM83.16511065006915 9.031098720608576V5.763290975103736H86.5831064142462V9.031098720608576ZM95.76539808091286 26.533540802213Q92.85777576071922 26.533540802213 91.200834197787 24.53457814661134Q89.54389263485477 22.535615491009683 89.54389263485477 18.847812932226834Q89.54389263485477 16.556891856846473 90.21397929633471 14.863178596127248Q90.88406595781466 13.169465335408022 92.19987249308437 12.238432529391424Q93.51567902835407 11.307399723374827 95.44907287344398 11.307399723374827Q96.36083376556016 11.307399723374827 97.10402079011064 11.526257780082988Q97.84720781466113 11.745115836791149 98.4262512966805 12.101092453319502Q99.00529477869986 12.457069069847856 99.41000497060858 12.882601789419088Q99.81471516251729 13.308134508990317 100.04199083679114 13.729015387275242V5.182918395573996H103.51093533886583V26.25H100.96128328146611L100.57495893845089 23.244467496542185Q100.3995180670816 23.77079011065007 100.06613610822959 24.34385265387275Q99.73275414937758 24.916915197095435 99.17364713001382 25.415326763485474Q98.61454011065007 25.913738329875518 97.77610109785616 26.22363956604426Q96.93766208506224 26.533540802213 95.76539808091286 26.533540802213ZM96.47159189142461 23.993192427385893Q98.33277143845089 23.993192427385893 99.18738113762102 22.784156725449517Q100.04199083679114 21.57512102351314 100.04199083679114 18.761421594052557Q100.02869986168741 17.164732451590595 99.65633104253112 16.074650976832643Q99.28396222337483 14.984569502074688 98.5128641511065 14.430335840248961Q97.74176607883817 13.876102178423237 96.51146481673582 13.876102178423237Q94.95110433955739 13.876102178423237 93.94918633298755 15.022227264868604Q92.9472683264177 16.16835235131397 92.9472683264177 18.761421594052557Q92.9472683264177 21.342528959197786 93.86944048236515 22.66786069329184Q94.79161263831259 23.993192427385893 96.47159189142461 23.993192427385893ZM111.48463433609957 26.533540802213Q110.07623400760718 26.533540802213 108.96732365145228 26.018072484439834Q107.85841329529737 25.502604166666668 107.22399075034578 24.527046594052557Q106.58956820539419 23.55148902143845 106.58956820539419 22.16080999308437Q106.58956820539419 19.739194329183956 108.34264782157675 18.510443680843707Q110.09572743775932 17.28169303250346 113.92751556016597 17.221883644536653L116.11831128976486 17.168719744121717V16.172782676348547Q116.11831128976486 15.005392029737207 115.42939574688796 14.350368473374829Q114.74048020401105 13.695344917012449 113.29264998271091 13.710408022130014Q112.22715681189487 13.717939574688797 111.34729426002765 14.209041104771785Q110.46743170816043 14.700142634854771 110.1737011583679 15.850255013831259H107.24304114799446Q107.32810338865836 14.339957209543568 108.11515063105116 13.329400069156293Q108.90219787344397 12.318842928769017 110.2755986341632 11.813121326071922Q111.64899939488242 11.307399723374827 113.45479987897647 11.307399723374827Q115.54812845781466 11.307399723374827 116.86792228561549 11.858753673928078Q118.18771611341631 12.410107624481327 118.80973374827109 13.454556751383127Q119.43175138312586 14.499005878284924 119.43175138312586 15.978734439834025V26.25H116.52811635546334L116.25210710580912 23.619272994467497Q115.46040802213 25.267353907330566 114.2504862551867 25.900447354771785Q113.04056448824342 26.533540802213 111.48463433609957 26.533540802213ZM112.6028483748271 24.189012793914245Q113.24568853734439 24.189012793914245 113.8688137534578 23.957528310857537Q114.49193896957122 23.72604382780083 114.99633147475794 23.325099412171507Q115.50072397994467 22.924154996542185 115.80575185857538 22.4261864626556Q116.11077973720607 21.92821792876902 116.11831128976486 21.39436376210235V19.072873443983404L114.31561203319501 19.099455394190873Q112.98562845781466 19.119391856846473 111.98946987378976 19.39207836272476Q110.99331128976486 19.664764868603044 110.43841307918395 20.251118386929463Q109.88351486860303 20.837471905255878 109.88351486860303 21.819674965421854Q109.88351486860303 22.934344744121717 110.65948629840939 23.56167876901798Q111.43545772821575 24.189012793914245 112.6028483748271 24.189012793914245ZM122.94588520055325 26.25V11.590940525587829H126.25622406639005V14.768369640387276Q126.61640949170125 13.678066649377593 127.27386972683264 12.905417963347166Q127.93132996196404 12.132769277316736 128.82315439142462 11.72008450034578Q129.7149788208852 11.307399723374827 130.76363675656984 11.307399723374827Q131.02236773858922 11.307399723374827 131.25850406293222 11.33730441735823Q131.49464038727524 11.367209111341632 131.62090465076074 11.440309474412171V14.743559820193637Q131.45875475449515 14.669573392116183 131.21065655255876 14.642991441908713Q130.9625583506224 14.616409491701244 130.77869986168741 14.608877939142461Q129.711877593361 14.526030860995851 128.89536868948824 14.693718663554634Q128.0788597856155 14.861406466113417 127.51953125 15.266338174273859Q126.96020271438451 15.671269882434302 126.67710494467497 16.29018628976487Q126.39400717496542 16.909102697095435 126.39400717496542 17.729598893499308V26.25Z"
          fill={dark ? "#FFFFFF" : "#141414"}
        />
      </Box>
    </Box>
  );
}

const NavList = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  overflowX: "auto",
  scrollbarWidth: "none",
  "&::-webkit-scrollbar": { display: "none" },
  [theme.breakpoints.down("xl")]: { gap: "0.125rem" },
}));

const NavItem = styled(ListItemButton, { shouldForwardProp: (p) => p !== "active" })<{ active?: boolean }>(
  ({ theme, active }) => ({
    display: "flex",
    alignItems: "center",
    gap: "0.25rem",
    // The nav icons carry ~0.25rem of built-in side space, so the right side gets that much more
    // padding to look even; the caret has its own built-in space and gives some of it back.
    padding: "0.5rem 1rem 0.5rem 0.75rem",
    borderRadius: "3.125rem",
    whiteSpace: "nowrap",
    "& > .MuiSvgIcon-root:last-child": { marginRight: "-0.1875rem" },
    backgroundColor: active ? theme.palette.sidebar.primary : "transparent",
    color: active ? theme.palette.sidebar.white : theme.palette.sidebar.subText,
    transition: "none",
    "&:hover": { backgroundColor: active ? theme.palette.sidebar.primary : theme.palette.overlay.info08 },
    [theme.breakpoints.down("xl")]: { padding: "0.5rem 0.75rem 0.5rem 0.5rem" },
  }),
);

const MobileNavItem = styled(ButtonBase, { shouldForwardProp: (p) => p !== "active" && p !== "indented" })<{
  active?: boolean;
  indented?: boolean;
}>(({ theme, active, indented }) => ({
  position: "relative",
  flex: "0 0 auto",
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  textAlign: "left",
  gap: "16px",
  width: "100%",
  height: indented ? "46px" : "50px",
  padding: indented ? "0 20px 0 64px" : "0 20px 0 28px",
  borderRadius: 0,
  whiteSpace: "nowrap",
  backgroundColor: "transparent",
  color: active ? "#FFFFFF" : "rgba(255, 255, 255, 0.78)",
  transition: "background-color 140ms ease, color 140ms ease",
  "&.Mui-focusVisible": {
    backgroundColor: "transparent",
  },
  "@media (hover: hover)": {
    "&:hover": {
      backgroundColor: theme.palette.mode === "dark" ? "rgba(255, 255, 255, 0.045)" : theme.palette.overlay.info08,
      color: theme.palette.sidebar.heading,
    },
  },
  "&:active": {
    backgroundColor: theme.palette.mode === "dark" ? "rgba(255, 255, 255, 0.07)" : theme.palette.overlay.info08,
  },
  ...(active && {
    "&::before": {
      content: '""',
      position: "absolute",
      left: "12px",
      top: "50%",
      transform: "translateY(-50%)",
      width: "2.5px",
      height: "22px",
      borderRadius: "999px",
      backgroundColor: theme.palette.primary.main,
    },
  }),
}));

const MobileNavIconSlot = styled(Box)({
  width: "20px",
  height: "20px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
});

const NavIconImg = styled("img")({ width: "1.25rem", height: "1.25rem" });

const RightCluster = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "0.75rem",
  flexShrink: 0,
  [theme.breakpoints.down("md")]: { gap: "0.5rem" },
}));

const CircleIconButton = styled(IconButton, { shouldForwardProp: (p) => p !== "bordered" })<{ bordered?: boolean }>(
  ({ theme, bordered }) => {
    const dark = theme.palette.mode === "dark";
    const bg = dark ? theme.palette.surfaceBg.section : theme.palette.grey[800];
    const hover = dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[300];
    const line = dark ? theme.palette.overlay.white08 : theme.palette.border.main600;
    return {
      width: "2.75rem",
      height: "2.75rem",
      minWidth: "2.75rem",
      flexShrink: 0,
      padding: 0,
      borderRadius: "50%",
      backgroundColor: bordered ? "transparent" : bg,
      borderTop: `0.0625rem solid ${line}`,
      borderBottom: `0.0625rem solid ${line}`,
      "&:hover": { backgroundColor: hover },
    };
  },
);

const SearchTrigger = styled(ButtonBase)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  const bg = dark ? theme.palette.surfaceBg.section : theme.palette.grey[800];
  const hover = dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[300];
  const line = dark ? theme.palette.overlay.white08 : theme.palette.border.main600;
  return {
    display: "inline-flex",
    alignItems: "center",
    height: "2.5rem",
    flexShrink: 0,
    borderRadius: "999rem",
    backgroundColor: bg,
    borderTop: `0.0625rem solid ${line}`,
    borderBottom: `0.0625rem solid ${line}`,
    transition: "background-color 150ms ease",
    overflow: "hidden",
    "&:hover": { backgroundColor: hover },
  };
});

const MobileMenuButton = styled(IconButton)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  const bg = dark ? theme.palette.surfaceBg.section : theme.palette.grey[800];
  const hover = dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[300];
  const line = dark ? theme.palette.overlay.white08 : theme.palette.border.main600;
  return {
    display: "none",
    width: "2.75rem",
    height: "2.75rem",
    minWidth: "2.75rem",
    padding: 0,
    flexShrink: 0,
    borderRadius: "50%",
    backgroundColor: bg,
    border: `0.0625rem solid ${line}`,
    color: theme.palette.sidebar.heading,
    "&:hover": { backgroundColor: hover },
    [theme.breakpoints.down("lg")]: { display: "inline-flex" },
  };
});

/** Staggered 3-line left-aligned menu icon (top & middle full, bottom half). */
function StaggeredMenuIcon() {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden>
      <line x1="3.5" y1="6.5" x2="20.5" y2="6.5" />
      <line x1="3.5" y1="12" x2="20.5" y2="12" />
      <line x1="3.5" y1="17.5" x2="12.5" y2="17.5" />
    </svg>
  );
}

const DesktopOnly = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  flex: "0 1 auto",
  minWidth: 0,
  [theme.breakpoints.down("lg")]: { display: "none" },
}));

const MobileDrawerList = styled(Box)(({ theme }) => ({
  padding: "16px 0 32px",
  display: "flex",
  flexDirection: "column",
  alignItems: "stretch",
  justifyContent: "flex-start",
  gap: "2px",
  backgroundColor: theme.palette.surfaceBg.main,
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
}));

type NavEntry = { title: string; value: string; lightIcon: string; darkIcon: string; IconComponent?: SvgIconComponent };
type SubEntry = { title: string; subtitle: string; path: string; Icon: SvgIconComponent | typeof SwapDropdownIcon | typeof BridgeDropdownIcon };

/** Bridge's own icon, the one it had as a top-level nav item (light artwork on dark, and vice versa). */
function BridgeDropdownIcon({ sx }: { sx?: SxProps<Theme> }) {
  const theme = useTheme();
  const src = theme.palette.mode === "dark" ? "/assets/nav/bridgeIconLight.svg" : "/assets/nav/bridgeIconDark.svg";
  return <Box component="img" src={src} alt="" sx={[{ width: "1.25rem", height: "1.25rem", flexShrink: 0, opacity: 0.85 }, ...(Array.isArray(sx) ? sx : [sx])]} />;
}

const ALL_NAV: NavEntry[] = [
  {
    title: "Explore",
    value: "/explore",
    lightIcon: "/assets/nav/dashboardIcon.svg",
    darkIcon: "/assets/nav/dashboardDarkIcon.svg",
    IconComponent: PublicOutlinedIcon,
  },
  { title: "Portfolio", value: "/portfolio", lightIcon: "/assets/nav/dashboardIcon.svg", darkIcon: "/assets/nav/dashboardDarkIcon.svg" },
  {
    title: "Discover",
    value: "/discover",
    lightIcon: "/assets/nav/dashboardIcon.svg",
    darkIcon: "/assets/nav/dashboardDarkIcon.svg",
    IconComponent: TravelExploreOutlinedIcon,
  },
  { title: "Trade", value: "/trade", lightIcon: "/assets/nav/tradeSwapLightIcon.svg", darkIcon: "/assets/nav/tradeSwapDarkIcon.svg" },
  { title: "Earn", value: "/earn", lightIcon: "/assets/nav/earnLightIcon.svg", darkIcon: "/assets/nav/earnDarkIcon.svg" },
  {
    title: "Automations",
    value: "/automations",
    lightIcon: "/assets/nav/dashboardIcon.svg",
    darkIcon: "/assets/nav/dashboardDarkIcon.svg",
    IconComponent: AutoModeOutlinedIcon,
  },
];

// Home, Discover and Automations are listed only when they are enabled (lib/features.ts).
const NAV = ALL_NAV.filter(
  (n) => (EXPLORE_ENABLED || n.value !== "/explore") && (DISCOVER_ENABLED || n.value !== "/discover") && (AUTOMATIONS_ENABLED || n.value !== "/automations"),
);

const TRADE_ITEMS: SubEntry[] = [
  { title: "Swap", subtitle: "Best route across Stellar DEXs", path: "/trade/dex", Icon: SwapDropdownIcon },
  { title: "Bridge", subtitle: "Bring funds from other chains", path: "/trade/bridge", Icon: BridgeDropdownIcon },
  { title: "Perps", subtitle: "Perpetual futures on Zenex", path: "/trade/perps", Icon: DerivativesDropdownIcon },
  ...(PREDICT_ENABLED ? [{ title: "Predict", subtitle: "Bet on real-world outcomes", path: "/trade/predict", Icon: PredictDropdownIcon }] : []),
];

const EARN_ITEMS: SubEntry[] = [
  { title: "Lend & Borrow", subtitle: "Lend or borrow with ease.", path: "/earn/lending&borrow", Icon: HandshakeOutlinedIcon },
  { title: "Pools", subtitle: "Provide liquidity to DEX pools.", path: "/earn/pools", Icon: WaterOutlinedIcon },
  { title: "Vaults", subtitle: "Automated yield strategies.", path: "/earn/vaults", Icon: SavingsOutlinedIcon },
];

const menuPaperSx = (theme: Theme, minWidth: string) => ({
  pointerEvents: "auto",
  mt: "0.5rem",
  mb: "0.5rem",
  minWidth,
  backgroundColor: theme.palette.overlay.white08,
  backgroundImage: "none",
  border: `0.0625rem solid ${theme.palette.overlay.white08}`,
  borderRadius: "1.25rem",
  backdropFilter: "blur(2.6875rem)",
  WebkitBackdropFilter: "blur(2.6875rem)",
  boxShadow: `0 0 1.25rem ${theme.palette.shadow.heavy}`,
});

type HoverTimer = React.MutableRefObject<ReturnType<typeof setTimeout> | null>;

function TypedSearchQuery({ active }: { active: boolean }) {
  const { text, word } = useTypewriterState(SEARCH_TOPICS, active);
  const isBlue = HIGHLIGHT_SEARCH_TOPICS.has(word);
  return (
    <Typography
      noWrap
      sx={{
        lineHeight: "1.5rem",
        fontSize: "0.875rem",
        fontWeight: 500,
        color: isBlue ? "primary.main" : "sidebar.heading",
        textAlign: "left",
      }}
    >
      {text}
    </Typography>
  );
}

export default function Header() {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up("md"));
  const router = useRouter();
  const pathname = usePathname();
  const { isDarkMode } = useThemeMode();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [earnAnchor, setEarnAnchor] = useState<HTMLElement | null>(null);
  const [tradeAnchor, setTradeAnchor] = useState<HTMLElement | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    const onOpenSearch = () => setSearchOpen(true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("seidar:open-search", onOpenSearch);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("seidar:open-search", onOpenSearch);
    };
  }, []);

  const earnTimer: HoverTimer = useRef(null);
  const tradeTimer: HoverTimer = useRef(null);

  const scheduleClose = (timer: HoverTimer, close: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(close, 150);
  };
  const cancelClose = (timer: HoverTimer) => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const isActive = useCallback(
    (value: string) => {
      // Home owns the token pages it links to; Portfolio also answers its old /dashboard path.
      // Token pages (/token) are their own page: no nav item lights up for them.
      if (value === "/") return pathname === "/";
      if (value === "/portfolio")
        return pathname.startsWith("/portfolio") || pathname.startsWith("/dashboard") || pathname === "/";
      if (value === "/trade")
        return pathname.startsWith("/trade");
      return pathname.startsWith(value);
    },
    [pathname],
  );

  const navigate = (value: string) => {
    const alreadyThere = value === "/portfolio" ? pathname === "/" || pathname === "/portfolio" : pathname === value;
    if (!alreadyThere) router.push(value);
    setDrawerOpen(false);
  };

  const activeSubLabel = (value: string) => {
    if (value === "/trade") return TRADE_ITEMS.find((i) => pathname.startsWith(i.path))?.title ?? null;
    if (value === "/earn") return EARN_ITEMS.find((i) => pathname.startsWith(i.path))?.title ?? null;
    return null;
  };

  const subMenu = (
    anchor: HTMLElement | null,
    close: () => void,
    timer: HoverTimer,
    items: SubEntry[],
    selected: (path: string) => boolean,
  ) => (
    <Menu
      anchorEl={anchor}
      open={!!anchor}
      onClose={close}
      anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      transformOrigin={{ vertical: "top", horizontal: "left" }}
      slotProps={{
        root: { sx: { pointerEvents: "none" } },
        paper: {
          elevation: 0,
          onMouseEnter: () => cancelClose(timer),
          onMouseLeave: () => scheduleClose(timer, close),
          sx: menuPaperSx(theme, "15rem"),
        },
        list: { sx: { padding: "0.5rem", display: "flex", flexDirection: "column", gap: "0.5rem" } },
      }}
    >
      {items.map(({ title, subtitle, path, Icon }) => {
        const active = selected(path);
        return (
          <Box key={path}>
            <MenuItem
              selected={active}
              onClick={() => {
                router.push(path);
                close();
              }}
              sx={{
                gap: "0.5rem",
                padding: "0.75rem",
                minHeight: 0,
                alignItems: "flex-start",
                borderRadius: "0.5rem",
                "&:hover": { backgroundColor: theme.palette.overlay.white04 },
                "&.Mui-selected, &.Mui-selected:hover": { backgroundColor: theme.palette.overlay.white04 },
              }}
            >
              <Icon sx={{ fontSize: "1.25rem", color: theme.palette.sidebar.subText, mt: "0.125rem" }} />
              <Box sx={{ display: "flex", flexDirection: "column" }}>
                <Typography variant="subtitle1" color={theme.palette.sidebar.subText}>
                  {title}
                </Typography>
                <Typography variant="subtitle3" color={theme.palette.grey[200]}>
                  {subtitle}
                </Typography>
              </Box>
            </MenuItem>
          </Box>
        );
      })}
    </Menu>
  );

  const navIcon = (item: NavEntry, active: boolean, size = "1.25rem") =>
    item.IconComponent ? (
      <item.IconComponent
        sx={{ fontSize: size, color: active ? theme.palette.sidebar.white : theme.palette.sidebar.subText }}
      />
    ) : (
      <NavIconImg src={isDarkMode || active ? item.lightIcon : item.darkIcon} alt="" sx={{ width: size, height: size }} />
    );

  const hasMobileBottomSearch =
    pathname === "/" ||
    pathname.startsWith("/portfolio") ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/profile") ||
    pathname.startsWith("/earn") ||
    pathname.startsWith("/token") ||
    pathname.startsWith("/trade/perps");

  return (
    <>
      <Root position="fixed" className="mui-fixed">
        <DesktopOnly>
          <SeidarBrandLogo
            dark={isDarkMode}
            size="desktop"
            clickable={pathname !== "/"}
            onClick={() => pathname !== "/" && router.push("/")}
          />
          <NavGroup>
            <NavList>
              {NAV.map((item) => {
                const active = isActive(item.value);
                const isEarn = item.value === "/earn";
                const isTrade = item.value === "/trade";
                const sub = active ? activeSubLabel(item.value) : null;
                const open = (isEarn && earnAnchor) || (isTrade && tradeAnchor);
                return (
                  <NavItem
                    key={item.value}
                    active={active}
                    onMouseEnter={(e) => {
                      if (isEarn) {
                        cancelClose(earnTimer);
                        setEarnAnchor(e.currentTarget);
                      } else if (isTrade) {
                        cancelClose(tradeTimer);
                        setTradeAnchor(e.currentTarget);
                      }
                    }}
                    onMouseLeave={() => {
                      if (isEarn) scheduleClose(earnTimer, () => setEarnAnchor(null));
                      else if (isTrade) scheduleClose(tradeTimer, () => setTradeAnchor(null));
                    }}
                    onClick={(e) => {
                      if (isEarn) setEarnAnchor(e.currentTarget);
                      else if (isTrade) setTradeAnchor(e.currentTarget);
                      else navigate(item.value);
                    }}
                  >
                    {navIcon(item, active)}
                    <Typography
                      variant="body1"
                      sx={{ color: active ? theme.palette.sidebar.white : theme.palette.sidebar.subText }}
                    >
                      {item.title}
                    </Typography>
                    {sub && (
                      <>
                        <Box
                          sx={{
                            width: "0.25rem",
                            height: "0.25rem",
                            borderRadius: "50%",
                            backgroundColor: theme.palette.sidebar.white,
                            flexShrink: 0,
                          }}
                        />
                        <Typography
                          sx={{
                            fontSize: "0.625rem",
                            fontWeight: 400,
                            letterSpacing: "-0.02em",
                            color: theme.palette.sidebar.white,
                          }}
                        >
                          {sub}
                        </Typography>
                      </>
                    )}
                    {(isEarn || isTrade) && (
                      <KeyboardArrowDownRoundedIcon
                        sx={{
                          fontSize: "1rem",
                          color: active ? theme.palette.sidebar.white : theme.palette.sidebar.subText,
                          transition: "transform 0.2s ease",
                          transform: open ? "rotate(180deg)" : "rotate(0deg)",
                        }}
                      />
                    )}
                  </NavItem>
                );
              })}
            </NavList>
          </NavGroup>
        </DesktopOnly>

        <MobileMenuButton onClick={() => setDrawerOpen(true)} aria-label="Open menu">
          <StaggeredMenuIcon />
        </MobileMenuButton>

        <RightCluster>
          <SearchTrigger
            aria-label="Search"
            onClick={() => setSearchOpen(true)}
            sx={{
              display: hasMobileBottomSearch ? { xs: "none", sm: "inline-flex" } : "inline-flex",
              width: { xs: "2.75rem", sm: "14.5rem", xl: "15.5rem" },
              px: { xs: 0, sm: "0.875rem" },
              justifyContent: { xs: "center", sm: "flex-start" },
              gap: "0.5rem",
            }}
          >
            <Box
              sx={{
                display: "inline-flex",
                color: { xs: theme.palette.sidebar.heading, sm: theme.palette.grey[200] },
                flexShrink: 0,
              }}
            >
              <SearchIcon size="1.125rem" />
            </Box>
            <Box
              sx={{
                display: { xs: "none", sm: "flex" },
                alignItems: "center",
                gap: "0.3125rem",
                minWidth: 0,
                flex: 1,
                overflow: "hidden",
              }}
            >
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", flexShrink: 0, lineHeight: "1.5rem" }}>
                Search
              </Typography>
              <Box
                aria-hidden
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  flex: 1,
                  minWidth: 0,
                  height: "1.5rem",
                  overflow: "hidden",
                }}
              >
                <TypedSearchQuery active={!searchOpen} />
                <Box
                  component="span"
                  sx={{
                    width: "0.09375rem",
                    height: "0.9375rem",
                    ml: "0.125rem",
                    backgroundColor: "sidebar.heading",
                    flexShrink: 0,
                    "@keyframes seidarCaret": {
                      "0%, 49%": { opacity: 1 },
                      "50%, 100%": { opacity: 0 },
                    },
                    animation: "seidarCaret 1s steps(1) infinite",
                    "@media (prefers-reduced-motion: reduce)": { animation: "none" },
                  }}
                />
              </Box>
            </Box>
          </SearchTrigger>
          <Tooltip title="Feedback" arrow placement="bottom">
            <CircleIconButton onClick={() => setFeedbackOpen(true)} aria-label="Send feedback" sx={{ color: theme.palette.sidebar.heading }}>
              <FeedbackOutlinedIcon sx={{ fontSize: "1.55rem" }} />
            </CircleIconButton>
          </Tooltip>
          <HeaderWallet
            onOpenSettings={() => {
              if (isDesktop) setSettingsOpen(true);
              else navigate("/settings");
            }}
          />
        </RightCluster>


        {subMenu(earnAnchor, () => setEarnAnchor(null), earnTimer, EARN_ITEMS, (p) => pathname.startsWith(p))}
        {subMenu(tradeAnchor, () => setTradeAnchor(null), tradeTimer, TRADE_ITEMS, (p) => pathname.startsWith(p))}

      </Root>

      <Drawer
        anchor="left"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        ModalProps={{ keepMounted: true }}
        slotProps={{
          backdrop: {
            sx: {
              backgroundColor: "rgba(0, 0, 0, 0.62)",
            },
          },
        }}
        sx={{
          display: { xs: "block", lg: "none" },
          zIndex: (t) => t.zIndex.modal + 10,
          "& .MuiDrawer-paper": {
            width: "75vw",
            minWidth: "260px",
            maxWidth: "340px",
            backgroundColor: theme.palette.surfaceBg.main,
            backgroundImage: "none",
            borderRight: `1px solid ${isDarkMode ? "rgba(255, 255, 255, 0.08)" : theme.palette.border.main600}`,
            boxShadow: "none",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          },
        }}
      >
        <Box
          sx={{
            height: "72px",
            px: "24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: "transparent",
            borderBottom: `1px solid ${isDarkMode ? "rgba(255, 255, 255, 0.08)" : theme.palette.border.main600}`,
            flexShrink: 0,
          }}
        >
          <SeidarBrandLogo dark={isDarkMode} size="drawer" clickable onClick={() => navigate("/")} />
          <IconButton
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
            sx={{
              width: "32px",
              height: "32px",
              p: 0,
              color: "rgba(255, 255, 255, 0.56)",
              "&:hover": { color: theme.palette.sidebar.heading, backgroundColor: "rgba(255, 255, 255, 0.05)" },
            }}
          >
            <CloseRoundedIcon sx={{ fontSize: "18px" }} />
          </IconButton>
        </Box>
        <MobileDrawerList>
          {NAV.map((item) => {
            if (item.value === "/trade") {
              return (
                <Box key={item.value} sx={{ display: "flex", flexDirection: "column", flex: "0 0 auto", mt: "22px" }}>
                  <Typography
                    sx={{
                      px: "28px",
                      pb: "8px",
                      fontSize: "12px",
                      fontWeight: 500,
                      letterSpacing: "0.14em",
                      textTransform: "uppercase",
                      color: "rgba(255, 255, 255, 0.48)",
                    }}
                  >
                    {item.title}
                  </Typography>
                  {TRADE_ITEMS.map((sub) => {
                    const SubIcon = sub.Icon;
                    const active = pathname === sub.path || pathname.startsWith(`${sub.path}/`) || pathname.startsWith(`${sub.path}?`);
                    return (
                      <MobileNavItem key={sub.path} disableRipple active={active} indented onClick={() => navigate(sub.path)}>
                        <MobileNavIconSlot>
                          <SubIcon
                            sx={{
                              fontSize: "20px",
                              width: "20px",
                              height: "20px",
                              color: active ? "#FFFFFF" : "rgba(255, 255, 255, 0.72)",
                              ...(sub.Icon === BridgeDropdownIcon ? { opacity: active ? 1 : 0.72 } : {}),
                            }}
                          />
                        </MobileNavIconSlot>
                        <Typography
                          sx={{
                            fontSize: "16px",
                            fontWeight: active ? 500 : 400,
                            lineHeight: "22px",
                            color: active ? "#FFFFFF" : "rgba(255, 255, 255, 0.78)",
                          }}
                        >
                          {sub.title}
                        </Typography>
                      </MobileNavItem>
                    );
                  })}
                </Box>
              );
            }
            if (item.value === "/earn") {
              return (
                <Box key={item.value} sx={{ display: "flex", flexDirection: "column", flex: "0 0 auto", mt: "22px" }}>
                  <Typography
                    sx={{
                      px: "28px",
                      pb: "8px",
                      fontSize: "12px",
                      fontWeight: 500,
                      letterSpacing: "0.14em",
                      textTransform: "uppercase",
                      color: "rgba(255, 255, 255, 0.48)",
                    }}
                  >
                    {item.title}
                  </Typography>
                  {EARN_ITEMS.map((sub) => {
                    const SubIcon = sub.Icon;
                    const active = pathname === sub.path || pathname.startsWith(`${sub.path}/`) || pathname.startsWith(`${sub.path}?`);
                    return (
                      <MobileNavItem key={sub.path} disableRipple active={active} indented onClick={() => navigate(sub.path)}>
                        <MobileNavIconSlot>
                          <SubIcon
                            sx={{
                              fontSize: "20px",
                              width: "20px",
                              height: "20px",
                              color: active ? "#FFFFFF" : "rgba(255, 255, 255, 0.72)",
                            }}
                          />
                        </MobileNavIconSlot>
                        <Typography
                          sx={{
                            fontSize: "16px",
                            fontWeight: active ? 500 : 400,
                            lineHeight: "22px",
                            color: active ? "#FFFFFF" : "rgba(255, 255, 255, 0.78)",
                          }}
                        >
                          {sub.title}
                        </Typography>
                      </MobileNavItem>
                    );
                  })}
                </Box>
              );
            }
            const active = isActive(item.value);
            return (
              <MobileNavItem key={item.value} disableRipple active={active} onClick={() => navigate(item.value)}>
                <MobileNavIconSlot sx={{ opacity: active ? 1 : 0.78 }}>{navIcon(item, active, "20px")}</MobileNavIconSlot>
                <Typography
                  sx={{
                    fontSize: "16px",
                    fontWeight: active ? 500 : 400,
                    lineHeight: "22px",
                    color: active ? "#FFFFFF" : "rgba(255, 255, 255, 0.78)",
                  }}
                >
                  {item.title}
                </Typography>
              </MobileNavItem>
            );
          })}
        </MobileDrawerList>
      </Drawer>

      <SearchDialog
        open={searchOpen}
        handleClose={() => setSearchOpen(false)}
        onOpenSettings={() => {
          if (isDesktop) setSettingsOpen(true);
          else navigate("/settings");
        }}
      />
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}
