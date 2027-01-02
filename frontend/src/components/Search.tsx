import { Autocomplete, Box, Button, IconButton, InputAdornment, InputBase, Typography } from "@mui/material";
import { GpsFixIcon, MagnifyingGlassIcon, MapPinAreaIcon, XIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Filters, type Place, type TypeCount, usePlaces } from "../api/client";
import { filterLabels, unvisitedLabel } from "../mine";
import { labelOf, periodOf } from "../periods";
import { registerLabels, TypePicker } from "./TypePicker";
import { worthLabel } from "./Worth";

type Props = {
  filters: Filters;
  types: TypeCount[];
  near: boolean;
  locating: boolean;
  onChange: (change: Partial<Filters>) => void;
  onNear: () => void;
};

const placeKinds = { city: "By", town: "By", village: "Landsby", suburb: "Bydel", hamlet: "Bebyggelse", island: "Ø", municipality: "Hele kommunen" };
export const describePlace = ({ kind, municipality }: Place) => (municipality ? `${placeKinds[kind]} i ${municipality}` : placeKinds[kind]);
export const placeKey = (p: Place) => `${p.name}${p.kind}${p.west}${p.north}`;

/** Søger på fortidsminder, fredede bygninger og kirker, mens man skriver, og foreslår byer, øer og kommuner, som kortet kan flyttes til. */
export function SearchField({ value, onChange, onPlace }: { value: string; onChange: (q: string) => void; onPlace: (place: Place) => void }) {
  const [text, setText] = useState(value);
  // Feltets egne søgninger, som endnu ikke er kommet tilbage som value. Brugeren kan have skrevet videre imens,
  // så kun en søgning, der kommer udefra, må ændre teksten.
  const sent = useRef<string[]>([]);
  const send = useCallback((q: string) => {
    if (q !== value) sent.current.push(q);
    onChange(q);
  }, [value, onChange]);
  useEffect(() => {
    const own = sent.current.indexOf(value);
    sent.current = own < 0 ? [] : sent.current.slice(own + 1);
    if (own < 0) setText(value);
  }, [value]);
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = setTimeout(() => send(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text, value, send]);
  const places = usePlaces(value);
  return (
    <Box component="form" role="search" onSubmit={(e) => { e.preventDefault(); send(text.trim()); (document.activeElement as HTMLElement | null)?.blur(); }}
      sx={{ bgcolor: "background.raised", border: "2px solid", borderColor: "text.primary", borderRadius: 1.5, "&:focus-within": { boxShadow: "0 0 0 3px #e0a400" } }}>
      <Autocomplete<Place, false, true, true> freeSolo disablePortal disableClearable blurOnSelect="touch" options={text.trim() ? places : []} filterOptions={(all) => all}
        value={"" as unknown as Place} inputValue={text}
        onInputChange={(_, next, reason) => { if (reason === "input") setText(next); }}
        onChange={(_, chosen) => { if (typeof chosen !== "string") { setText(""); onPlace(chosen); } }}
        getOptionLabel={(p) => (typeof p === "string" ? p : p.name)} getOptionKey={(p) => (typeof p === "string" ? p : placeKey(p))}
        slotProps={{ listbox: { "aria-label": "Byer, øer og kommuner" }, popper: { placement: "bottom-start" }, paper: { elevation: 6, sx: { mt: 0.75, border: "2px solid", borderColor: "text.primary" } } }}
        renderOption={({ key, ...props }, p) => (
          <Box component="li" key={key} {...props} sx={{ gap: 1.25, minHeight: 52 }}>
            <MapPinAreaIcon size={22} aria-hidden style={{ flexShrink: 0 }} />
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600, lineHeight: 1.3 }}>{p.name}</Typography>
              <Typography variant="body2" color="text.secondary">{describePlace(p)}</Typography>
            </Box>
          </Box>
        )}
        renderInput={({ slotProps }) => (
          <InputBase fullWidth ref={slotProps.input.ref} placeholder="Søg efter sted, type eller nummer"
            inputProps={{ ...slotProps.htmlInput, "aria-label": "Søg efter steder", maxLength: 100, enterKeyHint: "search" }}
            sx={{ height: 46, px: 1.25, "& input:focus-visible": { outline: "none" } }}
            startAdornment={<InputAdornment position="start"><MagnifyingGlassIcon size={22} aria-hidden /></InputAdornment>}
            endAdornment={text && <IconButton aria-label="Ryd søgning" onClick={() => { setText(""); send(""); }} sx={{ width: 44, height: 44, mr: -1 }}><XIcon size={18} /></IconButton>} />
        )} />
    </Box>
  );
}

export function FilterBar({ filters, types, near, locating, onChange, onNear }: Props) {
  return (
    <Box sx={{ display: "flex", gap: 1 }}>
      <TypePicker types={types} chosen={filters.types} only={filters.only} onChange={onChange} />
      <Button variant={near ? "contained" : "outlined"} aria-pressed={near} onClick={onNear} loading={locating} loadingPosition="start"
        startIcon={<GpsFixIcon size={20} aria-hidden />} sx={{ whiteSpace: "nowrap", bgcolor: near ? undefined : "background.raised" }}>
        I nærheden
      </Button>
    </Box>
  );
}

/** De valgte filtre, som kan fjernes enkeltvis. På én linje ruller de sidelæns. Med brief er de, der også har en knap, ikke med. */
export function FilterTags({ filters, oneLine = false, brief = false, onChange }: { filters: Filters; oneLine?: boolean; brief?: boolean; onChange: (change: Partial<Filters>) => void }) {
  const tags = [
    ...(brief ? [] : filters.mine).map((k) => ({ key: k, label: filterLabels[k], color: undefined, change: { mine: filters.mine.filter((x) => x !== k) } })),
    ...(filters.unvisited && !brief ? [{ key: "unvisited", label: unvisitedLabel, color: undefined, change: { unvisited: false } }] : []),
    ...(filters.worth && !brief ? [{ key: "worth", label: worthLabel, color: undefined, change: { worth: false } }] : []),
    ...(filters.only ? [{ key: "only", label: registerLabels[filters.only], color: undefined, change: { only: undefined } }] : []),
    ...filters.periods.map((p) => ({ key: `p${p}`, label: labelOf(p), color: periodOf(p).color, change: { periods: filters.periods.filter((x) => x !== p) } })),
    ...filters.types.map((t) => ({ key: `t${t}`, label: t, color: undefined, change: { types: filters.types.filter((x) => x !== t) } })),
  ];
  if (!tags.length) return null;
  return (
    <Box sx={{ display: "flex", gap: 0.75, px: 2.5, pb: 1, ...(oneLine ? { overflowX: "auto", touchAction: "pan-x", scrollbarWidth: "none", "& > *": { flexShrink: 0 } } : { flexWrap: "wrap", maxHeight: 132, overflowY: "auto" }) }}>
      {tags.map((t) => (
        <Box key={t.key} sx={{ display: "inline-flex", alignItems: "center", minWidth: 0, bgcolor: t.color ?? "text.primary", color: t.color ? "#fff" : "background.paper", borderRadius: 1, pl: 1.25 }}>
          <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>{t.label}</Typography>
          <IconButton size="small" aria-label={`Fjern ${t.label}`} onClick={() => onChange(t.change)} sx={{ color: "inherit", width: 34, height: 34 }}><XIcon size={15} /></IconButton>
        </Box>
      ))}
      {tags.length > 1 && <Button size="small" onClick={() => onChange({ periods: [], types: [], worth: false, mine: [], unvisited: false, only: undefined })} sx={{ minHeight: 34, py: 0 }}>Ryd alle</Button>}
    </Box>
  );
}
