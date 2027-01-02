import { Box, Button, Snackbar, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { BookmarkSimpleIcon, CheckIcon, type Icon } from "@phosphor-icons/react";
import { useRef } from "react";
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
 * Viser kun de gemte og vælger mellem alle, besøgte og ikke besøgte steder.
 * Knapperne kommer først frem, når der er noget at vise.
 */
export function MineFilter({ chosen, unvisited, onMap = false, onChange }: { chosen: MineKind[]; unvisited: boolean; onMap?: boolean; onChange: (change: Pick<Filters, "mine" | "unvisited">) => void }) {
  const mine = useMine();
  const saved = chosen.includes("gemt"), visited = chosen.includes("besoegt");
  const rest = chosen.filter((k) => k !== "besoegt");
  const choices = {
    all: { label: "Alle", change: { mine: rest, unvisited: false } },
    visited: { label: filterLabels.besoegt, change: { mine: [...rest, "besoegt" as const], unvisited: false } },
    unvisited: { label: unvisitedLabel, change: { mine: rest, unvisited: true } },
  };
  const edge = onMap ? { border: "2px solid", borderColor: "text.primary" } : undefined;
  return <>
    {(saved || countOf(mine, "gemt") > 0) && (
      <Button variant={saved ? "contained" : "outlined"} aria-pressed={saved} onClick={() => onChange({ mine: saved ? chosen.filter((k) => k !== "gemt") : [...chosen, "gemt"], unvisited })}
        startIcon={<MineIcon kind="gemt" size={20} on={saved} />}
        sx={{ flex: onMap ? undefined : "1 0 100%", whiteSpace: "nowrap", bgcolor: saved ? undefined : "background.raised", ...(onMap && { height: 44, px: 1.5, ...edge, "&:hover": { bgcolor: saved ? undefined : "background.hover" } }) }}>
        {filterLabels.gemt}
        <Typography component="span" variant="body2" sx={{ ml: onMap ? 0 : "auto", pl: 1 }}>{formatCount(countOf(mine, "gemt"))}</Typography>
      </Button>
    )}
    {(visited || unvisited || countOf(mine, "besoegt") > 0) && (
      <ToggleButtonGroup exclusive aria-label="Besøgte steder" value={unvisited ? "unvisited" : visited ? "visited" : "all"}
        onChange={(_, value: keyof typeof choices | null) => { if (value) onChange(choices[value].change); }}
        sx={{ flex: onMap ? undefined : "1 0 100%", bgcolor: "background.raised", borderRadius: 1, ...edge }}>
        {Object.entries(choices).map(([value, { label }]) => (
          <ToggleButton key={value} value={value}
            sx={{ flex: "1 0 auto", minHeight: onMap ? 40 : 44, py: 0, px: 1, whiteSpace: "nowrap", color: "text.primary", fontSize: "0.875rem", ...(onMap ? { borderWidth: "0 1px", "&:first-of-type": { borderLeft: 0, borderRadius: "4px 0 0 4px" }, "&:last-of-type": { borderRight: 0, borderRadius: "0 4px 4px 0" } } : { borderColor: "primary.main" }),
              "&.Mui-selected, &.Mui-selected:hover": { bgcolor: "primary.main", color: "primary.contrastText" } }}>
            {label}
            {value === "visited" && <Box component="span" sx={{ pl: 0.75, fontWeight: 400 }}>{formatCount(countOf(mine, "besoegt"))}</Box>}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    )}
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
