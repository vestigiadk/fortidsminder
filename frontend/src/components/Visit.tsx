import { Box, Link as MuiLink, Typography } from "@mui/material";
import { CarIcon, SunHorizonIcon, ToiletIcon, WheelchairIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import type { components } from "../api/schema";
import { formatDistance, type Position } from "../geo";
import { setHovered, showsOnMap, type Spot } from "../hovered";
import { placeLink } from "../maps";
import { describeSun } from "../sun";

type Access = components["schemas"]["Access"];
type Facility = components["schemas"]["Facility"];

const toiletStatus = { yes: "egnet til kørestol", limited: "delvist egnet til kørestol", no: "ikke egnet til kørestol" };
const siteStatus = { yes: "egnet", limited: "delvist egnet", no: "ikke egnet" };

/** Dagslys, parkering, toiletter og kørestolsadgang. Det, vi ikke ved, siger vi, at vi ikke ved. */
export function Visit({ access, unlit }: { access: Access; /** Stedet er sjældent oplyst, så man skal nå det, mens det er lyst. */ unlit?: Position }) {
  const { parking, toilet, wheelchairToilet, site } = access;
  useEffect(() => () => setHovered(undefined), []);
  return (
    <Box component="section" aria-labelledby="visit">
      <Typography variant="h2" id="visit" sx={{ mt: 3 }}>Før du tager afsted</Typography>
      <Box component="ul" sx={{ listStyle: "none", p: 0, m: 0, mt: 1, display: "grid", gap: 1.5 }}>
        {unlit && <Row icon={<SunHorizonIcon size={22} aria-hidden />}><Sun place={unlit} /></Row>}
        <Row icon={<CarIcon size={22} aria-hidden />}>
          {parking ? <Place kind="parking" label="Parkering" facility={parking} /> : "Vi kender ingen parkeringsplads inden for 1 km."}
        </Row>
        <Row icon={<ToiletIcon size={22} aria-hidden />}>
          {toilet
            ? <><Place kind="toilet" label="Toilet" facility={toilet} />{toilet.wheelchair ? `, ${toiletStatus[toilet.wheelchair]}` : ". Kørestolsadgang er ukendt"}.</>
            : "Vi kender intet offentligt toilet inden for 2 km."}
          {wheelchairToilet && <Box><Place kind="toilet" label="Toilet egnet til kørestol" facility={wheelchairToilet} />.</Box>}
        </Row>
        <Row icon={<WheelchairIcon size={22} aria-hidden />}>
          {site
            ? `Kommunen eller Naturstyrelsen har registreret »${site.name}« som ${siteStatus[site.wheelchair]} til kørestol.`
            : "Vi ved ikke, om stedet er tilgængeligt med kørestol."}
        </Row>
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
        Afstande er i luftlinje, og forholdene kan have ændret sig. Kilder: <MuiLink href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" color="inherit">OpenStreetMap</MuiLink> og <MuiLink href="https://www.geodanmark.dk/home/vejledninger/vilkaar-for-data-anvendelse/" target="_blank" rel="noreferrer" color="inherit">@geodanmark</MuiLink>.
      </Typography>
    </Box>
  );
}

function Sun({ place }: { place: Position }) {
  const [now, setNow] = useState(Date.now);
  // Siden kan stå åben hen over solnedgang.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return describeSun(place, now);
}

const Row = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <Box component="li" sx={{ display: "flex", gap: 1.25, "& > svg": { flexShrink: 0, mt: "1px" } }}>{icon}<Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>{children}</Box></Box>
);

const Place = ({ kind, label, facility }: { kind: Spot["kind"]; label: string; facility: Facility }) => (
  <MuiLink {...placeLink(facility, label)} {...showsOnMap({ kind, lon: facility.lon, lat: facility.lat })}>{label} {formatDistance(facility.distance)} væk</MuiLink>
);
