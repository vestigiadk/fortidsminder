import { Box, Link, Typography } from "@mui/material";
import { useMeta } from "../api/client";
import { formatCount } from "../geo";
import logo from "../assets/vestigia-logo.svg";
import logoDark from "../assets/vestigia-logo-dark.svg";
import { contact, siteName } from "../site";
import { useDark } from "./Appearance";
import { Page, Section } from "./Page";
import { vestigiaUrl } from "./Vestigia";

export function About({ onBack }: { onBack: () => void }) {
  const { data } = useMeta();
  const dark = useDark();
  const countIn = (group: string) => data?.types.filter((t) => t.group === group).reduce((sum, t) => sum + t.count, 0) ?? 0;
  const buildings = countIn("Fredede bygninger");
  const churches = countIn("Kirker");
  const updated = data?.updatedAt && new Intl.DateTimeFormat("da-DK", { dateStyle: "long" }).format(new Date(data.updatedAt));
  return (
    <Page title={siteName} tab="Om guiden" onBack={onBack}>
      <Section>
        <Typography>
          Danmark har en lang og spændende historie. Resterne af den kan man se og røre rundt omkring i landet. Det er fascinerende at mærke dens vingesus, når man ser på en mørtelfuge, som blev lagt af en murer for tusind år siden. Når man lytter til rislen fra en kilde, vores forgængere opsøgte for dens helbredende kraft. Eller når man står på en borgbanke og nyder den samme udsigt som konger og dronninger fra et for længst lukket kapitel. Så føler man sig forbundet med fortiden.
        </Typography>
        <Typography>
          Næste gang du har lyst til frisk luft, kan du bruge Find Fortiden til at give din travetur retning og indhold. Der er fortidsminder i hele landet, og de venter bare på at blive opdaget af dig.
        </Typography>
        <Typography>
          God tur!
        </Typography>
      </Section>
      <Section title="Data">
        <Typography>
          På Find Fortiden kan du finde {data ? `alle ${formatCount(data.total - buildings - churches)}` : "Danmarks"} beskyttede fortidsminder, der står i Slots- og Kulturstyrelsens officielle register. Guiden er ikke en officiel tjeneste.
        </Typography>
        <Typography>
          Oplysningerne kommer fra <Link href="https://kulturarv.slks.dk/">Fund og Fortidsminder</Link>, som Slots- og Kulturstyrelsen og de arkæologiske museer vedligeholder.{updated && ` De er senest hentet ${updated}.`} Styrelsen angiver, at dokumentationen er udgivet under <Link href="https://creativecommons.org/licenses/by-nc-nd/4.0/deed.da">CC BY-NC-ND 4.0</Link>. Grupperingen af typerne er guidens egen. Det samme er samlingen i listen af fortidsminder med samme navn, som ligger tæt på hinanden.
        </Typography>
        <Typography>
          Inddelingen i perioder er også guidens egen forenkling af registerets dateringer, og alle årstal er omtrentlige. Mange gravhøje er kun dateret til oldtiden. Dem finder du ved at vælge hele oldtiden, men ikke under de enkelte perioder.
        </Typography>
      </Section>
      {buildings > 0 && <Section title="Fredede bygninger">
        <Typography>
          Guiden viser også {formatCount(buildings)} fredede bygninger og anlæg, for eksempel slotte, møller, fyr og stationer. Når du zoomer ind på kortet, er de huse. Navn, byggeår og placering kommer fra Slots- og Kulturstyrelsens register over <Link href="https://kulturarv.slks.dk/">fredede og bevaringsværdige bygninger</Link>. Typerne er vores egne.
        </Typography>
        <Typography>
          Registeret rummer flere tusinde fredede bygninger mere. Mange af dem er private hjem, og dem viser guiden ikke vej til. Vi har derfor udvalgt stederne i hånden. Nogle få er også bolig, og så står det ved stedet. Registeret fortæller ikke, om man kan komme ind, så »Kan besøges« og »Ses udefra« er vores vurdering. Ser du en fejl, må du gerne skrive til <Link href={`mailto:${contact}`}>{contact}</Link>.
        </Typography>
      </Section>}
      {churches > 0 && <Section title="Kirker">
        <Typography>
          Guiden viser {formatCount(churches)} kirker. Når du zoomer ind på kortet, er de kors. Navne, placering og links kommer fra <Link href="https://www.wikidata.org/">Wikidata</Link>. Nogle få fredede kirker står i stedet under fredede bygninger, og kirkeruiner og kirketomter under fortidsminder.
        </Typography>
        <Typography>
          Byggetiden kommer fra Bygnings- og Boligregistret (BBR) og er sammenholdt med andre kilder. Middelalderkirker står uden årstal, fordi registerets år for dem er skøn. Mangler byggetiden, er vi ikke sikre på den, og så finder du kirken ved at vælge hele historisk tid. Links til kirkernes websteder kommer fra <Link href="https://sogn.dk/">sogn.dk</Link>. Den grundige beskrivelse finder du i Nationalmuseets værk <Link href="https://danmarkskirker.natmus.dk/">Danmarks Kirker</Link>, som guiden linker til, når kirken er med dér. Ser du en fejl, må du gerne skrive til <Link href={`mailto:${contact}`}>{contact}</Link>.
        </Typography>
      </Section>}
      <Section title="Værd at besøge">
        <Typography>
          Filteret viser de fortidsminder, som Slots- og Kulturstyrelsens register udpeger som verdensarv, national eller lokal seværdighed, og dem, der har et skilt på stedet. Fredede bygninger er med, når man kan besøge dem, og det er alle kirker også. Vi har selv tilføjet de fem vikingeborge og de to høje i Jelling som verdensarv, fordi registeret mangler dem. Skiltet er med, fordi det gør det lettere at forstå, hvad man ser. Fortidsminderne er tegnet lidt større på kortet. Registeret er ikke fuldstændigt, og mange andre fortidsminder er også et besøg værd.
        </Typography>
      </Section>
      <Section title="Gemt og besøgt">
        <Typography>
          Du kan gemme fortidsminder, du er særligt interesseret i, eller markere dem, du allerede har besøgt. Når du markerer et gemt sted som besøgt, bliver det fjernet fra dine gemte steder. Vil du tilbage en anden gang, kan du gemme det igen.
        </Typography>
        <Typography>
          Når du har markeret et sted som besøgt, kan du med knappen »Besøgt« ved filtrene vælge at se alle steder, kun se de besøgte eller skjule dem.
        </Typography>
        <Typography>
          Hvis du benytter denne funktion uden at logge ind, vil dine markeringer kun blive husket i den browser, du bruger. Listen sendes ikke til vores server og følger ikke med til dine andre enheder. Den forsvinder, hvis du sletter browserens data, eller hvis der går lang tid, uden at du bruger guiden.
        </Typography>
        {data?.accounts && <Typography>
          Hvis du vælger at oprette en konto og logge ind, har du mulighed for at gemme dine markeringer og se dem på tværs af dine forskellige enheder.
        </Typography>}
      </Section>
      <Section title="Din placering">
        <Typography>
          Når du filtrerer på fortidsminder »i nærheden«, beregner din egen enhed afstandene. Listen følger med, når du flytter dig, indtil du slår filteret fra igen. Siden sender ikke din præcise placering til vores server. Kortet viser området omkring dig, så vores servere modtager det kortudsnit, du ser.
        </Typography>
        <Typography>
          Har du givet adgang til din placering, holder guiden øje med den, mens den er åben, og foreslår at markere et fortidsminde som besøgt, når du er tæt på det. Det foregår også kun på din egen enhed. Siger du nej tak, bliver du ikke spurgt om stedet igen.
        </Typography>
      </Section>
      <Section title="Artikler">
        <Typography>
          Mange fortidsminder har et link til en artikel i <Link href="https://trap.lex.dk/">Trap Danmark</Link> eller et andet værk på <Link href="https://lex.dk/">Lex, Danmarks Nationalleksikon</Link>. Guiden finder artiklerne ud fra navn, type og placering og viser kun dem, der passer tydeligt. De almindeligste typer af fortidsminder har også et link til en artikel om typen. En del af koblingerne kommer fra <Link href="https://www.wikidata.org/">Wikidata</Link>.
        </Typography>
      </Section>
      <Section title="Parkering, toiletter og kørestol">
        <Typography>
          Oplysningerne kommer fra <Link href="https://www.openstreetmap.org/copyright">OpenStreetMaps bidragydere</Link> (<Link href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</Link>) og fra GeoFA, hvor kommuner og Naturstyrelsen registrerer friluftsfaciliteter. Data fra GeoFA: <Link href="https://www.geodanmark.dk/home/vejledninger/vilkaar-for-data-anvendelse/">@geodanmark</Link> (<Link href="https://creativecommons.org/licenses/by/4.0/deed.da">CC BY 4.0</Link>). Er kilderne uenige om et toilet, viser guiden den dårligste vurdering. Kørestolsadgang er kun vurderet for ganske få fortidsminder.
        </Typography>
      </Section>
      <Section title="Solopgang og solnedgang">
        <Typography>
          De færreste fortidsminder er oplyst. Derfor viser guiden, hvornår solen går ned ved stedet, eller hvornår den står op igen, hvis den er gået ned. Din egen enhed beregner tidspunktet ud fra fortidsmindets placering. Det kan være et par minutter forkert, og bakker og skov kan gøre det mørkt tidligere.
        </Typography>
      </Section>
      <Section title="Byer, øer og kommuner">
        <Typography>
          Når du søger, foreslår guiden også byer, øer og kommuner. Listen kommer fra <Link href="https://www.openstreetmap.org/copyright">OpenStreetMaps bidragydere</Link> (<Link href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</Link>) og ligger på Find Fortidens egen server, så dine søgninger ikke sendes videre til andre.
        </Typography>
      </Section>
      <Section title="Kortdata">
        <Typography>
          Kortet er tegnet til Find Fortiden ud fra data fra <Link href="https://www.openstreetmap.org/copyright">OpenStreetMaps bidragydere</Link> (<Link href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</Link>), som <Link href="https://protomaps.com/">Protomaps</Link> gør klar til brug. Terræn, luftfoto og målebordsblade er fra <Link href="https://datafordeler.dk/vejledning/brugervilkaar/dmikg-geografiske-data/">Danmarks Meteorologiske Institut, Kort og Grunddata</Link> (<Link href="https://creativecommons.org/licenses/by/4.0/deed.da">CC BY 4.0</Link>). Alle kort kommer fra vores egne servere, så din adresse ikke sendes videre.
        </Typography>
      </Section>
      <Section title="Kildekode">
        <Typography>
          Koden til findfortiden.dk er åben for alle og ligger på <Link href="https://github.com/vestigiadk/findfortiden">GitHub</Link>. Du er meget velkommen til at læse den, foreslå forbedringer eller rette fejl. På forhånd tak.
        </Typography>
        <Typography>
          Koden er udgivet under EU's egen open source-licens, <Link href="https://eupl.eu/1.2/da/">EUPL 1.2</Link>. Du må bruge, ændre og dele den, også kommercielt. Deler du en ændret udgave eller driver en tjeneste med den, skal din kode være åben på samme måde. Licensen gælder ikke Vestigias navn og logo, Find Fortidens logo eller data fra kilderne ovenfor.
        </Typography>
        <Typography>
          Her er <Link href="/licenses.txt">licenserne</Link> for de biblioteker og skrifttyper, guiden bruger.
        </Typography>
      </Section>
      <Section title="Hvem står bag">
        <Link href={vestigiaUrl} sx={{ display: "block", width: "fit-content", mt: 0.5, mb: 2 }}>
          <Box component="img" src={dark ? logoDark : logo} alt="Vestigia" sx={{ display: "block", height: 64, maxWidth: "100%", width: "auto" }} />
        </Link>
        <Typography>
          Find Fortiden er bygget af Vestigia, som arbejder med kulturformidling og historiefortælling. Find os på <Link href={vestigiaUrl}>vestigia.dk</Link>.
        </Typography>
      </Section>
    </Page>
  );
}
