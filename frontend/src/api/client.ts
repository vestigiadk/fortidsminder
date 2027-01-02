import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import createClient from "openapi-fetch";
import { membersOf } from "../periods";
import { type MineKind, useMine } from "../mine";
import type { components, paths } from "./schema";

export type Monument = components["schemas"]["Monument"];
export type MonumentDetails = components["schemas"]["MonumentDetails"];
export type TypeCount = components["schemas"]["TypeCount"];
export type Group = components["schemas"]["Group"];
export type Place = components["schemas"]["Place"];
export type Points = components["schemas"]["PointCollection"];
export type Filters = { q: string; types: string[]; periods: string[]; worth: boolean; mine: MineKind[]; /** Skjul de besøgte. */ unvisited: boolean; /** Kun det ene register. */ only?: Register };
export type Register = "monuments" | "buildings" | "churches";
export const registerOf = (m: Pick<Monument, "visit" | "church">): Register => (m.church ? "churches" : m.visit ? "buildings" : "monuments");

export const api = createClient<paths>({ baseUrl: "/api/v1" });

export class ApiError extends Error {
  constructor(readonly status: number, detail?: string) { super(detail ?? "Der opstod en fejl. Prøv igen om lidt."); }
}

function unwrap<T>(r: { data?: T; error?: { detail?: string }; response: Response }): T {
  if (r.data === undefined) throw new ApiError(r.response.status, r.error?.detail);
  return r.data;
}

const clean = (f: Filters) => ({ q: f.q || undefined, type: f.types.length ? f.types : undefined, period: f.periods.length ? f.periods.flatMap(membersOf) : undefined, worthVisiting: f.worth || undefined, register: f.only });

export const useMeta = () =>
  useQuery({ queryKey: ["meta"], queryFn: async () => unwrap(await api.GET("/meta")), staleTime: Infinity });

export const noFilters: Filters = { q: "", types: [], periods: [], worth: false, mine: [], unvisited: false };

/**
 * Kortets punkter. Serveren søger kun på fritekst. Resten filtreres her,
 * så kortet skifter med det samme. Reglen for »Værd at besøge« skal svare til worthVisiting i internal/store/store.go.
 */
export function usePoints({ q, types, periods, worth, mine, unvisited, only }: Filters) {
  const marks = useMine();
  // Kun når der filtreres på dem, skal et nyt mærke give nye punkter.
  const marked = mine.length || unvisited ? marks : undefined;
  const { data: all, error, refetch, isPlaceholderData } = useQuery({
    queryKey: ["points", q],
    queryFn: async ({ signal }) => unwrap(await api.GET("/monuments.geojson", { params: { query: { q: q || undefined } }, signal })),
    staleTime: Infinity, placeholderData: keepPreviousData, structuralSharing: false,
  });
  const { data: meta, error: metaError, refetch: refetchMeta } = useMeta();
  const data = useMemo(() => {
    if (!all || (!types.length && !periods.length && !worth && !marked && !only)) return all;
    if (types.length && !meta) return undefined; // Grupperne kendes først, når meta er hentet.
    const wantedPeriods = new Set(periods.flatMap(membersOf));
    const chosen = new Set(types);
    const wantedTypes = new Set([...types, ...(meta?.types ?? []).filter((t) => chosen.has(t.group)).map((t) => t.name)]);
    return {
      ...all,
      features: all.features.filter(({ id, properties: p }) =>
        (!marked || ((!mine.length || mine.some((kind) => marked[kind][id])) && !(unvisited && marked.besoegt[id]))) && (!worth || p.attraction || p.sign || p.visit === "inside" || p.church) && (!only || registerOf(p) === only) && (!wantedTypes.size || wantedTypes.has(p.type)) && (!wantedPeriods.size || wantedPeriods.has(p.period))),
    };
  }, [all, meta, types, periods, worth, mine, unvisited, marked, only]);
  const needsMeta = types.length > 0 && !meta;
  return {
    data, isPlaceholderData, error: error ?? (needsMeta ? metaError : null),
    refetch: () => { if (error) refetch(); if (metaError) refetchMeta(); },
  };
}

const nextPage = (last: { page: number; pageSize: number }, count: number) => (last.page * last.pageSize < count ? last.page + 1 : undefined);

/** Listen, hvor naboer med samme navn er samlet. */
export const useGroups = (f: Filters, bbox: string | undefined, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: ["groups", f, bbox],
    queryFn: async ({ pageParam, signal }) =>
      unwrap(await api.GET("/groups", { params: { query: { ...clean(f), bbox, page: pageParam } }, signal })),
    initialPageParam: 1, getNextPageParam: (last) => nextPage(last, last.groups),
    placeholderData: keepPreviousData, enabled,
  });

/** Fortidsminderne i én gruppe, med de samme filtre som listen. */
export const useGroup = (group: number, f: Filters, bbox: string | undefined) =>
  useInfiniteQuery({
    queryKey: ["group", group, f, bbox],
    queryFn: async ({ pageParam, signal }) =>
      unwrap(await api.GET("/monuments", { params: { query: { ...clean(f), bbox, group, page: pageParam } }, signal })),
    initialPageParam: 1, getNextPageParam: (last) => nextPage(last, last.total),
    placeholderData: keepPreviousData,
  });

/** Byer, øer og kommuner, hvis navn begynder med teksten. Fejler opslaget, er der bare ingen forslag. */
export const usePlaces = (q: string) =>
  useQuery({
    queryKey: ["places", q],
    queryFn: async ({ signal }) => unwrap(await api.GET("/places", { params: { query: { q } }, signal })).items,
    staleTime: Infinity, enabled: q.length > 1,
  }).data ?? noPlaces;
const noPlaces: Place[] = [];

export const useMonument = (id: number, enabled = true) =>
  useQuery({
    queryKey: ["monument", id],
    queryFn: async ({ signal }) => unwrap(await api.GET("/monuments/{id}", { params: { path: { id } }, signal })),
    staleTime: Infinity, enabled,
  });
