import { Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from "@mui/material";
import { CarIcon, ToiletIcon } from "@phosphor-icons/react";
import type { FeatureCollection, Point } from "geojson";
import { addProtocol, type MapLayerMouseEvent, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import Map, { AttributionControl, Layer, type MapRef, Marker, NavigationControl, ScaleControl, Source, useMap } from "@vis.gl/react-maplibre";
import { type Monument, type Points, type Register, registerOf } from "../api/client";
import { firstHash, denmark, formatDistance, type Position, readView, writeView } from "../geo";
import { type Spot, useHovered } from "../hovered";
import { baseLayers, firstName, ground, mapStyle } from "../mapStyle";
import { KindIcon } from "../kinds";
import type { LayerId } from "../layers";
import { directionsLink } from "../maps";
import { colorOnDark, periodColors, periodColorsOnDark, periodOf } from "../periods";
import { ink, themeColor } from "../theme";
import { loadTile } from "../tiles";
import { useDark } from "./Appearance";
import "maplibre-gl/dist/maplibre-gl.css";

setWorkerUrl(workerUrl);

addProtocol("kort", loadTile);

const datafordeler = '<a href="https://datafordeler.dk/vejledning/brugervilkaar/dmikg-geografiske-data/">Danmarks Meteorologiske Institut, Kort og Grunddata</a>';
const covered: [number, number, number, number] = [7.9, 54.5, 15.3, 57.85];

const colorFrom = (colors: string[], other: string) => ["match", ["get", "period"], ...colors, other] as unknown as string;
const look = {
  light: { dots: colorFrom(periodColors, "#666c71"), edge: "#fff", me: ink, layer: 1 },
  dark: { dots: colorFrom(periodColorsOnDark, "#8f979c"), edge: "#101716", me: "#fff", layer: 0.8 },
};
// Seværdigheder og steder med skilt tegnes øverst og lidt større. Farven er stadig periodens.
const marked = ["any", ["has", "attraction"], ["has", "sign"]];
const radius = (r: number, extra: number) => ["case", marked, r + extra, r] as unknown as number;
// Parkering og toiletter er til hjælp og må ikke tage opmærksomheden fra fortidsminderne.
const quiet = "#61716c";
// Fredede bygninger er firkanter og kirker er kors, så de kan kendes fra fortidsminderne uden at få en farve, der ligner en periode.
const isBuilding = ["has", "visit"] as never;
const isChurch = ["has", "church"] as never;
const square = "building";
const cross = "church";
const squareSize = 48;
/** En firkant eller et latinsk kors som afstandsfelt. Med lige lange arme ville et rødt kors ligne Røde Kors. Så kan figuren få periodens farve og en skarp kant i alle størrelser. 192 er selve kanten, og hvert punkt er 32 trin. */
function shapeImage(shape: "square" | "cross") {
  const data = new Uint8ClampedArray(squareSize * squareSize * 4);
  const half = squareSize / 2 - 10;
  for (let y = 0; y < squareSize; y++) for (let x = 0; x < squareSize; x++) {
    const distance = (w: number, h: number, up = 0) => {
      const [dx, dy] = [Math.abs(x + 0.5 - squareSize / 2) - w, Math.abs(y + 0.5 - squareSize / 2 + up) - h];
      return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
    };
    const outside = shape === "square" ? distance(half, half) : Math.min(distance(4, half + 3), distance(half - 3, 4, 5));
    data[(y * squareSize + x) * 4 + 3] = 192 - outside * 32;
  }
  return { width: squareSize, height: squareSize, data };
}
/** Firkantens størrelse, når siden skal være lige så lang som en cirkel med den radius er bred. */
const scale = (r: number) => (2 * r * 0.92) / (squareSize - 20);
const hitLayers = ["points", "buildings", "churches"];

/** Parkering eller toilet ved det valgte sted. */
export type Facility = Spot & { label: string; distance: number };

type Props = {
  layer: LayerId | undefined;
  points: Points | undefined;
  selected: (Position & Pick<Monument, "name" | "period" | "visit" | "church">) | undefined;
  spots: Facility[];
  position: Position | undefined;
  /** Knapper og panel ligger oven på kortet. */
  overlaid: boolean;
  onReady: () => void;
  onMove: (bbox: string) => void;
  onOpen: (id: number) => void;
  mapRef: React.RefObject<MapRef | null>;
};

export default function MapView({ layer, points, selected, spots, position, overlaid, onReady, onMove, onOpen, mapRef }: Props) {
  const data = (points ?? { type: "FeatureCollection", features: [] }) as FeatureCollection<Point>;
  // Få punkter tegnes større, så en smal søgning også kan ses på hele landet.
  const grow = data.features.length < 300 ? 3 : data.features.length < 3000 ? 1.5 : 0;
  const me = useMemo(() => pointAt(position), [position]);
  const canvas = useRef<HTMLCanvasElement>(null);

  const mode = useDark() ? "dark" : "light";
  const colors = look[mode];
  // Stilen skiftes lag for lag. En helt ny ville tage fortidsminderne med sig og få kortet til at blinke.
  const [style] = useState(() => mapStyle(mode));
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!loaded || !map) return;
    // På et luftfoto kan kun lys skrift med mørk kant læses.
    for (const { id, type, paint } of baseLayers[layer === "luftfoto" ? "dark" : mode]) {
      for (const [name, value] of Object.entries(paint ?? {})) map.setPaintProperty(id, name as never, value as never);
      // Af vores eget kort er det kun navnene, der ligger oven på et andet kort. De gamle kort har deres egne.
      const shown = !layer || (layer !== "1800-tallet" && type === "symbol" && id !== firstName);
      if (type !== "background") map.setLayoutProperty(id, "visibility", shown ? "visible" : "none");
    }
    if (layer) map.setPaintProperty("background", "background-color", ground[mode]);
  }, [loaded, layer, mode, mapRef]);

  const report = () => {
    writeView(mapRef.current);
    const b = mapRef.current?.getBounds();
    if (b) onMove([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((n) => n.toFixed(4)).join(","));
  };

  // Små prikker er svære at ramme. Vælg det nærmeste punkt inden for en fingerbredde.
  const click = (e: MapLayerMouseEvent) => {
    const map = mapRef.current;
    // Knapperne ligger i kortet, så et tryk på dem når også hertil.
    if (!map || (e.originalEvent.target as Element).closest("button")) return;
    const r = 14;
    const { x, y } = e.point;
    const hits = map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: hitLayers });
    if (!hits.length) return;
    if (map.getZoom() < 9 && hits.length > 1) {
      map.easeTo({ center: e.lngLat, zoom: Math.min(map.getZoom() + 2.5, 11) });
      return;
    }
    const away = (f: (typeof hits)[number]) => {
      const p = map.project((f.geometry as Point).coordinates as [number, number]);
      return (p.x - x) ** 2 + (p.y - y) ** 2;
    };
    onOpen(Number(hits.reduce((a, b) => (away(b) < away(a) ? b : a)).id));
  };

  return (
    <Map ref={mapRef} mapStyle={style} attributionControl={false} maxZoom={18} minZoom={4} dragRotate={false} touchPitch={false}
      initialViewState={readView(window.location.hash || firstHash) ?? { bounds: denmark, fitBoundsOptions: { padding: overlaid ? { top: 120, right: 8, left: 8, bottom: 64 } : 24 } }}
      onLoad={(e) => { canvas.current = e.target.getCanvas(); canvas.current.setAttribute("aria-label", "Kort over fortidsminder, fredede bygninger og kirker. Brug listen for at vælge med tastaturet."); e.target.touchZoomRotate.disableRotation(); e.target.addImage(square, shapeImage("square"), { sdf: true }); e.target.addImage(cross, shapeImage("cross"), { sdf: true }); setLoaded(true); report(); onReady(); }}
      onMoveEnd={report} onClick={click} interactiveLayerIds={hitLayers}
      onMouseEnter={() => { if (canvas.current) canvas.current.style.cursor = "pointer"; }}
      onMouseLeave={() => { if (canvas.current) canvas.current.style.cursor = ""; }}>
      {layer && (
        <Source key={layer} id="layer" type="raster" tiles={[`${window.location.origin}/api/v1/tiles/${layer}/{z}/{x}/{y}`]} tileSize={512} minzoom={5} maxzoom={18} bounds={covered} attribution={datafordeler}>
          <Layer id="layer" type="raster" beforeId="points" paint={{ "raster-brightness-max": colors.layer }} />
        </Source>
      )}
      <Source id="monuments" type="geojson" data={data}>
        <Layer id="points" type="circle" beforeId={firstName} filter={["!", ["any", isBuilding, isChurch]] as never}
          layout={{ "circle-sort-key": ["case", marked as never, 2, ["match", ["get", "period"], ["Oldtid, uspecificeret", "Udateret"], 0, 1]] }}
          paint={{
            "circle-color": colors.dots,
            "circle-radius": ["interpolate", ["exponential", 1.4], ["zoom"], 5, radius(1 + grow, 0.3), 7, radius(1.7 + grow, 0.6), 10, radius(4 + grow, 1.5), 13, radius(7 + grow / 2, 2), 17, radius(11, 2)],
            "circle-stroke-color": colors.edge,
            "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 8, grow / 3, 10, 0.75 + grow / 5, 13, 1.75],
            "circle-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.75, 10, 0.95],
          }} />
        <Layer id="buildings" type="symbol" beforeId={firstName} filter={isBuilding}
          layout={{
            "icon-image": square, "icon-allow-overlap": true, "icon-ignore-placement": true,
            "icon-size": ["interpolate", ["exponential", 1.4], ["zoom"], 5, scale(1 + grow), 7, scale(1.7 + grow), 10, scale(4 + grow), 13, scale(7 + grow / 2), 17, scale(11)],
          }}
          paint={{
            "icon-color": colors.dots, "icon-halo-color": colors.edge,
            "icon-halo-width": ["interpolate", ["linear"], ["zoom"], 8, grow / 3, 10, 0.75 + grow / 5, 13, 1.75],
            "icon-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.75, 10, 0.95],
          }} />
        <Layer id="churches" type="symbol" beforeId={firstName} filter={isChurch}
          layout={{
            "icon-image": cross, "icon-allow-overlap": true, "icon-ignore-placement": true,
            "icon-size": ["interpolate", ["exponential", 1.4], ["zoom"], 5, scale(1.2 * (1 + grow)), 7, scale(1.2 * (1.7 + grow)), 10, scale(1.2 * (4 + grow)), 13, scale(1.2 * (7 + grow / 2)), 17, scale(13.2)],
          }}
          paint={{
            "icon-color": colors.dots, "icon-halo-color": colors.edge,
            "icon-halo-width": ["interpolate", ["linear"], ["zoom"], 8, grow / 3, 10, 0.75 + grow / 5, 13, 1.75],
            "icon-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.75, 10, 0.95],
          }} />
      </Source>
      <Source id="me" type="geojson" data={me}>
        <Layer id="me-halo" type="circle" paint={{ "circle-radius": 16, "circle-color": "#e0a400", "circle-opacity": 0.35 }} />
        <Layer id="me" type="circle" paint={{ "circle-radius": 7, "circle-color": "#e0a400", "circle-stroke-color": colors.me, "circle-stroke-width": 2.5 }} />
      </Source>
      {selected && <><FixedSpots spots={spots} from={selected} /><SelectedMarker at={selected} period={selected.period} register={registerOf(selected)} /></>}
      <HoveredMarker />
      <NavigationControl position="top-right" showCompass={false} />
      {/* Med et andet kort når kildeangivelsen helt ud under målestokken på en telefon. */}
      <ScaleControl position="bottom-left" style={{ marginBottom: layer ? 32 : 10 }} />
      <AttributionControl position="bottom-right" compact={false} style={{ fontSize: 11 }} />
    </Map>
  );
}

/** Viser emnet under musen i listen med samme ikon og farve som i listen. */
function HoveredMarker() {
  const m = useHovered();
  if (!m) return null;
  if ("kind" in m) return <SpotMarker spot={m} />;
  return (
    <Marker longitude={m.lon} latitude={m.lat} style={{ pointerEvents: "none", zIndex: 6 }}>
      <Box data-testid="hovered" sx={{ width: 42, height: 42, borderRadius: "50%", bgcolor: periodOf(m.period).color, color: "#fff", display: "grid", placeItems: "center", border: `3px solid ${themeColor("background-raised")}`, boxShadow: `0 0 0 3px ${themeColor("text-primary")}` }}>
        <KindIcon type={m.type} size={24} />
      </Box>
    </Marker>
  );
}

/** Kortet, tegnet om hver gang det flytter sig. */
function useMovingMap() {
  const map = useMap().current;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    map?.on("move", redraw);
    return () => { map?.off("move", redraw); };
  }, [map]);
  return map;
}

function SpotIcon({ kind, size, color }: { kind: Spot["kind"]; size: number; color?: string }) {
  const Icon = kind === "parking" ? CarIcon : ToiletIcon;
  return (
    <Box sx={{ width: size, height: size, borderRadius: 1.5, bgcolor: color ?? "text.primary", color: color ? "#fff" : "background.paper", display: "grid", placeItems: "center", border: `2px solid ${themeColor("background-raised")}`, boxShadow: `0 0 0 1.5px ${color ?? themeColor("text-primary")}` }}>
      <Icon size={size * 0.6} aria-hidden />
    </Box>
  );
}

/** Parkering og toiletter ved det valgte fortidsminde. Helt tæt på ville de kun være en klat under cirklen. */
function FixedSpots({ spots, from }: { spots: Facility[]; from: Position & { name: string } }) {
  const map = useMovingMap();
  const [asked, setAsked] = useState<Facility>();
  const [open, setOpen] = useState(false);
  if (!map) return null;
  const center = map.project([from.lon, from.lat]);
  const close = () => setOpen(false);
  return <>
    {spots.filter((s) => center.dist(map.project([s.lon, s.lat])) > 16).map((s) => (
      <Marker key={`${s.kind}${s.lon},${s.lat}`} longitude={s.lon} latitude={s.lat} style={{ zIndex: 3 }}>
        <ButtonBase data-testid="fixed-spot" data-kind={s.kind} aria-haspopup="dialog" aria-label={`${s.label} ${formatDistance(s.distance)} væk. Find vej`} onClick={() => { setAsked(s); setOpen(true); }}
          sx={{ width: 44, height: 44, borderRadius: 1.5 }}><SpotIcon kind={s.kind} size={30} color={quiet} /></ButtonBase>
      </Marker>
    ))}
    {/* Det er let at ramme ved et uheld, når man flytter kortet, så spørg, før en anden app åbner. */}
    {asked && (
      <Dialog open={open} onClose={close} aria-labelledby="way-title" aria-describedby="way-text">
        <DialogTitle id="way-title">Vil du finde vej hertil?</DialogTitle>
        <DialogContent><DialogContentText id="way-text">{asked.label} {formatDistance(asked.distance)} fra {from.name}.</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={close}>Annullér</Button>
          <Button variant="contained" onClick={close} {...directionsLink(asked, `${asked.label} ved ${from.name}`)}>Find vej</Button>
        </DialogActions>
      </Dialog>
    )}
  </>;
}

const crossShape = "polygon(38% 0, 62% 0, 62% 24%, 84% 24%, 84% 48%, 62% 48%, 62% 100%, 38% 100%, 38% 48%, 16% 48%, 16% 24%, 38% 24%)";

/** Det valgte fortidsminde og cirklen om det. HTML som de andre markører, så det kan ligge over dem. */
function SelectedMarker({ at, period, register }: { at: Position; period: string; register: Register }) {
  const map = useMovingMap();
  const dark = useDark();
  if (!map) return null;
  // Dækker kortets egen prik, som vokser med zoom.
  const size = Math.min(28, Math.max(14, 18 + (map.getZoom() - 13) * 2.5));
  return (
    <Marker longitude={at.lon} latitude={at.lat} style={{ pointerEvents: "none", zIndex: 5 }}>
      <Box data-testid="selected" sx={{ width: 42, height: 42, borderRadius: "50%", border: `4px solid ${themeColor("text-primary")}`, display: "grid", placeItems: "center" }}>
        <Box sx={{ width: size, height: size, bgcolor: dark ? colorOnDark(periodOf(period).name) : periodOf(period).color, ...(register === "churches" ? { clipPath: crossShape } : { borderRadius: register === "buildings" ? 0.25 : "50%", border: `2px solid ${themeColor("background-raised")}` }) }} />
      </Box>
    </Marker>
  );
}

/** Viser parkering eller toilet. Uden for udsnittet står markøren ved kanten og peger mod stedet, så kortet ikke flytter sig. */
function SpotMarker({ spot }: { spot: Spot }) {
  const map = useMovingMap();
  if (!map) return null;
  const { clientWidth, clientHeight } = map.getContainer();
  const [cx, cy] = [clientWidth / 2, clientHeight / 2];
  const at = map.project([spot.lon, spot.lat]);
  const [dx, dy] = [at.x - cx, at.y - cy];
  const margin = 44;
  const scale = Math.min(1, (cx - margin) / Math.abs(dx), (cy - margin) / Math.abs(dy));
  const outside = scale < 1;
  const { lng, lat } = outside ? map.unproject([cx + dx * scale, cy + dy * scale]) : { lng: spot.lon, lat: spot.lat };
  return (
    <Marker longitude={lng} latitude={lat} style={{ pointerEvents: "none", zIndex: 4 }}>
      <Box data-testid="spot" data-kind={spot.kind} data-outside={outside} sx={{ position: "relative" }}>
        <SpotIcon kind={spot.kind} size={40} />
        {outside && <Box sx={{ position: "absolute", inset: 0, transform: `rotate(${Math.atan2(dy, dx)}rad)`,
          "&::after": { content: '""', position: "absolute", left: "calc(50% + 28px)", top: "calc(50% - 9px)", borderLeft: `12px solid ${themeColor("text-primary")}`, borderTop: "9px solid transparent", borderBottom: "9px solid transparent" } }} />}
      </Box>
    </Marker>
  );
}

function pointAt(p: Position | undefined): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: p ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [p.lon, p.lat] } }] : [],
  };
}
