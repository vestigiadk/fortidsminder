import { Box, Button, Menu, MenuItem, Snackbar, Typography } from "@mui/material";
import { BookmarkSimpleIcon, CaretDownIcon, CheckIcon, EyeSlashIcon, type Icon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { useAccount } from "../account";
import type { Filters } from "../api/client";
import { formatCount } from "../geo";
import { isApp } from "../offline";
import { countOf, filterLabels, type MineKind, mineKinds, mineLabels, toggleMine, unvisitedLabel, useMine } from "../mine";

const icons: Record<MineKind, Icon> = { gemt: BookmarkSimpleIcon, besoegt: CheckIcon };

function MineIcon({ kind, size, on }: { kind: MineKind; size: number; on: boolean }) {
  const Icon = icons[kind];
  // Fluebenet er en streg og skal være fed for at ses. Bogmærket fyldes ud.
  return <Icon size={size} weight={!on ? "regular" : kind === "gemt" ? "fill" : "bold"} aria-hidden />;
}

export type Message = { text: string; undo?: () => void };

/** Det, der er sket med ens mærker. Kan det fortrydes, står beskeden lidt længere. */
export function MessageBar({ message, onClose }: { message: Message | undefined; onClose: () => void }) {
  // Teksten bliver stående, mens beskeden toner ud.
  const last = useRef(message);
  if (message) last.current = message;
  const { text, undo } = last.current ?? {};
  return <Snackbar key={text} open={!!message} message={text} autoHideDuration={undo ? 8000 : 5000} onClose={(_, why) => { if (why !== "clickaway") onClose(); }}
    action={undo && <Button color="inherit" onClick={() => { undo(); onClose(); }} sx={{ textDecoration: "underline" }}>Fortryd</Button>} />;
}

/** Sætter eller fjerner et mærke og svarer med det, brugeren skal have at vide om det. */
export function useToggle() {
  const mine = useMine();
  const { enabled, data } = useAccount();
  return (kind: MineKind, id: number): Message | undefined => {
    const first = mineKinds.every((k) => !countOf(mine, k));
    const { stored, undo } = toggleMine(kind, id);
    if (!stored) return { text: "Din browser kan ikke huske det, når du lukker siden." };
    if (undo) return { text: "Markeret som besøgt og fjernet fra dine gemte steder.", undo };
    if (first && !mine.konto) return { text: `Husket ${isApp() ? "på denne enhed" : "i denne browser"}, også uden net. ${enabled && data === null ? "Log ind for at få listen med på dine andre enheder." : "Du finder dine steder ved filtrene."}` };
    return undefined;
  };
}

/** Gemmer fortidsmindet eller markerer det som besøgt. */
export function MineButtons({ id, onMessage }: { id: number; onMessage: (message: Message | undefined) => void }) {
  const mine = useMine();
  const toggle = useToggle();
  return mineKinds.map((kind) => {
    const on = !!mine[kind][id];
    return (
      <Button key={kind} variant="outlined" aria-pressed={on} onClick={() => onMessage(toggle(kind, id))} startIcon={<MineIcon kind={kind} size={20} on={on} />}
        sx={on ? { bgcolor: "background.marked", borderColor: "primary.main", "&:hover": { bgcolor: "background.markedHover" } } : undefined}>
        {kind === "gemt" && !on ? "Gem" : mineLabels[kind]}
      </Button>
    );
  });
}

/**
 * Viser kun de gemte og åbner en menu, hvor de besøgte kan vises alene eller skjules.
 * Knapperne kommer først frem, når der er noget at vise.
 */
export function MineFilter({ chosen, unvisited, onMap = false, onChange }: { chosen: MineKind[]; unvisited: boolean; onMap?: boolean; onChange: (change: Pick<Filters, "mine" | "unvisited">) => void }) {
  const mine = useMine();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const saved = chosen.includes("gemt"), visited = chosen.includes("besoegt");
  const rest = chosen.filter((k) => k !== "besoegt");
  const choices = [
    { label: "Alle steder", on: !visited && !unvisited, change: { mine: rest, unvisited: false } },
    { label: filterLabels.besoegt, on: visited && !unvisited, change: { mine: [...rest, "besoegt" as const], unvisited: false } },
    { label: "Skjul besøgte", on: unvisited, change: { mine: rest, unvisited: true } },
  ];
  const active = visited || unvisited;
  const look = (on: boolean) => ({ flex: onMap ? undefined : "1 0 auto", whiteSpace: "nowrap", bgcolor: on ? undefined : "background.raised", ...(onMap && { height: 44, px: 1.5, border: "2px solid", borderColor: "text.primary", "&:hover": { bgcolor: on ? undefined : "background.hover" } }) });
  const count = (kind: MineKind) => <Typography component="span" variant="body2" sx={{ ml: onMap ? 0 : "auto", pl: 1 }}>{formatCount(countOf(mine, kind))}</Typography>;
  return <>
    {(saved || countOf(mine, "gemt") > 0) && (
      <Button variant={saved ? "contained" : "outlined"} aria-pressed={saved} onClick={() => onChange({ mine: saved ? chosen.filter((k) => k !== "gemt") : [...chosen, "gemt"], unvisited })}
        startIcon={<MineIcon kind="gemt" size={20} on={saved} />} sx={look(saved)}>
        {filterLabels.gemt}{count("gemt")}
      </Button>
    )}
    {(active || countOf(mine, "besoegt") > 0) && <>
      <Button ref={button} variant={active ? "contained" : "outlined"} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)}
        startIcon={unvisited ? <EyeSlashIcon size={20} aria-hidden /> : <MineIcon kind="besoegt" size={20} on={visited} />} endIcon={<CaretDownIcon size={16} aria-hidden />} sx={look(active)}>
        {unvisited ? unvisitedLabel : visited ? filterLabels.besoegt : <>{mineLabels.besoegt}{count("besoegt")}</>}
      </Button>
      <Menu open={open} anchorEl={button.current} onClose={() => setOpen(false)} anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ list: { "aria-label": "Besøgte steder" }, paper: { sx: { mt: 0.75, border: "2px solid", borderColor: "text.primary" } } }}>
        {choices.map(({ label, on, change }) => (
          <MenuItem key={label} role="menuitemradio" aria-checked={on} selected={on} onClick={() => { setOpen(false); onChange(change); }} sx={{ gap: 2, minHeight: 44 }}>
            <Typography component="span" sx={{ flex: 1, fontWeight: 600 }}>{label}</Typography>
            <CheckIcon size={20} aria-hidden style={{ visibility: on ? "visible" : "hidden" }} />
          </MenuItem>
        ))}
      </Menu>
    </>}
  </>;
}

/** Mærkerne på en linje i listen. */
export function MineMarks({ id }: { id: number }) {
  const mine = useMine();
  const on = mineKinds.filter((k) => mine[k][id]);
  if (!on.length) return null;
  return (
    <Box component="span" sx={{ display: "flex", gap: 0.5, flexShrink: 0, color: "primary.main" }}>
      {on.map((kind) => <span key={kind} role="img" aria-label={mineLabels[kind]} title={mineLabels[kind]} style={{ display: "flex" }}><MineIcon kind={kind} size={18} on /></span>)}
    </Box>
  );
}
