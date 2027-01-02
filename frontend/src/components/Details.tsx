import { Box, Button, Link as MuiLink, Skeleton, Typography } from "@mui/material";
import { ArrowLeftIcon, ArrowSquareOutIcon, BookOpenTextIcon, GlobeIcon, NavigationArrowIcon } from "@phosphor-icons/react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError, type MonumentDetails, noFilters, registerOf, useMonument, usePoints } from "../api/client";
import { describeDating } from "../datings";
import { at, distance } from "../geo";
import { articleAbout, KindIcon } from "../kinds";
import { useOnline } from "../offline";
import { directionsLink, osmUrl, usesMapApp } from "../maps";
import { historicOther, periodOf } from "../periods";
import { frontTitle, nounFor, siteName } from "../site";
import { type Message, MessageBar, MineButtons } from "./Mine";
import { MonumentList, Notice } from "./ResultList";
import { PlaceActions } from "./PlaceActions";
import { Visit } from "./Visit";
import { Marks } from "./Worth";

const works: Record<string, string> = { "trap.lex.dk": "Trap Danmark på Lex", "danmarkskirker.natmus.dk": "Danmarks Kirker, Nationalmuseet" };
const encyclopedia = (url: string) => works[new URL(url).hostname] ?? "Lex – Danmarks Nationalleksikon";

/** Mange fredede bygninger er private hjem. Guiden må ikke få nogen til at gå tættere på end vejen. */
function visitAdvice(visit: NonNullable<MonumentDetails["visit"]>, home: boolean) {
  if (visit === "inside") return `Bygningen er fredet. Tjek åbningstiderne, før du tager afsted.${home ? " En del af stedet er privat bolig, så følg skiltene, og vis hensyn." : ""}`;
  return home ? "Her bor nogen. Se bygningen fra vejen, og vis hensyn til dem, der bor der." : "Bygningen er fredet og kan ses udefra. Den kan ligge på privat grund, så følg skilte og adgangsregler.";
}

/** Kun ord, der ikke kan stå på en linje, skal deles. Registeret skriver navne som »Lille Hareskov//Afd. 126«. */
const longWord = (name: string) => name.split(/[\s/-]+/).some((w) => w.length > 15);

export function Details({ id, onBack, onShow }: { id: number; /** Uden onBack står vejen tilbage og knapperne ved siden af den uden for indholdet. */ onBack?: () => void; onShow: (lon: number, lat: number) => void }) {
  const { data: m, error, refetch } = useMonument(id);
  const { data: points } = usePoints(noFilters);
  const online = useOnline();
  const [message, setMessage] = useState<Message>();

  useEffect(() => {
    document.title = m ? `${m.name}, ${m.type.toLowerCase()} – ${siteName}` : frontTitle;
    return () => { document.title = frontTitle; };
  }, [m]);

  // Flyt fokus til overskriften, så skærmlæsere opdager, at indholdet er skiftet.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (m) heading.current?.focus({ preventScroll: true }); }, [m]);

  const neighbours = useMemo(() => {
    if (!m || !points) return [];
    return points.features
      .filter((f) => f.id !== m.id)
      .map((f) => ({ ...f.properties, ...at(f) }))
      .map((other) => ({ ...other, distance: distance(m, other) }))
      .sort((a, b) => a.distance - b.distance).slice(0, 5);
  }, [m, points]);

  const back = onBack && (
    <Box sx={{ display: "flex", alignItems: "center", position: "sticky", top: 0, zIndex: 1, px: 1.25, py: 0.5, bgcolor: "background.paper" }}>
      <Button onClick={onBack} startIcon={<ArrowLeftIcon size={18} aria-hidden />}>Tilbage til listen</Button>
      {m && <PlaceActions place={m} onShow={onShow} />}
    </Box>
  );
  if (error) {
    const missing = error instanceof ApiError && error.status === 404;
    return <>{back}<Notice action={missing ? undefined : "Prøv igen"} onAction={() => refetch()}>
      {missing ? "Stedet findes ikke. Det kan være fjernet fra registeret." : online ? "Stedet kunne ikke hentes. Tjek din forbindelse." : "Du er uden net. Gemmer du et sted eller markerer det som besøgt, mens du har forbindelse, kan du også læse om det her uden."}
    </Notice></>;
  }
  if (!m) return <>{back}<Box sx={{ px: 2.5 }} role="status" aria-label="Henter stedet"><Skeleton height={56} width="70%" /><Skeleton /><Skeleton width="60%" /></Box></>;

  const p = periodOf(m.period);
  const article = articleAbout(m.type);
  const { building } = m;
  const facts: [string, ReactNode][] = m.church ? [
    ["Kommune", m.municipality],
    ["Koordinater", `${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}`],
  ] : building ? [
    ["Byggeår i BBR", m.dating],
    ["Adresse", building.address],
    ["Kommune", building.municipality],
    ["Sagsnummer", m.siteNo],
    ["Koordinater", `${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}`],
  ] : [
    ["Datering i registeret", m.dating || "Ikke angivet"],
    ["Ansvarligt museum", m.museumUrl ? <MuiLink key="museum" href={m.museumUrl} target="_blank" rel="noreferrer">{m.museum}</MuiLink> : m.museum || "Ikke angivet"],
    ["Koordinater", `${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}`],
  ];
  return (
    <Box component="article" sx={{ pb: 4 }}>
      {back}
      <Box sx={{ px: 2.5 }}>
        <Typography variant="h1" ref={heading} tabIndex={-1} sx={{ "&:focus": { outline: "none" }, hyphens: longWord(m.name) ? "auto" : "manual", overflowWrap: "anywhere" }}>{(m.name.match(/[^/]+\/*|\/+/g) ?? []).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mt: 2 }}>
          <Box sx={{ width: 52, height: 52, flexShrink: 0, borderRadius: "50%", bgcolor: p.color, color: "#fff", display: "grid", placeItems: "center" }}><KindIcon type={m.type} size={30} /></Box>
          <Box>
            {!m.church && <Typography variant="body2" color="text.secondary" sx={{ "&::first-letter": { textTransform: "uppercase" } }}>{nounFor(registerOf(m), 1)}</Typography>}
            <Typography sx={{ fontWeight: 600 }}>{m.type}</Typography>
            {(!m.church || m.period !== historicOther.name) && <Typography color="text.secondary">{building || m.dating.startsWith("Opført") ? m.dating : describeDating(m.dating, m.period)}</Typography>}
          </Box>
        </Box>
        <Marks attraction={m.attraction} sign={m.sign} visit={m.visit} />
        {article && (
          <MuiLink href={article.url} target="_blank" rel="noreferrer" sx={{ display: "inline-flex", alignItems: "center", gap: 1.25, mt: 1, minHeight: 44 }}>
            <BookOpenTextIcon size={22} aria-hidden style={{ flexShrink: 0 }} />Læs om {article.about} på Lex
          </MuiLink>
        )}
        {m.website && (
          <MuiLink href={m.website} target="_blank" rel="noreferrer" sx={{ display: "flex", width: "fit-content", alignItems: "center", gap: 1.25, mt: article ? 0 : 1, minHeight: 44 }}>
            <GlobeIcon size={22} aria-hidden style={{ flexShrink: 0 }} />{new URL(m.website).hostname === "sogn.dk" ? "Sognets side på sogn.dk" : "Kirkens websted"}
          </MuiLink>
        )}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 2.5, "& .MuiButton-root": { px: 1.25 }, "& .MuiButton-startIcon": { mr: 0.75 } }}>
          <Button variant="contained" startIcon={<NavigationArrowIcon size={20} aria-hidden />} {...directionsLink(m, m.name)}>Find vej</Button>
          <MineButtons id={m.id} onMessage={setMessage} />
        </Box>
        {usesMapApp() && <MuiLink href={osmUrl(m)} target="_blank" rel="noreferrer" variant="body2" sx={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>Vis på OpenStreetMap</MuiLink>}
        {m.access && <Visit access={m.access} unlit={m.church || m.visit ? undefined : m} />}
        <Typography variant="body2" sx={{ mt: 2.5, borderLeft: `4px solid ${p.color}`, pl: 1.5 }}>
          {m.church ? "Kirken kan være låst eller i brug til gudstjeneste, bryllup eller begravelse. Tjek åbningstiderne hos sognet, og vis hensyn på kirkegården." : m.visit ? visitAdvice(m.visit, !!building?.home) : "Fortidsmindet er beskyttet og må ikke ændres eller beskadiges. Det kan ligge på privat grund, så følg skilte og adgangsregler."}
        </Typography>
        {m.articles.length > 0 && <>
          <Typography variant="h2" sx={{ mt: 3 }}>Læs mere</Typography>
          <Box component="ul" sx={{ listStyle: "none", p: 0, m: 0, mt: 0.5 }}>
            {m.articles.map((a) => (
              <li key={a.url}>
                <MuiLink href={a.url} target="_blank" rel="noreferrer" sx={{ display: "flex", alignItems: "center", gap: 1.25, minHeight: 48, py: 0.5 }}>
                  <BookOpenTextIcon size={22} aria-hidden style={{ flexShrink: 0 }} />
                  <Box component="span" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    {a.title}{" "}
                    <Typography component="span" variant="body2" color="text.secondary" sx={{ display: "block" }}>{encyclopedia(a.url)}</Typography>
                  </Box>
                </MuiLink>
              </li>
            ))}
          </Box>
        </>}
      </Box>
      <Box sx={{ px: 2.5 }}>
        <Typography variant="h2" sx={{ mt: 3 }}>{m.church ? "Om kirken" : "Fra registeret"}</Typography>
        <Box component="dl" sx={{ mt: 1, mb: 0, display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", rowGap: 1, columnGap: 2, "& dd": { m: 0 }, "& dt": { color: "text.secondary" }, fontSize: 15 }}>
          {facts.filter(([, v]) => v).map(([k, v]) => <Box key={k} sx={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></Box>)}
        </Box>
        <MuiLink href={m.sourceUrl} target="_blank" rel="noreferrer" sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, mt: 2, minHeight: 44 }}>
          {m.church ? "Se kirken på Wikidata" : "Se den officielle registrering"} <ArrowSquareOutIcon size={18} aria-hidden />
        </MuiLink>
      </Box>
      {neighbours.length > 0 && <>
        <Typography variant="h2" sx={{ px: 2.5, mt: 2.5, mb: 0.5 }}>Andre steder tæt på</Typography>
        <MonumentList rows={neighbours} />
      </>}
      <MessageBar message={message} onClose={() => setMessage(undefined)} />
    </Box>
  );
}
