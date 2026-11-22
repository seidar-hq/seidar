"use client";

import { useCallback, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import ListItemButton from "@mui/material/ListItemButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled, useTheme, type SxProps, type Theme } from "@mui/material/styles";
import type { SvgIconComponent } from "@mui/icons-material";
import FeedbackOutlinedIcon from "@mui/icons-material/FeedbackOutlined";
import WaterOutlinedIcon from "@mui/icons-material/WaterOutlined";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import MenuRoundedIcon from "@mui/icons-material/MenuRounded";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import PublicOutlinedIcon from "@mui/icons-material/PublicOutlined";
import { AUTOMATIONS_ENABLED, DISCOVER_ENABLED, EXPLORE_ENABLED } from "@/lib/features";
import TravelExploreOutlinedIcon from "@mui/icons-material/TravelExploreOutlined";
import AutoModeOutlinedIcon from "@mui/icons-material/AutoModeOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import HeaderWallet from "@/components/wallet/HeaderWallet";
import { DerivativesDropdownIcon, PredictDropdownIcon, SearchIcon, SwapDropdownIcon } from "@/components/icons/HeaderIcons";
import { useThemeMode } from "@/theme/ThemeModeContext";
import NotificationButton from "./NotificationButton";
import FeedbackDialog from "./FeedbackDialog";
import SearchDialog from "./SearchDialog";

const Root = styled(AppBar)(({ theme }) => ({
  position: "fixed",
  top: 0,
  zIndex: theme.zIndex.appBar,
  width: "100%",
  height: "5.5rem",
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
  [theme.breakpoints.down("sm")]: { padding: "0 1rem", height: "5rem" },
}));

const NavPill = styled(Box)(({ theme }) => {
  const line = theme.palette.mode === "light" ? theme.palette.border.main600 : theme.palette.overlay.white08;
  return {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    padding: "0.5rem",
    marginLeft: "1rem",
    borderRadius: "3.125rem",
    backgroundColor: theme.palette.surfaceBg.section,
    borderTop: `0.0625rem solid ${line}`,
    borderBottom: `0.0625rem solid ${line}`,
    minWidth: 0,
    flex: "0 1 auto",
    [theme.breakpoints.down("xl")]: { marginLeft: "0.5rem" },
  };
});

// Logo width sized for the 134px-wide Seidar wordmark.
const Logo = styled("img")({ height: "auto", width: "6.9rem", flexShrink: 0 });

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

const MobileNavItem = styled(ListItemButton, { shouldForwardProp: (p) => p !== "active" })<{ active?: boolean }>(
  ({ theme, active }) => ({
    display: "flex",
    alignItems: "center",
    gap: "0.875rem",
    width: "100%",
    minHeight: "unset",
    padding: "0.875rem 1.125rem",
    borderRadius: "999rem",
    maxHeight: "4rem",
    whiteSpace: "nowrap",
    backgroundColor: active ? theme.palette.sidebar.primary : "transparent",
    color: active ? theme.palette.sidebar.white : theme.palette.sidebar.subText,
    "&:hover": { backgroundColor: active ? theme.palette.sidebar.primary : theme.palette.overlay.info08 },
  }),
);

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
    const bg = dark ? theme.palette.overlay.white08 : theme.palette.grey[800];
    const hover = dark ? theme.palette.overlay.white20 : theme.palette.grey[300];
    const line = dark ? theme.palette.overlay.white08 : theme.palette.border.main600;
    return {
      width: "2.75rem",
      height: "2.75rem",
      minWidth: "2.75rem",
      flexShrink: 0,
      padding: "0.625rem",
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
  const bg = dark ? theme.palette.overlay.white08 : theme.palette.grey[800];
  const hover = dark ? theme.palette.overlay.white20 : theme.palette.grey[300];
  const line = dark ? theme.palette.overlay.white08 : theme.palette.border.main600;
  return {
    display: "inline-flex",
    alignItems: "center",
    height: "2.75rem",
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

const SEARCH_TOPICS = [
  "tokens",
  "perps",
  "traders",
  "predictions",
  "lending markets",
  "vaults",
  "anything",
  "everything",
] as const;
const SEARCH_SLIDES = [...SEARCH_TOPICS, SEARCH_TOPICS[0]] as const;

const MobileMenuButton = styled(IconButton)(({ theme }) => ({
  display: "none",
  color: theme.palette.sidebar.heading,
  [theme.breakpoints.down("lg")]: { display: "inline-flex" },
}));

const DesktopOnly = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  flex: "0 1 auto",
  minWidth: 0,
  [theme.breakpoints.down("lg")]: { display: "none" },
}));

const MobileDrawerList = styled(Box)(({ theme }) => ({
  padding: "1rem",
  display: "flex",
  flexDirection: "column",
  gap: "0.25rem",
  backgroundColor: theme.palette.surfaceBg.main,
  height: "100%",
  justifyContent: "flex-start",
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
  { title: "Predict", subtitle: "Bet on real-world outcomes", path: "/trade/predict", Icon: PredictDropdownIcon },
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

export default function Header() {
  const theme = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const { isDarkMode } = useThemeMode();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [earnAnchor, setEarnAnchor] = useState<HTMLElement | null>(null);
  const [tradeAnchor, setTradeAnchor] = useState<HTMLElement | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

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
      // Home owns the asset pages it links to; Portfolio also answers its old /dashboard path.
      // Token pages (/asset) are their own page: no nav item lights up for them.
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
    if (!isActive(value)) router.push(value);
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

  const logoSrc = isDarkMode ? "/assets/seidarLogoDark.svg" : "/assets/seidarLogo.svg";

  return (
    <>
      <Root position="fixed" className="mui-fixed">
        <DesktopOnly>
          <Logo
            src={logoSrc}
            alt="Seidar"
            onClick={() => pathname !== "/" && router.push("/")}
            sx={{ cursor: pathname === "/" ? "default" : "pointer" }}
          />
          <NavPill>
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
          </NavPill>
        </DesktopOnly>

        <MobileMenuButton onClick={() => setDrawerOpen(true)} aria-label="Open menu">
          <MenuRoundedIcon />
        </MobileMenuButton>

        <RightCluster>
          <SearchTrigger
            aria-label="Search"
            onClick={() => setSearchOpen(true)}
            sx={{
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
                  position: "relative",
                  height: "1.5rem",
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  maskImage: "linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)",
                  WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)",
                }}
              >
                <Box
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    "@keyframes seidarSearchRoll": {
                      "0%, 9.5%": { transform: "translate3d(0, 0, 0)" },
                      "12.5%, 22%": { transform: "translate3d(0, -1.5rem, 0)" },
                      "25%, 34.5%": { transform: "translate3d(0, -3rem, 0)" },
                      "37.5%, 47%": { transform: "translate3d(0, -4.5rem, 0)" },
                      "50%, 59.5%": { transform: "translate3d(0, -6rem, 0)" },
                      "62.5%, 72%": { transform: "translate3d(0, -7.5rem, 0)" },
                      "75%, 84.5%": { transform: "translate3d(0, -9rem, 0)" },
                      "87.5%, 97%": { transform: "translate3d(0, -10.5rem, 0)" },
                      "100%": { transform: "translate3d(0, -12rem, 0)" },
                    },
                    animation: "seidarSearchRoll 22.4s cubic-bezier(0.22, 1, 0.36, 1) infinite",
                    willChange: "transform",
                    "@media (prefers-reduced-motion: reduce)": { animation: "none" },
                  }}
                >
                  {SEARCH_SLIDES.map((topic, idx) => (
                    <Typography
                      key={`${topic}-${idx}`}
                      noWrap
                      sx={{
                        height: "1.5rem",
                        lineHeight: "1.5rem",
                        fontSize: "0.875rem",
                        fontWeight: 500,
                        color: "sidebar.heading",
                        textAlign: "left",
                      }}
                    >
                      {topic}
                    </Typography>
                  ))}
                </Box>
              </Box>
            </Box>
          </SearchTrigger>
          <Tooltip title="Feedback" arrow placement="bottom">
            <CircleIconButton onClick={() => setFeedbackOpen(true)} aria-label="Send feedback" sx={{ color: theme.palette.sidebar.heading }}>
              <FeedbackOutlinedIcon sx={{ fontSize: "1.25rem" }} />
            </CircleIconButton>
          </Tooltip>
          <NotificationButton />
          <Tooltip title="Settings" arrow placement="bottom">
            <CircleIconButton
              aria-label="Settings"
              onClick={() => navigate("/settings")}
              sx={
                isActive("/settings")
                  ? {
                      backgroundColor: theme.palette.sidebar.primary,
                      color: theme.palette.sidebar.white,
                      "&:hover": { backgroundColor: theme.palette.sidebar.primary },
                    }
                  : { color: theme.palette.sidebar.heading }
              }
            >
              <SettingsOutlinedIcon sx={{ fontSize: "1.25rem" }} />
            </CircleIconButton>
          </Tooltip>
          <HeaderWallet />
        </RightCluster>


        {subMenu(earnAnchor, () => setEarnAnchor(null), earnTimer, EARN_ITEMS, (p) => pathname.startsWith(p))}
        {subMenu(tradeAnchor, () => setTradeAnchor(null), tradeTimer, TRADE_ITEMS, (p) => pathname.startsWith(p))}

      </Root>

      <Drawer
        anchor="left"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: "block", lg: "none" },
          "& .MuiDrawer-paper": {
            width: "min(20rem, 85vw)",
            backgroundColor: theme.palette.surfaceBg.main,
            backgroundImage: "none",
            borderRight: 0,
          },
        }}
      >
        <Toolbar sx={{ pt: "1rem", backgroundColor: "transparent" }}>
          <Box component="img" src={logoSrc} alt="Seidar" sx={{ width: "9.4rem" }} />
        </Toolbar>
        <MobileDrawerList>
          {NAV.map((item) => {
            const active = isActive(item.value);
            return (
              <MobileNavItem key={item.value} active={active} onClick={() => navigate(item.value)}>
                {navIcon(item, active, "1.75rem")}
                <Typography
                  sx={{
                    fontSize: "1.25rem",
                    fontWeight: 500,
                    color: active ? theme.palette.sidebar.white : theme.palette.sidebar.subText,
                  }}
                >
                  {item.title}
                </Typography>
              </MobileNavItem>
            );
          })}
        </MobileDrawerList>
      </Drawer>

      <SearchDialog open={searchOpen} handleClose={() => setSearchOpen(false)} />
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </>
  );
}
