import { useSyncExternalStore } from "react";

/** Brugerens egne mærker. Navnene bruges også i adressen. */
export type MineKind = "gemt" | "besoegt";
/** Fortidsmindets id og tidspunktet, det blev mærket. */
export type Marked = Readonly<Record<number, string>>;
export type Mine = Readonly<Record<MineKind, Marked>>;

type State = Mine & {
  /** Kontoen, listen hører til. */
  readonly konto?: string;
  /** Man er blevet logget ud et andet sted fra, eller login er udløbet. */
  readonly loggetUd?: true;
  /** Ændringer, kontoen ikke har fået endnu: tidspunktet for et nyt mærke eller null for et fjernet. */
  readonly udestaar: Readonly<Record<`${MineKind}/${number}`, string | null>>;
};

export const mineKinds: MineKind[] = ["gemt", "besoegt"];
export const mineLabels: Record<MineKind, string> = { gemt: "Gemt", besoegt: "Besøgt" };
/** Ved filtrene handler det om flere steder. */
export const filterLabels: Record<MineKind, string> = { gemt: "Gemt", besoegt: "Kun besøgte" };
export const unvisitedLabel = "Besøgte skjult";

const key = "mine-fortidsminder";
const empty: State = { gemt: {}, besoegt: {}, udestaar: {} };

function parse(text: string | null): State {
  try {
    const all = JSON.parse(text ?? "{}") as Record<string, unknown> | null;
    const read = (kind: MineKind): Marked =>
      Object.fromEntries(Object.entries(all?.[kind] ?? {}).filter(([id, time]) => Number(id) > 0 && typeof time === "string"));
    const udestaar = Object.fromEntries(Object.entries(all?.udestaar ?? {}).filter(([k, time]) => /^(gemt|besoegt)\/\d+$/.test(k) && (time === null || typeof time === "string")));
    return { gemt: read("gemt"), besoegt: read("besoegt"), udestaar, ...(typeof all?.konto === "string" && { konto: all.konto }), ...(all?.loggetUd === true && { loggetUd: true }) };
  } catch {
    return empty;
  }
}

function load(): State {
  try { return parse(localStorage.getItem(key)); } catch { return empty; } // Browseren kan have spærret for lageret.
}

let current = load();
const listeners = new Set<() => void>();
const publish = (next: State) => { current = next; listeners.forEach((f) => f()); };

// En anden fane har ændret mærkerne. Uden nøgle er hele lageret ryddet.
window.addEventListener("storage", (e) => { if (e.key === key || e.key === null) publish(load()); });

export function subscribeMine(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
export const readMine = () => current;

/** Svarer false, hvis browseren ikke kan huske det til næste gang. */
export function writeMine(next: State): boolean {
  let stored = true;
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { stored = false; }
  publish(next);
  return stored;
}
export const clearMine = () => { forgetDeclined(); return writeMine(empty); };

/**
 * Fjerner kontoens liste, når man ikke længere er logget ind. Den ligger stadig på kontoen,
 * medmindre brugeren har bedt os glemme sig, og så skal den også væk her. Ændringer, der
 * ikke er sendt, ville gå tabt, så er der nogen, bliver listen stående til næste login.
 */
export function forgetSignedOut() {
  if (!current.konto || Object.keys(current.udestaar).length) return;
  forgetDeclined();
  writeMine({ ...empty, loggetUd: true });
}

type Change = Partial<Record<MineKind, string | null>>;

/** Sætter mærker med et tidspunkt og fjerner dem med null. Svarer false, hvis det hverken kan huskes her eller på en konto. */
export function setMarks(id: number, change: Change): boolean {
  const next = { ...current, udestaar: { ...current.udestaar } };
  for (const kind of mineKinds) {
    const time = change[kind];
    if (time === undefined) continue;
    const { [id]: _, ...rest } = next[kind];
    next[kind] = time ? { ...rest, [id]: time } : rest;
    if (current.konto) next.udestaar[`${kind}/${id}`] = time;
  }
  return writeMine(next) || !!current.konto;
}

/**
 * Sætter eller fjerner et mærke. Et sted, man har besøgt, skal man ikke længere huske at besøge,
 * så det er ikke gemt mere. Man kan gemme det igen, hvis man vil tilbage.
 * undo er der kun, når et andet mærke også blev fjernet.
 */
export function toggleMine(kind: MineKind, id: number): { stored: boolean; undo?: () => void } {
  const had = current[kind][id];
  const saved = kind === "besoegt" && !had ? current.gemt[id] : undefined;
  const stored = setMarks(id, { [kind]: had ? null : new Date().toISOString(), ...(saved && { gemt: null }) });
  return { stored, ...(saved && { undo: () => { setMarks(id, { gemt: saved, besoegt: null }); } }) };
}

const declinedKey = "afviste-forslag";
// Kan browseren ikke huske dem, gælder de, til siden lukkes.
const declined = new Set<number>();
try { for (const group of JSON.parse(localStorage.getItem(declinedKey) ?? "[]") as unknown[]) if (typeof group === "number") declined.add(group); } catch { /* Spærret eller ødelagt lager. */ }

/** Grupper af fortidsminder, som man har sagt nej til at markere som besøgt. Huskes kun i browseren. */
export const isDeclined = (group: number) => declined.has(group);
export function decline(group: number) {
  declined.add(group);
  try { localStorage.setItem(declinedKey, JSON.stringify([...declined])); } catch { /* Se ovenfor. */ }
}
function forgetDeclined() {
  declined.clear();
  try { localStorage.removeItem(declinedKey); } catch { /* Se ovenfor. */ }
}

export const countOf = (mine: Mine, kind: MineKind) => Object.keys(mine[kind]).length;

export const useMine = (): State => useSyncExternalStore(subscribeMine, readMine);
