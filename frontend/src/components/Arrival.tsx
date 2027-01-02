import { Alert, Box, Button, Snackbar } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { noFilters, usePoints } from "../api/client";
import { at, distance, type Position } from "../geo";
import { follow, hasAccess } from "../locate";
import { decline, isDeclined, useMine } from "../mine";
import { type Message, MessageBar, useToggle } from "./Mine";

/** Så tæt på regner vi med, at man er ved stedet. Registeret har kun ét punkt, også for store anlæg. */
const reach = 20;
/** Er placeringen mere usikker end det, kan den ikke bruges til at udpege et sted. */
const accurate = 50;
/** Så længe skal man have været der, så man ikke bliver spurgt, mens man kører forbi. */
const stay = 5_000;
/** Så langt væk er spørgsmålet ikke længere relevant. */
const gone = 500;

type Spot = Position & { id: number; name: string; group: number };
type Props = { /** »I nærheden« er slået til, så vi har lov at se placeringen. */ near: boolean; openId: number | undefined; quiet: boolean; /** Listen står ved siden af kortet, så der er plads i bunden. */ desktop: boolean };

/** Foreslår at markere et sted som besøgt, når man er ved det. Beder aldrig selv om adgang til placeringen. */
export function Arrival({ near, ...props }: Props) {
  const [access, setAccess] = useState(false);
  // Med »I nærheden« kan man lige have givet adgang, så spørg igen.
  useEffect(() => {
    let current = true;
    hasAccess().then((yes) => { if (current) setAccess(yes); });
    return () => { current = false; };
  }, [near]);
  return near || access ? <Suggestion {...props} /> : null;
}

function Suggestion({ openId, quiet, desktop }: Omit<Props, "near">) {
  const { data } = usePoints(noFilters);
  const { besoegt } = useMine();
  const toggle = useToggle();
  const [spot, setSpot] = useState<Spot>();
  const [message, setMessage] = useState<Message>();
  // Grupper, der er svaret på, eller hvor man selv har mærket et sted. Fjerner man mærket igen, spørger vi ikke.
  const settled = useRef(new Set<number>());
  const latest = useRef({ besoegt, openId });
  latest.current = { besoegt, openId };

  useEffect(() => {
    if (!data) return;
    let here: Position | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const since = new Map<number, number>();
    const look = () => {
      clearTimeout(timer);
      if (!here) return;
      const { besoegt, openId } = latest.current;
      const now = Date.now();
      const close: (Spot & { away: number })[] = [];
      for (const f of data.features) {
        const group = f.properties.group ?? f.id;
        // Har man mærket én af flere høje ved siden af hinanden, skal man ikke spørges om hver af de andre.
        if (besoegt[f.id]) settled.current.add(group);
        const away = distance(here, at(f));
        if (away <= reach) close.push({ ...at(f), id: f.id, name: f.properties.name, group, away });
      }
      for (const id of since.keys()) if (!close.some((c) => c.id === id)) since.delete(id);
      for (const { id } of close) if (!since.has(id)) since.set(id, now);

      const open = close.filter(({ group }) => !settled.current.has(group) && !isDeclined(group));
      const left = ({ id }: Spot) => since.get(id)! + stay - now;
      const best = open.filter((c) => left(c) <= 0).sort((a, b) => Number(b.id === openId) - Number(a.id === openId) || a.away - b.away)[0];
      // Et forslag bliver stående, så det ikke skifter under fingeren.
      setSpot((shown) => (shown && !settled.current.has(shown.group) && distance(here!, shown) < gone ? shown : best));
      const waits = open.map(left).filter((ms) => ms > 0);
      if (waits.length) timer = setTimeout(look, Math.min(...waits));
    };
    const stop = follow((p, accuracy) => { if (accuracy <= accurate) { here = p; look(); } });
    // Når siden vises igen, kan man være et helt andet sted.
    const hidden = () => { if (document.hidden) { clearTimeout(timer); here = undefined; since.clear(); } };
    document.addEventListener("visibilitychange", hidden);
    return () => { stop(); clearTimeout(timer); document.removeEventListener("visibilitychange", hidden); };
  }, [data]);

  const answer = (yes: boolean) => {
    if (!spot) return;
    settled.current.add(spot.group);
    if (yes) setMessage(toggle("besoegt", spot.id) ?? { text: `${spot.name} er markeret som besøgt.` });
    else decline(spot.group);
    setSpot(undefined);
  };
  return <>
    {spot && !besoegt[spot.id] && !quiet && (
      <Snackbar open anchorOrigin={{ vertical: desktop ? "bottom" : "top", horizontal: "center" }}>
        <Alert severity="info" variant="standard" icon={false} role="status" sx={{ bgcolor: "background.raised", color: "text.primary", border: "2px solid", borderColor: "text.primary", boxShadow: 6 }}>
          Du er tæt på <strong>{spot.name}</strong>. Vil du markere stedet som besøgt?
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
            <Button variant="contained" onClick={() => answer(true)}>Markér som besøgt</Button>
            <Button onClick={() => answer(false)}>Nej tak</Button>
          </Box>
        </Alert>
      </Snackbar>
    )}
    <MessageBar message={message} onClose={() => setMessage(undefined)} />
  </>;
}
