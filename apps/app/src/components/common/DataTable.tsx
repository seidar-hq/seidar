"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRoundedIcon from "@mui/icons-material/KeyboardArrowUpRounded";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";

export type Column<Row> = {
  id: string;
  header: React.ReactNode;
  cell?: (row: Row) => React.ReactNode;
  accessor?: keyof Row;
  align?: "left" | "center" | "right";
  /** Makes the header sortable (click toggles descending / ascending). */
  sortValue?: (row: Row) => number | string | null | undefined;
  width?: string;
};

export function EmptyState({
  message = "No records to display",
  minHeight = "12.500rem",
  padding = "1.500rem",
}: {
  message?: string;
  minHeight?: string;
  padding?: string;
}) {
  const theme = useTheme();
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        height: "100%",
        minHeight,
        p: padding,
        gap: "0.75rem",
        margin: "0 auto",
        textAlign: "center",
      }}
    >
      <Box component="img" src="/assets/noData.svg" alt="No data" sx={{ width: "5rem", height: "5rem" }} />
      <Typography variant="body1" color={theme.palette.grey[900]} sx={{ fontStyle: "normal" }}>
        {message}
      </Typography>
    </Box>
  );
}

/** Up/down sort affordance next to a header label (active direction highlighted). */
function SortIcon({ dir }: { dir: "asc" | "desc" | null }) {
  return (
    <Box sx={{ display: "inline-flex", flexDirection: "column", ml: "0.375rem", lineHeight: 0, verticalAlign: "middle" }}>
      <KeyboardArrowUpRoundedIcon sx={{ fontSize: "1rem", mb: "-0.4rem", color: dir === "asc" ? "common.black" : "grey.200" }} />
      <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1rem", color: dir === "desc" ? "common.black" : "grey.200" }} />
    </Box>
  );
}

/** Rows-per-page + page stepper footer. */
export function Pager({
  page,
  pages,
  setPage,
  rowsPerPage,
  setRowsPerPage,
  options = [10, 20, 50],
}: {
  page: number;
  pages: number;
  setPage: (p: number) => void;
  rowsPerPage: number;
  setRowsPerPage: (n: number) => void;
  options?: number[];
}) {
  const btn = (active: boolean) => ({
    minWidth: "2rem",
    height: "2rem",
    px: "0.5rem",
    borderRadius: "999rem",
    fontSize: "0.8125rem",
    color: active ? "sidebar.white" : "grey.200",
    backgroundColor: active ? "sidebar.primary" : "overlay.white04",
    "&:hover": { backgroundColor: active ? "sidebar.primary" : "overlay.white08" },
    "&.Mui-disabled": { opacity: 0.4 },
  });
  const nums: (number | "…")[] = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  return (
    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", pt: "1rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <Typography variant="subtitle3" color="grey.200">
          Rows per page
        </Typography>
        {options.map((n) => (
          <ButtonBase key={n} onClick={() => (setRowsPerPage(n), setPage(1))} sx={btn(n === rowsPerPage)}>
            {n}
          </ButtonBase>
        ))}
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
        <ButtonBase disabled={page <= 1} onClick={() => setPage(page - 1)} sx={btn(false)} aria-label="Previous page">
          <ChevronLeftRoundedIcon sx={{ fontSize: "1.125rem" }} />
        </ButtonBase>
        {nums.map((n, i) =>
          n === "…" ? (
            <Typography key={`e${i}`} variant="subtitle3" color="grey.200" sx={{ px: "0.25rem" }}>
              …
            </Typography>
          ) : (
            <ButtonBase key={n} onClick={() => setPage(n)} sx={btn(n === page)}>
              {n}
            </ButtonBase>
          ),
        )}
        <ButtonBase disabled={page >= pages} onClick={() => setPage(page + 1)} sx={btn(false)} aria-label="Next page">
          <ChevronRightRoundedIcon sx={{ fontSize: "1.125rem" }} />
        </ButtonBase>
      </Box>
    </Box>
  );
}

type Props<Row> = {
  columns: Column<Row>[];
  rows: Row[];
  isLoading?: boolean;
  emptyDataText?: string;
  from?: "portfolio";
  getRowId?: (row: Row, index: number) => string;
  /** Whole row is clickable and highlights on hover. */
  onRowClick?: (row: Row) => void;
  /** Heading row above the table (left) with optional actions (right). */
  title?: React.ReactNode;
  toolbar?: React.ReactNode;
  /** "inset": the bordered card used for Earn tables. */
  variant?: "plain" | "inset";
  /** Client-side paging; omit to show every row. */
  pageSize?: number;
  /** Initial sort (column id, direction). */
  defaultSort?: { id: string; dir: "asc" | "desc" };
  /** Compact empty state (for small "your positions" tables). */
  emptyMinHeight?: string;
  /** Fills its parent's height and scrolls the rows inside it; the header and pager stay put. */
  fill?: boolean;
  /** Remembers the table's shape under this key, so the next load's skeleton matches it exactly. */
  skeletonId?: string;
  /** Optional custom mobile card renderer (replaces horizontal-scroll table below `md`). */
  renderMobileRow?: (row: Row, index: number, isLast: boolean) => React.ReactNode;
};

// Table styled after the material-react-table setup the original app used.
export default function DataTable<Row>({
  columns,
  rows,
  isLoading = false,
  emptyDataText = "No records to display",
  from,
  getRowId,
  onRowClick,
  title,
  toolbar,
  variant = "plain",
  pageSize,
  defaultSort,
  emptyMinHeight,
  fill = false,
  skeletonId,
  renderMobileRow,
}: Props<Row>) {
  void skeletonId;
  const theme = useTheme();
  const line = `0.0625rem solid ${theme.palette.border.table}`;
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | null>(defaultSort ?? null);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(pageSize ?? 0);

  const sorted = useMemo(() => {
    const col = sort ? columns.find((c) => c.id === sort.id) : null;
    if (!col?.sortValue || !sort) return rows;
    const val = col.sortValue;
    const sign = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sign;
    });
  }, [rows, columns, sort]);

  const pages = perPage ? Math.max(1, Math.ceil(sorted.length / perPage)) : 1;
  useEffect(() => {
    if (page > pages) setPage(1);
  }, [page, pages]);
  const visible = perPage ? sorted.slice((page - 1) * perPage, page * perPage) : sorted;
  const empty = !isLoading && rows.length === 0;
  const inset = variant === "inset";

  const toggleSort = (c: Column<Row>) => {
    if (!c.sortValue) return;
    setSort((s) => (s?.id !== c.id ? { id: c.id, dir: "desc" } : s.dir === "desc" ? { id: c.id, dir: "asc" } : null));
  };

  const head = (title || toolbar) && (
    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", px: inset ? "0.5rem" : 0, pt: inset ? "0.5rem" : 0, pb: "0.5rem" }}>
      <Box>
        {typeof title === "string" ? (
          <Typography variant="h6" sx={{ fontSize: "1.125rem", fontWeight: 500, color: "purple.main100" }}>
            {title}
          </Typography>
        ) : (
          title
        )}
      </Box>
      {toolbar}
    </Box>
  );

  // Loading with nothing on screen yet: stacked Vault-style skeleton cards on mobile, rounded bars on desktop.
  const showSkeleton = isLoading && rows.length === 0;
  const skeletonCount = Math.min(perPage || (emptyMinHeight ? 4 : 6), 8);

  const renderAutoMobileCard = (row: Row, i: number, isLast: boolean) => {
    const primaryCol = columns[0];
    const actionCol = columns.find((c, idx) => idx > 0 && (!c.header || c.header === ""));
    const detailCols = columns.filter((c, idx) => idx > 0 && c !== actionCol);
    const cellOf = (c: Column<Row>) => (c.cell ? c.cell(row) : c.accessor ? String(row[c.accessor] ?? "") : null);
    const colCount = detailCols.length === 3 ? 3 : 2;
    return (
      <Box
        key={getRowId ? getRowId(row, i) : i}
        onClick={onRowClick ? () => onRowClick(row) : undefined}
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          px: "12px",
          py: "14px",
          cursor: onRowClick ? "pointer" : "default",
          borderBottom: isLast ? "none" : "1px solid rgba(255, 255, 255, 0.07)",
          transition: "background-color 120ms ease",
          ...(onRowClick && { "&:active": { backgroundColor: "rgba(255, 255, 255, 0.035)" } }),
        }}
      >
        {/* Top row: primary identity + optional trailing action button(s) */}
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>{primaryCol ? cellOf(primaryCol) : null}</Box>
          {actionCol && <Box sx={{ flexShrink: 0 }}>{cellOf(actionCol)}</Box>}
        </Box>

        {/* Detail metric grid — zero horizontal scroll */}
        {detailCols.length > 0 && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
              columnGap: "12px",
              rowGap: "10px",
              minWidth: 0,
            }}
          >
            {detailCols.map((c) => (
              <Box key={c.id} sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "3px" }}>
                <Typography
                  component="div"
                  sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200" }}
                  noWrap
                >
                  {c.header}
                </Typography>
                <Box
                  sx={{
                    minWidth: 0,
                    overflow: "hidden",
                    "& > *": { maxWidth: "100%" },
                  }}
                >
                  {cellOf(c)}
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    );
  };

  const body = (
    <>
      {showSkeleton ? (
        <>
          {/* Mobile card-shaped loading skeleton (matches VaultsDirectory) */}
          <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%", ...(fill ? { flex: "1 1 0%", minHeight: 0, overflow: "hidden" } : {}) }}>
            {Array.from({ length: Math.min(skeletonCount, 5) }).map((_, i, arr) => (
              <Box
                key={`msk-${i}`}
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                  px: "12px",
                  py: "14px",
                  borderBottom: i < arr.length - 1 ? "1px solid rgba(255, 255, 255, 0.07)" : "none",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "10px", flex: 1 }}>
                    <Skeleton variant="circular" width={36} height={36} sx={{ flexShrink: 0, bgcolor: "rgba(255, 255, 255, 0.06)" }} />
                    <Box sx={{ display: "flex", flexDirection: "column", gap: "5px", flex: 1 }}>
                      <Skeleton variant="rounded" width="52%" height={16} sx={{ bgcolor: "rgba(255, 255, 255, 0.06)" }} />
                      <Skeleton variant="rounded" width="34%" height={12} sx={{ bgcolor: "rgba(255, 255, 255, 0.06)" }} />
                    </Box>
                  </Box>
                  <Skeleton variant="rounded" width={64} height={18} sx={{ bgcolor: "rgba(255, 255, 255, 0.06)" }} />
                </Box>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "10px" }}>
                  {[0, 1, 2].map((c) => (
                    <Box key={c} sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <Skeleton variant="rounded" width="55%" height={11} sx={{ bgcolor: "rgba(255, 255, 255, 0.06)" }} />
                      <Skeleton variant="rounded" width="80%" height={14} sx={{ bgcolor: "rgba(255, 255, 255, 0.06)" }} />
                    </Box>
                  ))}
                </Box>
              </Box>
            ))}
          </Box>
          {/* Desktop row skeletons */}
          <Box sx={{ display: { xs: "none", md: "flex" }, p: from === "portfolio" || inset ? "12px 4px" : "12px 16px", flexDirection: "column", gap: "10px" }}>
            {Array.from({ length: skeletonCount }).map((_, i) => (
              <Skeleton
                key={`sk-${i}`}
                variant="rounded"
                height={58}
                sx={{ borderRadius: "12px", bgcolor: "rgba(255, 255, 255, 0.06)" }}
              />
            ))}
          </Box>
        </>
      ) : (
        <>
          {/* Mobile stacked cards — zero horizontal scrolling */}
          {visible.length > 0 && (
            <Box
              data-lenis-prevent={fill ? true : undefined}
              sx={{
                display: { xs: "flex", md: "none" },
                flexDirection: "column",
                width: "100%",
                minWidth: 0,
                ...(fill
                  ? {
                      flex: "1 1 0%",
                      minHeight: 0,
                      overflowY: "auto",
                      overscrollBehaviorY: "contain",
                      scrollbarWidth: "none",
                      "&::-webkit-scrollbar": { display: "none" },
                    }
                  : {}),
              }}
            >
              {visible.map((row, i) => {
                const isLast = i === visible.length - 1;
                if (renderMobileRow) {
                  return (
                    <Box key={getRowId ? getRowId(row, i) : i} sx={{ width: "100%", minWidth: 0 }}>
                      {renderMobileRow(row, i, isLast)}
                    </Box>
                  );
                }
                return renderAutoMobileCard(row, i, isLast);
              })}
            </Box>
          )}

          {/* Desktop multi-column table */}
          <Paper
            elevation={0}
            sx={{
              display: { xs: "none", md: fill ? "flex" : "block" },
              boxShadow: "none",
              borderRadius: "1rem",
              width: "100%",
              minWidth: 0,
              padding: from === "portfolio" || inset ? "0" : "1rem",
              overflow: "visible",
              backgroundColor: "transparent",
              backgroundImage: "none",
              border: "0px",
              ...(fill ? { flex: "1 1 0%", minHeight: 0, flexDirection: "column", overflow: "hidden" } : {}),
            }}
          >
            <TableContainer
              data-lenis-prevent={fill ? true : undefined}
              sx={{
                border: "none",
                borderRadius: "1rem",
                maxHeight: "none",
                overflowY: fill ? "auto" : "visible",
                overflowX: "auto",
                position: "relative",
                width: "100%",
                backgroundColor: "transparent",
                ...(fill
                  ? { flex: "1 1 0%", minHeight: 0, height: "100%", overscrollBehaviorY: "contain", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }
                  : {}),
              }}
            >
              <Table sx={{ border: "none", borderRadius: "1rem", width: "100%", tableLayout: "auto", backgroundColor: "transparent" }}>
                <TableHead>
                  <TableRow sx={{ boxShadow: "none", backgroundColor: "transparent", borderBottom: line }}>
                    {columns.map((c) => {
                      const dir = sort?.id === c.id ? sort.dir : null;
                      return (
                        <TableCell
                          key={c.id}
                          align={c.align}
                          onClick={() => toggleSort(c)}
                          sx={{
                            border: "none",
                            borderBottom: line,
                            fontWeight: 500,
                            fontSize: "0.9375rem",
                            color: theme.palette.common.black,
                            height: "3.5rem",
                            padding: "1rem 0.75rem",
                            backgroundColor: fill ? theme.palette.surfaceBg.section : "transparent",
                            ...(fill ? { position: "sticky", top: 0, zIndex: 1 } : {}),
                            whiteSpace: "nowrap",
                            width: c.width,
                            cursor: c.sortValue ? "pointer" : "default",
                            userSelect: "none",
                          }}
                        >
                          {c.header}
                          {c.sortValue && <SortIcon dir={dir} />}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {visible.map((row, i) => (
                    <TableRow
                      key={getRowId ? getRowId(row, i) : i}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      hover={!!onRowClick}
                      sx={{
                        backgroundColor: "transparent",
                        cursor: onRowClick ? "pointer" : "default",
                        transition: "background-color 120ms ease",
                        "& td": { border: "none", borderBottom: line },
                        "&.MuiTableRow-hover:hover": { backgroundColor: theme.palette.surfaceBg.softInset },
                        "&:last-of-type td": inset ? { borderBottom: "none" } : {},
                      }}
                    >
                      {columns.map((c) => (
                        <TableCell key={c.id} align={c.align} sx={{ height: "5.25rem", padding: "0.875rem 0.75rem", whiteSpace: "nowrap", backgroundColor: "transparent" }}>
                          {c.cell ? c.cell(row) : c.accessor ? String(row[c.accessor] ?? "") : null}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        </>
      )}
      {empty && (
        <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <EmptyState message={emptyDataText} minHeight={emptyMinHeight} />
        </Box>
      )}
    </>
  );

  return (
    <Box
      sx={{
        width: "100%",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        ...(fill ? { flex: "1 1 0%", minHeight: 0, overflow: "hidden" } : {}),
        ...(empty && !inset && !emptyMinHeight && !fill ? { minHeight: { xs: "18rem", md: "30rem" } } : {}),
        ...(inset
          ? {
              backgroundColor: theme.palette.surfaceBg.section,
              border: `0.0625rem solid ${theme.palette.border.main1000}`,
              borderRadius: "1.25rem",
              padding: { xs: "0.75rem", md: "1.25rem" },
            }
          : {}),
      }}
    >
      {head}
      {body}
      {!isLoading && perPage > 0 && sorted.length > Math.min(perPage, 10) && (
        <Pager page={page} pages={pages} setPage={setPage} rowsPerPage={perPage} setRowsPerPage={setPerPage} />
      )}
    </Box>
  );
}
