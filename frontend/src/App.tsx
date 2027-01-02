import { Alert, Box, Button, ButtonBase, Drawer, IconButton, Link as MuiLink, Snackbar, Typography, useMediaQuery } from "@mui/material";
import { ArrowLeftIcon, CaretLineLeftIcon, CaretLineRightIcon, GpsFixIcon, MagnifyingGlassIcon, MapPinAreaIcon, MapTrifoldIcon, XIcon } from "@phosphor-icons/react";
import type { MapRef } from "@vis.gl/react-maplibre";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, matchPath, useLocation, useNavigate } from "react-router";
import { type Filters, noFilters, type Place, type Register, useGroups, useMeta, useMonument, usePlaces, usePoints } from "./api/client";
import { useAccount } from "./account";
import { Account } from "./components/Account";
import { AccountData } from "./components/AccountData";
import { Privacy } from "./components/Privacy";
import { About } from "./components/About";
import { Boundary } from "./components/Boundary";
import { useBrowserColor } from "./components/Appearance";
import { Details } from "./components/Details";
import { GuideMenu, menuId } from "./components/GuideMenu";
import { LayerPicker } from "./components/LayerPicker";
import { MapLinks } from "./components/MapLinks";
import { MineFilter } from "./components/Mine";
import { Arrival } from "./components/Arrival";
import { PlaceActions } from "./components/PlaceActions";
import { Profile } from "./components/Profile";
import { FetchedMembers, LoadingRows, MonumentList, Notice, type Row, RowList } from "./components/ResultList";
import { Explore } from "./components/Explore";
import { describePlace, FilterBar, FilterTags, placeKey, SearchField } from "./components/Search";
import { Logo } from "./components/Logo";
import { Sheet, type Snap } from "./components/Sheet";
import { Sender, SenderMark } from "./components/Vestigia";
import { WorthButton } from "./components/Worth";
import { groupRows, groupsInView, membersIn } from "./groups";
import { at, denmark, distance, formatCount, type Position, writeView } from "./geo";
import { choiceOf, historic, historicOther, prehistoric, prehistoricOther } from "./periods";
import type { Facility } from "./components/MapView";
import { type LayerId, layerOf } from "./layers";
import { follow, locate, type LocateProblem, locateProblems } from "./locate";
import { useOnline } from "./offline";
import { countOf, type MineKind, mineKinds, mineLabels, useMine } from "./mine";
import { frontTitle, nounFor, siteName } from "./site";

// Kortbiblioteket er stort og hentes for sig, så resten af siden vises først.
const MapView = lazy(() => import("./components/MapView"));

const visuallyHidden = { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" } as const;
/** Små vinduer med plads til listen ved siden af kortet: en stående tablet og en liggende telefon. De får ikke perioderne i en søjle. */
const low = "(max-height: 499.95px)";
const narrow = `(min-width: 700px) and (max-width: 899.95px), (min-width: 560px) and (orientation: landscape) and ${low}`;
const wideEnough = "(min-width: 900px)";
const railWidth = 56;
const headerHeight = 56;
const logoSize = 32;
const slideTime = 280;
/** Så mange linjer ad gangen som fra serveren. */
const pageSize = 50;
/** Så langt går kortet ned bag panelet på mobil. Lidt mindre end det sammenfoldede panel, hvis hjørner er runde. */
const mapBottom = 64;
/** Plads til uret og kameraet. Som kant flytter den også det, der er placeret indeni. */
const edges = { boxSizing: "content-box", borderStyle: "solid", borderColor: "background.paper", borderWidth: "env(safe-area-inset-top) 0 0 env(safe-area-inset-left)" } as const;
/** Samme bredde og kant som de andre knapper på kortet. */
const zoomButtons = { "& .maplibregl-ctrl-group:not(:empty)": { boxShadow: "none", border: "2px solid", borderColor: "text.primary", borderRadius: 1.5, overflow: "hidden", "& button": { width: 40, height: 44 } } } as const;
/** Filteret i adressen. */
const registers: Record<string, Register> = { fortidsminder: "monuments", bygninger: "buildings", kirker: "churches" };
const shadow = "2px 0 10px rgb(29 43 42 / 0.28)";

const describeOwn = (n: number, kinds: MineKind[]) =>
  `${formatCount(n)} ${kinds.map((k) => (k === "gemt" ? (n === 1 ? "gemt" : "gemte") : n === 1 ? "besøgt" : "besøgte")).join(" eller ")} ${nounFor(undefined, n)}`;

export function App() {
  const isNarrow = useMediaQuery(narrow, { noSsr: true });
  const isLow = useMediaQuery(low, { noSsr: true }) && isNarrow;
  const isWide = useMediaQuery(wideEnough, { noSsr: true }) && !isNarrow;
  /** Listen står ved siden af kortet. Ellers ligger den i panelet nederst. */
  const desktop = isWide || isNarrow;
  const panelWidth = isNarrow ? 320 : 340;
  const profileWidth = isNarrow ? 0 : 132;
  const navigate = useNavigate();
  const { search, pathname } = useLocation();
  const isPage = pathname === "/om" || pathname === "/konto" || pathname === "/konto/data" || pathname === "/privatliv";
  // Siderne dækker guiden, som bliver stående, så man vender tilbage til det samme. Har man ikke set den endnu, venter den med at hente kortet.
  const [seen, setSeen] = useState<string>();
  if (!isPage && seen !== pathname) setSeen(pathname);
  const guidePath = isPage ? seen ?? "/" : pathname;
  const id = Number(matchPath("/fortidsminde/:id", guidePath)?.params.id) || undefined;
  const isDetails = guidePath.startsWith("/fortidsminde/");
  const isList = !isDetails;

  const mapRef = useRef<MapRef>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [bbox, setBbox] = useState<string>();
  // Listen bliver regnet ud fra position. Prikken på kortet er here, som følger med hele tiden.
  const [position, setPosition] = useState<Position>();
  const [here, setHere] = useState<Position>();
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState("");
  const [snap, setSnap] = useState<Snap>("peek");
  const [peek, setPeek] = useState(112);
  const peekNow = useRef(peek);
  peekNow.current = peek;
  const [drawer, setDrawer] = useState(false);
  const [panel, setPanel] = useState(true);
  // Følger efter panel, når sidebaren er gledet på plads.
  const [settled, setSettled] = useState(panel);
  const sliding = settled !== panel;
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setSettled(panel), still ? 0 : slideTime);
    return () => clearTimeout(timer);
  }, [panel]);
  // Kortet skifter kun størrelse én gang og altid bag sidebaren: før den glider væk, og efter den er gledet frem.
  const mapLeft = (panel && settled ? panelWidth : railWidth) + profileWidth;
  const mapLeftBefore = useRef(mapLeft);
  useLayoutEffect(() => {
    const moved = mapLeft - mapLeftBefore.current;
    mapLeftBefore.current = mapLeft;
    const m = mapRef.current?.getMap();
    if (!desktop || !m || !moved || m.isMoving()) return;
    // Behold stederne, hvor de er på skærmen, i stedet for at holde kortets midte fast.
    const { clientWidth, clientHeight } = m.getContainer();
    const center = m.unproject([moved + clientWidth / 2, clientHeight / 2]);
    m.resize();
    m.jumpTo({ center });
    m.redraw();
  }, [mapLeft]);
  // Knapperne skifter plads, når sidebaren foldes, så tastaturets fokus skal følge med.
  const focusNext = useRef("");
  useEffect(() => {
    const target = focusNext.current && document.querySelector<HTMLElement>(focusNext.current);
    if (!target) return; // Søgefeltet findes først, når detaljerne er lukket.
    target.focus({ preventScroll: true }); // Ellers ruller sidebaren, mens den glider.
    focusNext.current = "";
  }, [panel, isDetails]);
  const fold = (open: boolean, focus = "#fold") => { focusNext.current = focus; setPanel(open); };

  const filters = useMemo<Filters>(() => {
    const p = new URLSearchParams(search);
    return { q: p.get("q") ?? "", types: p.getAll("type"), periods: p.getAll("periode"), worth: p.has("vaerd-at-besoege"), mine: mineKinds.filter((k) => p.getAll("mine").includes(k)), unvisited: p.get("skjul") === "besoegt" && !p.getAll("mine").includes("besoegt"), only: registers[p.get("vis") ?? ""] };
  }, [search]);
  const { q, types, periods, worth, mine, unvisited, only } = filters;
  const filtered = !!(q || types.length || periods.length || worth || mine.length || unvisited || only);

  useBrowserColor();
  const meta = useMeta();
  const account = useAccount();
  const online = useOnline();
  const chosenLayer = new URLSearchParams(search).get("kort");
  const layer = meta.data?.mapLayers ? layerOf(chosenLayer) : undefined;
  const setLayer = (id: LayerId | undefined) => {
    const p = new URLSearchParams(search);
    if (id) p.set("kort", id); else p.delete("kort");
    navigate({ pathname, search: p.toString() }, { replace: true });
  };
  const points = usePoints(filters);
  const list = useGroups(filters, bbox, isList && !position && !mine.length && !unvisited && !!bbox);

  const change = useCallback((c: Partial<Filters>) => {
    const next = { ...filters, ...c };
    const p = new URLSearchParams();
    if (next.q) p.set("q", next.q);
    next.types.forEach((t) => p.append("type", t));
    next.periods.forEach((name) => p.append("periode", name));
    if (next.worth) p.set("vaerd-at-besoege", "1");
    next.mine.forEach((k) => p.append("mine", k));
    if (next.unvisited) p.set("skjul", "besoegt");
    const show = Object.keys(registers).find((k) => registers[k] === next.only);
    if (show) p.set("vis", show);
    if (chosenLayer) p.set("kort", chosenLayer);
    navigate({ pathname: "/", search: p.toString() }, { replace: true });
  }, [filters, navigate, chosenLayer]);
  const setQuery = useCallback((text: string) => change({ q: text }), [change]);
  const open = (monument: number) => { navigate({ pathname: `/fortidsminde/${monument}`, search }); };
  // Hvor man var i listen, da man åbnede et fortidsminde. Kortet zoomer ind på det, og listen følger kortet.
  const left = useRef<{ view: { center: [number, number]; zoom: number } | undefined; bbox: string | undefined; scroll: number; filters: Filters }>(undefined);
  const scrolled = useRef(0);
  const listStep = useRef<number>(undefined);
  const historyStep = () => (window.history.state as { idx?: number } | null)?.idx;
  useEffect(() => { if (pathname === "/") listStep.current = historyStep(); });
  const listSearch = useRef(search);
  if (pathname === "/") listSearch.current = search;
  const back = () => {
    const steps = (listStep.current ?? Infinity) - (historyStep() ?? 0);
    // Gå helt tilbage til listen, så browserens tilbageknap ikke åbner fortidsmindet igen.
    if (steps < 0 && listSearch.current === search) navigate(steps); else navigate({ pathname: "/", search });
  };
  const leavePage = () => navigate({ pathname: guidePath, search });
  // Fokus vender tilbage til det link, der åbnede siden.
  const opener = useRef<{ link: Element | null; path: string }>(undefined);
  useLayoutEffect(() => { if (isPage && seen !== undefined) opener.current = { link: document.activeElement, path: seen }; }, [isPage]);
  useEffect(() => {
    if (isPage) return;
    if (guidePath === "/") document.title = frontTitle;
    if (opener.current?.path === guidePath) {
      // Lå linket i menuen, er det væk nu. Så er det knappen til menuen, man kom fra.
      const link = opener.current.link?.isConnected ? opener.current.link : document.getElementById(menuId);
      if (link instanceof HTMLElement) link.focus({ preventScroll: true });
    }
    opener.current = undefined;
  }, [isPage, guidePath]);

  // En ny fritekstsøgning eller ens egne steder flytter kortet til resultaterne, så snart både kort og resultater er klar.
  const marks = useMine();
  const [ready, setReady] = useState(false);
  // Den del af kortet, der kan ses. På mobil dækker knapperne toppen og det halvt åbne panel bunden.
  const controls = useRef<HTMLDivElement>(null);
  const paddingAt = useCallback((at: Snap) => (desktop ? { top: 60, right: 60, bottom: 60, left: 60 } : {
    top: (controls.current?.getBoundingClientRect().bottom ?? 114) + 11, right: 30, left: 30,
    bottom: 30 + (at === "peek" ? peekNow.current : window.innerHeight * 0.55) - mapBottom,
  }), [desktop]);
  const target = [q, ...mine].join("|");
  const fitted = useRef(window.location.hash.length > 1 ? target : "");
  useEffect(() => {
    if (!ready || !points.data || points.isPlaceholderData || fitted.current === target) return;
    fitted.current = target;
    const map = mapRef.current;
    if (!map || !(q || (mine.length && !position)) || !points.data.features.length) return;
    let [w, s, e, n] = [180, 90, -180, -90];
    for (const { geometry: { coordinates: [x = 0, y = 0] } } of points.data.features) {
      w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
    }
    map.fitBounds([[w, s], [e, n]], { padding: paddingAt(snap), maxZoom: 14, duration: 700 });
  }, [ready, q, mine, target, position, points.data, points.isPlaceholderData, paddingAt, snap]);

  const goTo = useCallback(({ kind, west, south, east, north }: Place) => {
    setPosition(undefined);
    change({ q: "" });
    mapRef.current?.fitBounds([[west, south], [east, north]], { padding: paddingAt(snap), maxZoom: kind === "city" ? 11 : kind === "town" ? 12 : 13, duration: 700 });
  }, [change, paddingAt, snap]);
  const places = usePlaces(q);

  // Et klik på et link fjerner kortudsnittet fra adressen. Sæt det ind igen.
  useEffect(() => writeView(mapRef.current), [pathname, search]);

  const selected = useMonument(id ?? 0, id !== undefined).data;
  const showOnMap = useCallback((lon: number, lat: number, zoom: number, at: Snap = "half") => {
    const { top, bottom } = paddingAt(at);
    mapRef.current?.easeTo({ center: [lon, lat], zoom, duration: 700, offset: [0, Math.round((top - bottom) / 2)] });
  }, [paddingAt]);
  const atLeast = (zoom: number) => Math.max(mapRef.current?.getZoom() ?? 0, zoom);
  const scrollBack = useRef<{ to: number; until: number }>(undefined);
  const wasList = useRef(false);
  // Her står listen der endnu. Når detaljerne er tegnet, er det for sent at spørge.
  if (wasList.current && !isList) scrolled.current = scroller.current?.scrollTop ?? 0;
  useLayoutEffect(() => {
    const before = wasList.current;
    wasList.current = isList;
    if (before === isList) return;
    const map = mapRef.current;
    if (!isList) {
      const center = map?.getCenter();
      left.current = { view: map && center ? { center: [center.lng, center.lat], zoom: map.getZoom() } : undefined, bbox, scroll: scrolled.current, filters };
      return;
    }
    const was = left.current;
    left.current = undefined;
    if (!was || JSON.stringify(was.filters) !== JSON.stringify(filters)) return;
    if (was.view) map?.easeTo({ ...was.view, duration: 500 });
    setBbox(was.bbox);
    scrollBack.current = { to: was.scroll, until: Date.now() + 3000 };
  }, [isList]);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
    if (id === undefined) return;
    setSnap((s) => (s === "peek" ? "half" : s));
    setPanel(true);
  }, [id, guidePath]);
  // Listen skal være tegnet, før den kan rulles på plads. Skal stå efter det, der ruller til toppen.
  useEffect(() => {
    const s = scrollBack.current;
    const el = scroller.current;
    if (!s || !el) return;
    if (isList && Date.now() < s.until) el.scrollTo(0, s.to);
    if (!isList || Date.now() >= s.until || el.scrollTop >= s.to - 1) scrollBack.current = undefined;
  });
  useEffect(() => { if (ready && selected) showOnMap(selected.lon, selected.lat, atLeast(14)); }, [ready, selected, showOnMap]);
  const spots = useMemo<Facility[]>(() => {
    if (!selected?.access) return [];
    const { parking, toilet, wheelchairToilet } = selected.access;
    return [toilet && { kind: "toilet" as const, label: "Toilet", ...toilet }, wheelchairToilet && { kind: "toilet" as const, label: "Toilet egnet til kørestol", ...wheelchairToilet }, parking && { kind: "parking" as const, label: "Parkering", ...parking }].filter((s) => !!s);
  }, [selected]);

  const nearby = !!position;
  useEffect(() => {
    if (!nearby) return;
    const stop = follow((p) => {
      setHere(p);
      // Listen skifter kun, når man har flyttet sig lidt, så den ikke hopper, mens man læser.
      setPosition((before) => (before && distance(before, p) > 100 ? p : before));
    });
    return () => { stop(); setHere(undefined); };
  }, [nearby]);
  const near = () => {
    if (position) { setPosition(undefined); return; }
    setLocating(true);
    locate().then(
      (p) => {
        setLocating(false);
        setPosition(p);
        setSnap("half");
        left.current = undefined;
        back();
        showOnMap(p.lon, p.lat, 12);
      },
      (why: LocateProblem) => {
        setLocating(false);
        setProblem(locateProblems[why]);
      },
    );
  };
  const nearest = useMemo(() => {
    if (!position || !points.data) return undefined;
    return groupRows(membersIn(points.data)
      .map((m) => ({ ...m, distance: distance(position, m) }))
      .sort((a, b) => a.distance - b.distance)).slice(0, 50);
  }, [position, points.data]);
  // Serveren ved ikke, hvad man har besøgt, så uden de besøgte laver vi selv listen over udsnittet.
  const inView = useMemo(() => (unvisited && !mine.length && !position && isList && bbox && points.data ? groupsInView(points.data, bbox, q, worth) : undefined),
    [unvisited, mine, position, isList, bbox, points.data, q, worth]);
  const [shown, setShown] = useState(pageSize);
  useEffect(() => setShown(pageSize), [filters]);
  // Udfoldede grupper huskes, så listen ser ens ud, når man vender tilbage fra detaljerne.
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const toggleGroup = (group: number) => setOpened((all) => { const next = new Set(all); if (!next.delete(group)) next.add(group); return next; });

  // Ens egne steder vises altid alle sammen med de nyeste først, uanset kortets udsnit.
  const own = useMemo(() => {
    if (!mine.length || !points.data) return undefined;
    const markedAt = (id: number) => mine.map((k) => marks[k][id] ?? "").reduce((a, b) => (a > b ? a : b));
    return points.data.features
      .map(({ properties: { group: _, ...m }, ...f }): Row => ({ ...m, ...at(f) }))
      .sort((a, b) => markedAt(b.id).localeCompare(markedAt(a.id)));
  }, [mine, marks, points.data]);

  const showDenmark = () => { setSnap("peek"); mapRef.current?.fitBounds(denmark, { padding: { top: 24, right: 24, left: 24, bottom: desktop ? 24 : 24 + peek - mapBottom }, duration: 700 }); };
  const showAll = () => { setPosition(undefined); showDenmark(); };
  const total = unvisited ? inView?.total : list.data?.pages[0]?.total;
  const summary = position
    ? nearest?.length ? "Nærmest dig" : ""
    : mine.length ? own?.length ? describeOwn(own.length, mine) : ""
    : total === undefined ? "" : `${formatCount(total)} ${nounFor(only, total)} på kortet`;

  // Foldet sammen viser panelet kun denne linje, så den må ikke være tom, når der er noget at sige.
  const short = summary || desktop ? summary
    : position || mine.length || unvisited
      ? points.error ? "Stederne kunne ikke hentes" : !points.data ? "Henter steder" : position ? "Ingen steder passer" : mine.length ? "Ingen af dine steder passer" : "Henter steder"
      : list.error ? online ? "Listen kunne ikke hentes" : "Du er uden net" : "Henter steder";

  // Det, man også kan se uden net.
  const kept = mineKinds.filter((k) => countOf(marks, k));
  const keptNames = kept.map((k) => (k === "gemt" ? "gemte" : "besøgte")).join(" og ");
  const results = position ? (
    points.error ? <Notice action="Prøv igen" onAction={() => points.refetch()}>Stederne kunne ikke hentes. Tjek din forbindelse.</Notice>
      : !nearest ? <LoadingRows />
        : nearest.length ? <RowList groups={nearest} open={opened} onToggle={toggleGroup} members={(g) => <MonumentList group={g.first.name} rows={nearest.find((n) => n.id === g.id)?.rows ?? []} />} />
          : <Notice action="Ryd filtre" onAction={() => change(noFilters)}>Ingen steder passer til din søgning.</Notice>
  ) : mine.length ? (
    points.error ? <Notice action="Prøv igen" onAction={() => points.refetch()}>Stederne kunne ikke hentes. Tjek din forbindelse.</Notice>
      : !own ? <LoadingRows />
        : own.length ? <>
          <MonumentList rows={own} />
          {account.data === null && <Typography sx={{ px: 2.5, py: 2 }}><MuiLink component={Link} to={{ pathname: "/konto", search }}>Log ind</MuiLink>, så følger listen med til dine andre enheder.</Typography>}
        </>
          : mine.some((k) => countOf(marks, k))
            ? <Notice action="Fjern de andre filtre" onAction={() => change({ ...noFilters, mine })}>Ingen af dine steder passer til resten af din søgning.</Notice>
            : <Notice action="Ryd filtre" onAction={() => change(noFilters)}>Her er ingen steder endnu. Åbn et sted, og vælg {mine.map((k) => `»${k === "gemt" ? "Gem" : mineLabels[k]}«`).join(" eller ")}.</Notice>
  ) : unvisited && points.error ? <Notice action="Prøv igen" onAction={() => points.refetch()}>Stederne kunne ikke hentes. Tjek din forbindelse.</Notice>
  : !unvisited && list.error && !online && points.data ? (
    kept.length
      ? <Notice action={`Vis dine ${keptNames} steder`} onAction={() => change({ ...noFilters, mine: kept })}>Du er uden net. Dine {keptNames} steder, kortet omkring dem og »I nærheden« virker stadig.</Notice>
      : <Notice>Du er uden net. »I nærheden« virker stadig.</Notice>
  ) : !unvisited && list.error ? <Notice action="Prøv igen" onAction={() => list.refetch()}>Listen kunne ikke hentes. Tjek din forbindelse.</Notice>
    : total === undefined ? <LoadingRows />
      : total === 0 ? (
        points.data?.features.length
          ? <Notice action="Vis hele Danmark" onAction={showAll}>Ingen i dette udsnit af kortet, men {formatCount(points.data.features.length)} andre steder i landet.</Notice>
          : <>
            <Notice action={filtered ? "Ryd filtre" : undefined} onAction={() => change(noFilters)}>Ingen steder passer til din søgning. Prøv et kortere ord eller et andet sted.</Notice>
            {places.length > 0 && <Box component="section" aria-labelledby="places" sx={{ px: 2.5, pb: 2 }}>
              <Typography id="places" variant="h2" sx={{ mb: 1 }}>Vis på kortet</Typography>
              {places.map((p) => (
                <Button key={placeKey(p)} fullWidth onClick={() => goTo(p)} startIcon={<MapPinAreaIcon size={22} aria-hidden />} sx={{ justifyContent: "flex-start", textAlign: "left" }}>{p.name} ({describePlace(p)})</Button>
              ))}
            </Box>}
          </>
      ) : !filtered && total === meta.data?.total ? <Explore types={meta.data?.types ?? []} onType={(name) => change({ types: [name] })} />
      : inView ? <>
        <RowList groups={inView.groups.slice(0, shown)} open={opened} onToggle={toggleGroup} members={(g) => <MonumentList group={g.first.name} rows={inView.groups.find((n) => n.id === g.id)?.rows ?? []} />} />
        {inView.groups.length > shown && <Box sx={{ p: 2.5 }}><Button fullWidth variant="outlined" onClick={() => setShown(shown + pageSize)}>Vis flere</Button></Box>}
      </> : list.data && <>
        <RowList groups={list.data.pages.flatMap((p) => p.items)} open={opened} onToggle={toggleGroup} members={(g) => <FetchedMembers group={g} filters={filters} bbox={bbox} />} />
        {list.hasNextPage && <Box sx={{ p: 2.5 }}><Button fullWidth variant="outlined" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>Vis flere</Button></Box>}
      </>;

  const filterBar = <FilterBar filters={filters} types={meta.data?.types ?? []} near={!!position} locating={locating} onChange={change} onNear={near} />;
  const worthButton = <WorthButton chosen={worth} count={meta.data?.worthVisiting} onMap={!isWide} onChange={(w) => change({ worth: w })} />;
  const mineFilter = <MineFilter chosen={mine} unvisited={unvisited} onMap={!desktop} onChange={change} />;
  const listHeader = (
    <Box component="section" aria-label="Antal og valg">
      <Box sx={{ display: "flex", alignItems: "center", minHeight: 40, px: 2.5 }}>
        <Typography variant="body2" role="status" sx={{ fontWeight: 600 }}>{short}</Typography>
      </Box>
      <FilterTags filters={filters} oneLine={!desktop} brief={isLow} onChange={change} />
    </Box>
  );
  const zoomIn = (lon: number, lat: number) => { setSnap("peek"); showOnMap(lon, lat, atLeast(15), "peek"); };
  const content = isDetails ? <Details key={id} id={id ?? 0} onBack={desktop ? back : undefined} onShow={zoomIn} /> : results;
  // Foldet sammen viser panelet, hvilket sted det handler om.
  const detailsHeader = (
    <Box component="section" aria-label="Valgt sted" sx={{ display: "flex", alignItems: "center", height: 52, pl: 1.25, pr: 1.25, pb: 1 }}>
      {snap === "peek" && selected ? <>
        <IconButton color="primary" aria-label="Tilbage til listen" onClick={back} sx={{ mr: 0.5 }}><ArrowLeftIcon size={20} /></IconButton>
        <Box sx={{ minWidth: 0 }}>
          <Typography noWrap sx={{ fontWeight: 600, lineHeight: 1.3 }}>{selected.name}</Typography>
          <Typography noWrap variant="body2" color="text.secondary">{selected.type}</Typography>
        </Box>
      </> : <Button onClick={back} startIcon={<ArrowLeftIcon size={18} aria-hidden />}>Tilbage til listen</Button>}
      {selected && <PlaceActions key={selected.id} place={selected} onShow={zoomIn} />}
    </Box>
  );
  const profile = <Profile compact={isWide || isLow} low={isLow} chosen={periods} shown={isDetails && selected ? [choiceOf(selected.period)] : periods} onSelect={(p) => change({ periods: p })} />;
  const periodButton = (
    <ButtonBase onClick={() => setDrawer(true)} aria-haspopup="dialog"
      sx={{ height: 44, flexShrink: 0, borderRadius: 1.5, overflow: "hidden", bgcolor: "background.raised", border: "2px solid", borderColor: "text.primary" }}>
      <Box sx={{ width: 32, height: "100%", display: "flex", flexDirection: "column" }}>{[...historic, historicOther, ...prehistoric, prehistoricOther].map((p) => <Box key={p.name} sx={{ flex: 1, bgcolor: p.color }} />)}</Box>
      <Typography variant="body2" sx={{ fontWeight: 600, px: 1.25 }}>Perioder</Typography>
    </ButtonBase>
  );
  const periodDrawer = (
    <Drawer anchor="left" open={drawer} onClose={() => setDrawer(false)} slotProps={{ paper: { "aria-label": "Vælg periode", sx: { width: 264, boxSizing: "content-box", pt: "env(safe-area-inset-top)", pl: "env(safe-area-inset-left)" } } }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", pl: 2, pr: 0.5, minHeight: 52 }}>
        <Typography variant="h2">Vælg periode</Typography>
        <IconButton aria-label="Luk" onClick={() => setDrawer(false)}><XIcon size={22} /></IconButton>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0 }}>{profile}</Box>
    </Drawer>
  );
  // Ved siden af kortet. Er vinduet lavt, ruller det med listen, så der er plads til den.
  const searchSection = isList && <>
    <Box component="section" aria-label="Søgning" sx={{ px: 2.5, pb: 1, pt: isLow ? 0.5 : 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 1.25 }}>
      <SearchField value={q} onChange={setQuery} onPlace={goTo} />
      {filterBar}
      {isNarrow ? <Box sx={{ display: "flex", gap: 1 }}>{periodButton}{worthButton}</Box> : worthButton}
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.25, "&:empty": { display: "none" } }}>{mineFilter}</Box>
    </Box>
    {listHeader}
  </>;
  const map = (
    // Uden kortet viser listen hele landet.
    <Boundary message="Kortet kunne ikke hentes. Resten af guiden virker stadig." onError={() => setBbox(denmark.flat().join(","))}><Suspense fallback={null}><MapView mapRef={mapRef} layer={layer} points={points.data} selected={isDetails ? selected : undefined} spots={isDetails ? spots : []} position={position && (here ?? position)} overlaid={!desktop} onReady={() => setReady(true)} onMove={setBbox} onOpen={open} /></Suspense></Boundary>
  );
  const mapButtons = (
    <Box sx={{ position: "absolute", top: `calc(${desktop ? 10 : 70}px + env(safe-area-inset-top))`, right: `calc(${isWide ? 52 : isNarrow ? 62 : 10}px + env(safe-area-inset-right))`, zIndex: 10, display: "flex", flexDirection: desktop ? "row" : "column", gap: 1 }}>
      {meta.data?.mapLayers && <LayerPicker chosen={layer} compact={!isWide} onChange={setLayer} />}
      {isWide ? <MapLinks /> : isNarrow && <GuideMenu onDenmark={showDenmark} />}
    </Box>
  );
  const alerts = <>
    <Snackbar open={!!problem} autoHideDuration={8000} onClose={() => setProblem("")} anchorOrigin={{ vertical: "top", horizontal: "center" }}>
      <Alert severity="warning" variant="standard" onClose={() => setProblem("")}>{problem}</Alert>
    </Snackbar>
    <Snackbar open={!!points.error && !position} anchorOrigin={{ vertical: "top", horizontal: "center" }}>
      <Alert severity="error" variant="filled" action={<Button color="inherit" onClick={() => points.refetch()}>Prøv igen</Button>}>Kortets punkter kunne ikke hentes.</Alert>
    </Snackbar>
    <Arrival near={nearby} openId={id} quiet={!!problem || isPage} desktop={desktop} />
  </>;
  const home = { pathname: "/" };
  // Detaljerne overtager periodernes plads, så de får luft, uden at kortet flytter sig.
  const wide = isDetails && panel;
  const openWidth = isDetails ? panelWidth + profileWidth : panelWidth;
  const slide = (...properties: string[]) => (sliding ? properties.map((p) => `${p} ${slideTime}ms cubic-bezier(0.3, 0, 0.1, 1)`).join(", ") : undefined);
  // Begge udgaver af sidebaren findes hele tiden, så de kan tone over i hinanden.
  const face = (shown: boolean) => ({ position: "absolute", top: 0, bottom: 0, left: 0, display: "flex", flexDirection: "column", opacity: shown ? 1 : 0, visibility: shown || sliding ? undefined : "hidden", transition: slide("opacity") }) as const;

  let guide = null;
  if (seen === undefined) { /* Ikke åbnet endnu. */ } else if (desktop) {
    guide = (
      <Box sx={{ height: "100dvh", position: "relative", overflow: "hidden" }}>
        <Box role={panel ? undefined : "region"} aria-label={panel ? undefined : "Sidebar"} sx={{ position: "absolute", top: 0, bottom: 0, left: 0, zIndex: 2, ...edges, width: panel ? openWidth : railWidth, overflow: sliding ? "clip" : undefined, bgcolor: "background.paper", color: "text.primary", boxShadow: shadow, transition: slide("width") }}>
          <Box inert={panel} sx={{ ...face(!panel), width: railWidth, alignItems: "center", gap: 1, pt: `${headerHeight}px` }}>
            <Typography component="h1" sx={visuallyHidden}>{siteName}</Typography>
            <IconButton id={panel ? undefined : "fold"} color="inherit" aria-label="Fold sidebaren ud" title="Fold sidebaren ud" aria-expanded={false} onClick={() => fold(true)}><CaretLineRightIcon size={22} /></IconButton>
            <IconButton color="inherit" aria-label="Søg" title="Søg" onClick={() => { fold(true, "#panel input"); if (isDetails) back(); }}><MagnifyingGlassIcon size={22} /></IconButton>
            <IconButton color="inherit" aria-label="I nærheden" title="I nærheden" aria-pressed={!!position} loading={locating} onClick={near} sx={{ "&[aria-pressed=true], &[aria-pressed=true]:hover": { color: "primary.contrastText", bgcolor: "primary.main" } }}><GpsFixIcon size={22} weight={position ? "fill" : "regular"} /></IconButton>
            <SenderMark sx={{ mt: "auto", mb: "calc(8px + env(safe-area-inset-bottom))" }} />
          </Box>
          <Box id="panel" inert={!panel} sx={{ ...face(panel), width: openWidth }}>
            <Box component="header" sx={{ display: "flex", alignItems: "center", height: headerHeight, flexShrink: 0, pl: `${20 + logoSize + 8}px`, pr: 1 }}>
              <Typography variant="h1" component={isList ? "h1" : "div"} sx={{ fontSize: 25, whiteSpace: "nowrap" }}>
                <MuiLink component={Link} to={home} underline="none" color="inherit">{siteName}</MuiLink>
              </Typography>
              <IconButton aria-label="Vis hele Danmark" title="Vis hele Danmark" onClick={showDenmark} sx={{ ml: 0.5, mr: "auto", color: "text.secondary" }}><MapTrifoldIcon size={20} /></IconButton>
              <IconButton id={panel ? "fold" : undefined} aria-label="Fold sidebaren sammen" title="Fold sidebaren sammen" aria-expanded onClick={() => fold(false)} sx={{ color: "text.primary" }}><CaretLineLeftIcon size={22} /></IconButton>
            </Box>
            {!isLow && searchSection}
            <Box component="main" ref={scroller} sx={{ flex: 1, minHeight: 0, overflowY: "auto", scrollPaddingTop: isDetails ? "56px" : undefined, pb: isLow ? "env(safe-area-inset-bottom)" : undefined }}>{isLow && searchSection}{content}</Box>
            <Box component="footer" sx={{ borderTop: 1, borderColor: "divider", pt: 0.5, pb: "calc(4px + env(safe-area-inset-bottom))", display: isLow ? "none" : undefined }}><Sender small sx={{ mx: "auto", mt: 0 }} /></Box>
          </Box>
          {/* Logoet bliver stående, mens resten glider. Ved siden af navnet er det kun pynt for skærmlæsere og tastatur. */}
          <Link to={home} title={panel ? undefined : siteName} aria-label={siteName} aria-hidden={panel || undefined} tabIndex={panel ? -1 : undefined} style={{ position: "absolute", top: (headerHeight - logoSize) / 2, left: panel ? 20 : (railWidth - logoSize) / 2, borderRadius: "50%", transition: slide("left") }}><Logo size={logoSize} /></Link>
        </Box>
        {isWide && !(wide && settled) && <Box sx={{ position: "absolute", top: 0, bottom: 0, ...edges, left: panel ? panelWidth : railWidth, zIndex: 1, width: profileWidth, boxShadow: shadow, transition: slide("left") }}>{profile}</Box>}
        <Box component="section" role={panel ? undefined : "main"} aria-label="Kort" sx={{ position: "absolute", top: 0, bottom: 0, right: 0, left: `calc(${mapLeft}px + env(safe-area-inset-left))`, zIndex: 0, "& .maplibregl-ctrl-top-right": { top: "env(safe-area-inset-top)", right: "env(safe-area-inset-right)" }, "& .maplibregl-ctrl-bottom-right": { bottom: "env(safe-area-inset-bottom)", right: "env(safe-area-inset-right)" }, "& .maplibregl-ctrl-bottom-left": { bottom: "env(safe-area-inset-bottom)" }, ...(isNarrow && zoomButtons) }}>
          {map}
          {mapButtons}
        </Box>
        {isNarrow && periodDrawer}
        {alerts}
      </Box>
    );
  } else {
    guide = (
      <Box sx={{ height: "100dvh", position: "relative", overflow: "hidden" }}>
        {isList && <header><Typography component="h1" sx={visuallyHidden}>{siteName}</Typography></header>}
        <Box component="section" aria-label="Kort" 
          sx={{ position: "absolute", inset: 0, bottom: `calc(${mapBottom}px + env(safe-area-inset-bottom))`,
            // Krediteringen af OpenStreetMap skal altid kunne ses over panelet.
            // Krediteringen af de andre kort er så lang, at målestokken må stå over den.
            "& .maplibregl-ctrl-scale": { mb: layer ? "34px" : undefined },
            // I appen går kortet op bag uret og batteriet.
            "& .maplibregl-ctrl-top-right": { top: "calc(112px + env(safe-area-inset-top))" },
            ...zoomButtons,
            "& .maplibregl-ctrl-bottom-left, & .maplibregl-ctrl-bottom-right": { bottom: snap === "peek" ? `${peek - mapBottom}px` : `calc(55dvh - ${mapBottom}px - env(safe-area-inset-bottom))` } }}>{map}{mapButtons}</Box>
        <Box sx={{ position: "absolute", top: "calc(10px + env(safe-area-inset-top))", left: 10, right: 10, zIndex: 21, display: "flex", gap: 1 }}><Box sx={{ flex: 1, minWidth: 0 }}><SearchField value={q} onChange={setQuery} onPlace={goTo} /></Box><GuideMenu height={50} onDenmark={showDenmark} /></Box>
        <Box ref={controls} sx={{ position: "absolute", left: 10, right: 60, top: "calc(70px + env(safe-area-inset-top))", zIndex: 20, display: "flex", flexWrap: "wrap", gap: 1, pointerEvents: "none", "& > *": { pointerEvents: "auto" } }}>
          {/* Filtrene hører til listen. Ved et fortidsminde ville de lukke det igen. */}
          {isList && periodButton}
          {isList && worthButton}
          {!isDetails && <Box component="section" aria-label="Gemt og besøgt" sx={{ width: "100%", display: "flex", flexWrap: "wrap", gap: 1, "&&": { pointerEvents: "none" }, "& > *": { pointerEvents: "auto" } }}>{mineFilter}</Box>}
        </Box>
        <Sheet snap={snap} onSnap={setSnap} peek={peek} onPeek={setPeek} scroller={scroller} header={isList ? <section aria-label="Filtre"><Box sx={{ px: 2.5 }}>{filterBar}</Box>{listHeader}</section> : detailsHeader}>
          {content}
          <Sender sx={{ mx: "auto", mt: 1.5, mb: 2.5, minHeight: 44 }} />
        </Sheet>
        {periodDrawer}
        {alerts}
      </Box>
    );
  }
  const page = pathname === "/om" ? <About onBack={leavePage} /> : pathname === "/konto" ? <Account onBack={leavePage} /> : pathname === "/konto/data" ? <AccountData onBack={() => navigate({ pathname: "/konto", search })} /> : <Privacy onBack={leavePage} />;
  return <>
    <Box sx={{ height: "100%", visibility: isPage ? "hidden" : undefined }}>{guide}</Box>
    {isPage && page}
  </>;
}
