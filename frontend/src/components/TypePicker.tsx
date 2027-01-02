import { Box, Button, Checkbox, Collapse, IconButton, InputBase, Popover, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { CaretDownIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useMemo, useRef, useState } from "react";
import type { Filters, Register, TypeCount } from "../api/client";
import { formatCount } from "../geo";
import { KindIcon } from "../kinds";
import { type Choices, isChosen, stateOf, toggle, toggleGroup } from "../selection";

type Group = Choices & { count: number; types: TypeCount[] };

export function groupTypes(types: TypeCount[]): Group[] {
  // Object.groupBy findes først i Safari 17.4.
  const byGroup = new Map<string, TypeCount[]>();
  for (const t of types) byGroup.set(t.group, [...(byGroup.get(t.group) ?? []), t]);
  const groups = [...byGroup].map(([name, ts]) =>
    ({ name, types: ts, members: ts.map((t) => t.name), count: ts.reduce((sum, t) => sum + t.count, 0) }));
  return groups.sort((a, b) => Number(a.name === "Andet") - Number(b.name === "Andet") || b.count - a.count);
}

/** Bygninger og kirker har hver sin gruppe typer. Navnene kommer fra internal/kind/kind.go. */
export const registerLabels: Record<Register, string> = { monuments: "Fortidsminder", buildings: "Fredede bygninger", churches: "Kirker" };
const registerOfGroup = (group: string): Register => (group === registerLabels.buildings ? "buildings" : group === registerLabels.churches ? "churches" : "monuments");

type Change = (change: Pick<Filters, "types"> | Pick<Filters, "types" | "only">) => void;
type Props = { types: TypeCount[]; chosen: string[]; only: Register | undefined; onChange: Change };

export function TypePicker({ types, chosen, only, onChange }: Props) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const label = chosen.length === 0 ? (only ? registerLabels[only] : "Type") : chosen.length === 1 ? chosen[0] : `${chosen.length} valgt`;
  return (
    <>
      <Button ref={anchor} variant="outlined" color="inherit" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
        endIcon={<CaretDownIcon size={16} aria-hidden />}
        sx={{ flex: 1, minWidth: 0, justifyContent: "space-between", bgcolor: "background.raised", borderColor: "#8a9791", fontWeight: chosen.length || only ? 600 : 400, px: 1.5 }}>
        <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</Box>
      </Button>
      <Popover open={open} anchorEl={anchor.current} onClose={() => setOpen(false)} anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { "aria-label": "Vælg typer", role: "dialog", sx: { width: 350, maxWidth: "calc(100vw - 32px)", mt: 0.5, display: "flex", flexDirection: "column", maxHeight: "min(620px, calc(100dvh - 32px - env(safe-area-inset-top) - env(safe-area-inset-bottom)))" } } }}>
        <Panel types={types} chosen={chosen} only={only} onChange={onChange} onClose={() => setOpen(false)} />
      </Popover>
    </>
  );
}

function Panel({ types: all, chosen, only, onChange, onClose }: Props & { onClose: () => void }) {
  const [text, setText] = useState("");
  const both = all.some((t) => registerOfGroup(t.group) !== "monuments");
  const types = useMemo(() => (only ? all.filter((t) => registerOfGroup(t.group) === only) : all), [all, only]);
  const groups = useMemo(() => groupTypes(types), [types]);
  // Grupper med enkelte valgte typer er foldet ud fra start, så valgene kan ses.
  const [unfolded, setUnfolded] = useState(() => new Set(groups.filter((g) => stateOf(chosen, g) === "mixed").map((g) => g.name)));
  const needle = text.trim().toLocaleLowerCase("da");
  const matches = (name: string) => name.toLocaleLowerCase("da").includes(needle);
  // Matcher kun gruppens navn, vises alle dens typer.
  const shown = groups.map((g) => {
    const hits = g.types.filter((t) => matches(t.name));
    return { g, types: hits.length || !matches(g.name) ? hits : g.types };
  }).filter((x) => x.types.length);
  return (
    <>
      {(both || only) && (
        <ToggleButtonGroup exclusive fullWidth size="small" color="primary" aria-label="Vis" value={only ?? "all"} sx={{ p: 1, pb: 0.5, flexShrink: 0 }}
          onChange={(_, next: Register | "all" | null) => { if (next) onChange({ types: [], only: next === "all" ? undefined : next }); }}>
          {([["all", "Alt"], ["monuments", registerLabels.monuments], ["buildings", "Bygninger"], ["churches", registerLabels.churches]] as const).map(([value, name]) => (
            <ToggleButton key={value} value={value} sx={{ minHeight: 44, px: 0.5, flexGrow: value === "all" ? 0.5 : 1, flexBasis: "auto", textTransform: "none", color: "text.primary" }}>{name}</ToggleButton>
          ))}
        </ToggleButtonGroup>
      )}
      <InputBase value={text} onChange={(e) => setText(e.target.value)} placeholder="Find en type" autoFocus={!window.matchMedia("(pointer: coarse)").matches /* Ellers dækker tastaturet typerne. */}
        inputProps={{ "aria-label": "Find en type" }} startAdornment={<MagnifyingGlassIcon size={18} aria-hidden style={{ marginRight: 10, flexShrink: 0 }} />}
        sx={{ height: 48, flexShrink: 0, px: 2, borderBottom: 1, borderColor: "divider", "& input:focus-visible": { outline: "none" } }} />
      <Box sx={{ overflowY: "auto", minHeight: 0, py: 0.5 }}>
        {shown.map(({ g, types: rows }) => {
          const state = stateOf(chosen, g);
          const isOpen = !!needle || unfolded.has(g.name);
          const id = `typer-${g.name.replace(/\W+/g, "-")}`;
          return (
            <Box key={g.name} role="group" aria-label={g.name}>
              <Box sx={{ display: "flex", alignItems: "center", pr: 0.5 }}>
                <Choice name={g.name} count={g.count} checked={state === true} mixed={state === "mixed"} bold onChange={() => onChange({ types: toggleGroup(chosen, g) })} />
                <IconButton disabled={!!needle} sx={{ "&.Mui-disabled": { opacity: 0 } }} aria-label={`${isOpen ? "Skjul" : "Vis"} typer i ${g.name}`} aria-expanded={isOpen} aria-controls={id} color="inherit"
                  onClick={() => setUnfolded((s) => { const next = new Set(s); if (!next.delete(g.name)) next.add(g.name); return next; })}>
                  <CaretDownIcon size={18} style={{ rotate: isOpen ? "180deg" : "none" }} />
                </IconButton>
              </Box>
              <Collapse in={isOpen} id={id} timeout={150} unmountOnExit>
                {rows.map((t) => (
                  <Box key={t.name} sx={{ pl: 2.5, pr: 5.5, display: "flex" }}>
                    <Choice name={t.name} count={t.count} icon checked={isChosen(chosen, t.name, g)} onChange={() => onChange({ types: toggle(chosen, t.name, g) })} />
                  </Box>
                ))}
              </Collapse>
            </Box>
          );
        })}
        {!shown.length && <Typography sx={{ px: 2, py: 1.5 }}>Ingen typer matcher »{text.trim()}«.</Typography>}
      </Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", p: 1, flexShrink: 0, borderTop: 1, borderColor: "divider" }}>
        <Button disabled={!chosen.length} onClick={() => onChange({ types: [] })}>Ryd typer</Button>
        <Button variant="contained" onClick={onClose}>Færdig</Button>
      </Box>
    </>
  );
}

function Choice({ name, count, checked, mixed = false, bold = false, icon = false, onChange }: {
  name: string; count: number; checked: boolean; mixed?: boolean; bold?: boolean; icon?: boolean; onChange: () => void;
}) {
  return (
    <Box component="label" sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", cursor: "pointer", justifyContent: "flex-start", textAlign: "left", minHeight: 44, pl: 0.75, borderRadius: 1, "&:hover": { bgcolor: "background.hover" } }}>
      <Checkbox checked={checked} indeterminate={mixed} onChange={onChange} size="small" slotProps={{ input: { "aria-label": `${name}, ${formatCount(count)}` } }} />
      {icon && <Box sx={{ display: "flex", mr: 1 }}><KindIcon type={name} size={20} /></Box>}
      <Typography variant="body2" component="span" sx={{ fontWeight: bold ? 600 : 400 }}>{name}</Typography>
      <Typography variant="body2" component="span" color="text.secondary" sx={{ ml: "auto", pl: 1 }}>{formatCount(count)}</Typography>
    </Box>
  );
}
