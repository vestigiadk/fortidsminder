# Find Fortiden

En online guide til Danmarks fortidsminder for historieinteresserede, der vil ud og opleve de fysiske spor af Danmarks fortid. Kortet er guidens omdrejningspunkt.

Prototypen gør alle beskyttede fortidsminder, 1.173 udvalgte fredede bygninger og knap 2.500 kirker tilgængelige via opslag og kortsøgning. Guiden bruger indtil videre ingen billeder.

## Kom i gang

Kræver Go 1.27, Node 26 og PostgreSQL med PostGIS. På macOS: `brew install go node postgresql@18 postgis`.

```sh
scripts/dev-db.sh start
export DATABASE_URL=postgres://fortidsminder@127.0.0.1:5433/fortidsminder
go run ./cmd/findfortiden import
(cd frontend && npm ci && npm run build)
HOST=127.0.0.1 go run ./cmd/findfortiden serve
```

Guiden kører derefter på <http://127.0.0.1:8080>. Når du arbejder på frontenden, kan du i stedet køre `npm run dev` i `frontend/` og bruge <http://127.0.0.1:5173>, som henter data fra serveren på port 8080.

Testene køres med:

```sh
(cd frontend && npm test) # kræver Google Chrome og en bygget frontend
TEST_DATABASE_URL=postgres://fortidsminder@127.0.0.1:5433/fortidsminder_test go test ./...
```

`TEST_DATABASE_URL` skal pege på en særskilt database, da testene tømmer tabellerne.

## Sådan hænger det sammen

- **`import`** opretter skemaet, henter alle poster fra WFS'en og udskifter datasættet i én transaktion. Et svar med under 30.000 poster eller under 90 procent af de nuværende afvises, så de gamle data bliver stående. Det samme gør et svar, hvor et felt mangler i over 10 procent af posterne, eller hvor der er for få seværdigheder eller artikler (`internal/wfs/check.go`).
- **`serve-import`** kører samme import ved `POST /import`, så en planlagt opgave kan starte den. Endepunktet har ingen adgangskontrol og må kun køre i en privat container.
- **`fetch`** henter datasættet uden at bruge databasen og skriver det til stdout som gzippet JSON med én post pr. linje. Filen kan sendes til `PUT /import`, når containeren ikke selv kan nå styrelsen. Den kontrolleres på samme måde som en almindelig import.
- **Kortpunkter** gemmes som færdig, gzippet GeoJSON ved hver import, så kortet ikke skal beregnes ved hvert besøg.
- **Grupper:** importen samler fortidsminder med samme navn, når der er højst 500 m fra det ene til det næste. Listen viser hver gruppe som én linje. Kortet viser stadig alle punkter. Grænsen er begrundet i `internal/store/store.go`.
- **`serve`** er webserveren. Den leverer API'et og den byggede frontend, som er indlejret i programmet. Serveren indsætter titel og beskrivelse for hvert fortidsminde, så delte links kan vises med indhold.
- **Frontenden** ligger i `frontend/` og er skrevet i React og TypeScript med MUI, Phosphor-ikoner og MapLibre GL JS. Typerne i `src/api/schema.ts` laves ud fra API-kontrakten med `npm run api-types`.
- **»I nærheden«** beregner afstandene i browseren. Den præcise placering sendes ikke til serveren. Det samme gælder forslaget om at markere et sted som besøgt, når man er ved det (`frontend/src/components/Arrival.tsx`). Det kommer kun, hvis der allerede er givet adgang til placeringen.
- **Uden net** virker selve guiden, »I nærheden«, listerne over gemte og besøgte steder og detaljerne om dem. En service worker (`frontend/src/sw.js`, styret af `frontend/src/offline.ts`) slås først til, når man gemmer et sted eller markerer det som besøgt, og alt fjernes igen, når der ikke er flere af dem. Kortet omkring højst 50 steder, de senest gemte først og så de senest besøgte, og et groft kort over hele landet er med (`frontend/src/tiles.ts`). Det fylder 2-5 MB pr. sted. Terræn, luftfoto og gamle kort kræver net.
- **Database:** PostgreSQL med PostGIS og `pg_trgm`. CI tester mod PostgreSQL 17 og PostGIS 3.5, som Scaleway tilbyder.

| Miljøvariabel | Betydning |
|---|---|
| `DATABASE_URL` | Forbindelse til PostgreSQL. Påkrævet. |
| `PORT` | Port, standard 8080. |
| `HOST` | Adresse at lytte på, standard alle. |

## API

Data kan læses som JSON under `/api/v1`. Kontrakten står i [`internal/web/openapi.yaml`](internal/web/openapi.yaml), og testene holder svarene op mod den.

| Sti | Indhold |
|---|---|
| `/api/v1/monuments` | Søgning med `q`, `type`, `period` (de to sidste kan gentages), `worthVisiting`, `bbox`, `page` og `pageSize` |
| `/api/v1/groups` | Samme søgning, hvor naboer med samme navn er samlet. `group` i `/api/v1/monuments` henter dem i én gruppe |
| `/api/v1/monuments/{id}` | Ét fortidsminde |
| `/api/v1/monuments.geojson` | Alle punkter, der matcher filteret |
| `/api/v1/places` | Byer, øer og kommuner, hvis navn begynder med `q` |
| `/api/v1/tiles/{layer}/{z}/{x}/{y}` | Kort fra Datafordeleren, kun til guidens eget kort |
| `/api/v1/meta` | Filtre med antal og tidspunkt for seneste import |
| `/api/v1/openapi.yaml` | Kontrakten |

`GET /healthz` svarer uden at kontakte databasen.

Alle svar har `Strict-Transport-Security`, så browsere kun bruger https det næste år. Det kan ikke trækkes tilbage for dem, der har besøgt guiden, før tiden er gået, eller de har fået `max-age=0` over https.

Alle svar har `X-Robots-Tag: noindex`, så søgemaskiner ikke viser prototypen. Fjern headeren i `internal/web/web.go`, når guiden skal kunne findes.

## Datakilder

Opgjort 29. december 2026.

### Fund og Fortidsminder (Slots- og Kulturstyrelsen)

- **WFS:** `https://kulturarv.slks.dk/api/ows/ff/wfs`. Dokumenteret og uden nøgle. Laget `ff:lokalitet_beskyttet` har 35.230 beskyttede fortidsminder med stednavn, anlægstype, datering og punkt. Et svar rummer højst 10.000 poster, så der skal pagineres.
- **JSON:API:** `https://kulturarv.slks.dk/api/ff`. Bruges af styrelsens eget Kulturarvskort, men er ikke nævnt i deres udviklervejledning og kan derfor ændre sig uden varsel. Importen henter seværdighedskategori og skilt herfra med seks kald, da de hverken findes i WFS'en eller i den daglige GeoPackage-eksport. Formidlingstekster og fotos hentes ikke.
- **»Værd at besøge«** er alle kirker, fredede bygninger, man kan besøge, og de 2.632 fortidsminder, der enten er verdensarv (10), national (412) eller lokal seværdighed (619) eller har et skilt på stedet (2.105). Reglerne står i `internal/attraction`. Registeret mærker kun tre som verdensarv, så de fem vikingeborge og de to høje i Jelling er tilføjet i koden. Svigter kilden, stopper importen, og de eksisterende data bliver stående.
- **»Gemt« og »Besøgt«** ligger i brugerens browser (`frontend/src/mine.ts`) og sendes kun til serveren, hvis man er logget ind. Filteret og listen beregnes ud fra kortets punkter, også når de besøgte er skjult, så serveren ikke får at vide, hvor man har været.
- **Nationale seværdigheder:** 415 fortidsminder, heraf 412 med formidlingstekst og 249 med mindst ét offentligt foto.

Styrelsen [skriver](https://slks.dk/omraader/kulturarv/databaserne/rettigheder-til-data/), at al dokumentation, herunder fotos, er udgivet under CC BY-NC-ND 4.0: kreditering, ikke-kommerciel brug og ingen bearbejdelse. Data og fotos fra styrelsen lægges derfor ikke i dette repo.

### Fredede bygninger (Slots- og Kulturstyrelsen)

- **WFS:** `https://kulturarv.slks.dk/api/ows/fb/wfs`. Dokumenteret og uden nøgle. Laget `fb:bygningsinfo_fredningssag` har cirka 7.100 bygninger i 3.861 sager med navn, adresse, byggeår fra BBR og punkt. Enkelte sager har kun et fredet område og hentes fra `fb:sag_flade_fredningsomfang`. Importen laver ét sted pr. sag, og `internal/building` har reglerne.
- **Kun godkendte steder:** registeret rummer tusindvis af private hjem og har intet felt for adgang eller seværdighed. Guiden henter derfor kun de 1.173 sager i `internal/building/approved.csv`, som er gennemgået i hånden. En ny fredning vises ikke, før den er tilføjet der. Filen har sagens nummer og vores egne oplysninger: type, »Kan besøges« eller »Ses udefra«, om nogen bor der, og i få tilfælde et punkt ved en offentlig parkeringsplads eller et museum (OpenStreetMap, ODbL) i stedet for ved et hjem. Styrelsens data ligger ikke i repoet.
- **Hjem:** adressen vises ikke, og de er kun med i »Værd at besøge«, hvis stedet kan besøges.
- **Id** er sagens nummer plus en milliard, så de ikke støder sammen med fortidsmindernes.

### Kirker (Wikidata, BBR, Danmarks Kirker og sogn.dk)

Kirkerne ligger i `internal/church/churches.csv` og følger med programmet, så importen ikke afhænger af en kilde mere. Opgjort 2. januar 2027.

- **Wikidata** (CC0) har leveret navn, kommune, punkt og Lex-id. Udtrækket er de emner i Danmark, der er en kirke eller en undertype.
- **Udeladt:** kirker, der er revet ned eller solgt, og steder, der ikke kunne genfindes i OpenStreetMap og ikke blev bekræftet på anden måde. Kirker, der allerede er med som fredede bygninger, er ikke med to gange.
- **Datering** er enten »Middelalder«, »Opført« og et årstal eller tom. De tomme hører under »Historisk tid, uspecificeret« i periodefilteret. Kilderne er:
  - **[BBR](https://datafordeler.dk/vejledning/brugervilkaar/bygnings-og-boligregistret-bbr/)** (CC BY 4.0), hentet én gang fra Datafordeleren: den største bygning inden for 60 meter. År før 1536 er skøn og vises kun som »Middelalder«. Nyere år er tit en ombygning af en ældre kirke, så de er kun med, når Wikipedia eller Wikidata har samme år, højst tre fra.
  - **Danmarks Kirker:** er de to uenige, eller mangler der et år, er dateringen læst i indledningen til kirkens artikel. Årstallet er indvielsen eller det år, kirken stod færdig.
- **Websted** kommer fra [sogn.dk](https://sogn.dk/), hentet én gang. Svarede adressen ikke den dag, eller førte den til noget andet end en kirke, for eksempel reklamer på et opgivet domæne, linker guiden til sognets side på sogn.dk.
- **[Danmarks Kirker](https://danmarkskirker.natmus.dk/)** er Nationalmuseets værk og dækker cirka to tredjedele af landets kirker. Guiden linker til kirkens side og gengiver ikke andet end dateringen. Linkene er fundet ud fra navn og postnummer.
- **Id** er nummeret i Wikidata plus 1,5 milliarder. Behold derfor nummeret, hvis en kirke rettes, så gemte steder ikke forsvinder.

Listen vedligeholdes i hånden. En rettelse vises efter næste import.

### Lex (Danmarks Nationalleksikon og Trap Danmark)

Guiden linker til artikler, der med sikkerhed handler om fortidsmindet, og gemmer kun titel og adresse. Teksterne er ophavsretligt beskyttede og hentes ikke.

- **Automatisk:** `https://trap.lex.dk/api/map/v1/featurePoints?index=<kommune>` leverer navn, link og position for alle artikler i en kommune. Tjenesten bruges af kortet på trap.lex.dk, men er ikke dokumenteret og kan ændre sig uden varsel. Importen kalder den én gang pr. kommune og matcher på type, navn og position. Reglerne står i `internal/lex/match.go`. Er der tvivl, kommer der ikke et link.
- **I hånden:** `internal/lex/curated.csv` har de skrevne artikler, som reglerne ikke kan finde. De fleste på lex.dk er koblet via Wikidatas egenskaber [P3596](https://www.wikidata.org/wiki/Property:P3596) og [P8313](https://www.wikidata.org/wiki/Property:P8313) (CC0) og derefter gennemgået. Filens kolonner er fortidsmindets id, titel og adresse.
- **Typerne:** `frontend/src/kinds.tsx` kobler anlægstyper til artikler om selve typen, for eksempel gravhøje. Listen vedligeholdes i hånden. Typer uden en passende artikel har ikke noget link.

Svigter kilden, stopper importen, og de eksisterende data bliver stående.

### Wikimedia

Wikidata-egenskaben [P3596](https://www.wikidata.org/wiki/Property:P3596) kobler emner til Fund og Fortidsminder. 630 af de koblede emner har et billede. Licens og kreditering skal aflæses for hvert enkelt billede på Wikimedia Commons.

### Parkering, toiletter og kørestolsadgang

Importen finder den nærmeste parkering inden for 1 km, det nærmeste toilet inden for 2 km og kommunens vurdering af formidlingssteder inden for 50 m. Reglerne står i `internal/access`.

- **OpenStreetMap** hentes med ét kald til [Overpass](https://overpass-api.de/). Private pladser og pladser for kunder udelades. Data er under [ODbL](https://www.openstreetmap.org/copyright), som kræver kreditering og stiller krav til databaser, der bygger på dem.
- **GeoFA** (Geografiske Fagdata i GeoDanmark) hentes fra `https://geofa.geodanmark.dk/api/v2/sql/fkg`, laget `t_5800_fac_pkt`. Data er under [CC BY 4.0](https://www.geodanmark.dk/home/vejledninger/vilkaar-for-data-anvendelse/) og krediteres med »@geodanmark« og et link til vilkårene.

### Byer, øer og kommuner

Søgningen finder dele af ord i navn, type, datering og numre. Ord, som folk bruger, men registeret ikke gør (»gravhøj«, »jættestue«, »køkkenmødding«), står i `internal/kind/words.go` og virker fra næste import.

Søgefeltet foreslår også byer, øer og kommuner. De ligger i `internal/place/places.csv`, så søgningerne ikke sendes til andre. Filen er et udtræk fra OpenStreetMap og hentes igen med `scripts/places.py`. Det kræver ingen import.

Filen er © OpenStreetMaps bidragydere og udgivet under [ODbL](https://www.openstreetmap.org/copyright), ikke under kodens licens. Danske Stednavne og DAWA er fravalgt: Dataforsyningens API kræver en nøgle.

### Ansvarlige museer

Registeret angiver kun museets navn, og nogle af navnene er forældede. `internal/museum/museums.csv` oversætter dem til det navn, museet selv bruger, og til dets websted. Listen vedligeholdes i hånden og kræver ingen ny import. Importen advarer i loggen, hvis registeret nævner et museum, der mangler i listen.

### Kortet

Kortet er vores eget. Farver, veje og navne bestemmes i `frontend/src/mapStyle.ts`, og browseren tegner det selv ud fra vektorfliser. Data er fra OpenStreetMap, som altid skal krediteres synligt på kortet, og fliserne er et udtræk af [Protomaps' daglige udgave](https://docs.protomaps.com/basemaps/downloads). De ligger som [PMTiles](https://docs.protomaps.com/pmtiles/) i en bucket hos Scaleway og opdateres med `infra/kort.sh`.

### Datafordeleren

Terræn (Danmarks Højdemodel), luftfoto (GeoDanmark) og kort fra 1800-tallet hentes som WMS fra `https://wms.datafordeler.dk`. De høje målebordsblade mangler Sønderjylland, som var tysk, så dér bruges de preussiske. Reglerne står i `internal/tiles`.

Serveren henter kortene, så nøglen ikke kommer ud i browseren, og gemmer de senest brugte i hukommelsen. Nøglen gives i miljøvariablen `DATAFORDELER_API_KEY`. Uden den er kortvælgeren skjult.

[Vilkårene](https://datafordeler.dk/vejledning/brugervilkaar/dmikg-geografiske-data/) er CC BY 4.0 med kreditering af »Danmarks Meteorologiske Institut, Kort og Grunddata«.

## Konti

Konti er slået fra, indtil `ACCOUNTS_DATABASE_URL` er sat. Man logger ind med en engangskode på mail, så der er ingen adgangskoder. Koden står i `internal/account` og `frontend/src/account.ts`.

- **Egen database.** Brugerne ligger ikke sammen med fortidsminderne, så importen har ikke adgang til dem, og webserveren kan stadig kun læse fortidsminderne. Tabellerne oprettes ved første brug.
- **Koden** virker i 10 minutter, kun én gang, kun i den browser, der bad om den, og højst til fem forsøg. Der sendes højst 3 koder på et kvarter og 10 på et døgn til samme adresse og højst 300 i alt på et døgn. Samme forbindelse kan få 10 i timen. Lettermints Starter-plan har 10.000 mails om måneden. Loggen advarer, når tre fjerdedele af døgnets koder er brugt, og melder fejl, når ingen kan logge ind.
- **Databasen** har kun hashværdier af koder og sessioner. En session udløber efter et døgn uden brug, og cookien forsvinder, når browseren lukkes. Har brugeren sat flueben ved »Husk mig på denne enhed«, varer begge 180 dage. Fluebenet er samtykket til cookien og må ikke være sat på forhånd.
- **Uden net** lægges ændringer i kø i browseren og sendes, når der er forbindelse igen.

| Miljøvariabel | |
| --- | --- |
| `ACCOUNTS_DATABASE_URL` | Databasen med brugere |
| `MAIL_TOKEN`, `MAIL_FROM` | Afsendelse med [Lettermint](https://docs.lettermint.co/) |
| `REVIEW_CODE` | Fast kode på seks cifre til testkontoen `app-test@findfortiden.dk`. Apples og Googles testere kan ikke få koden på mail |
| `DELETED_ACCOUNTS` | Konti, der skal slettes igen efter en gendannelse, se nedenfor |
| `ACCOUNTS_MAIL=log` | Skriver koden i loggen i stedet for at sende den. Kun til udvikling |

Lettermint er valgt, fordi de sletter mails og modtageradresser efter 28 dage. Scaleways mailtjeneste gemmer dem, så længe maildomænet er aktivt, og kan ikke slette dem på anmodning ([opgjort 30. december 2026](https://www.scaleway.com/en/docs/transactional-email/reference-content/data-privacy/)). Beder nogen om at få deres adresse fjernet fra Lettermints spærreliste, gøres det i deres kontrolpanel.

Under »Din konto« kan man se alt, der er gemt om en, på en side, som PDF og som JSON, og bede om at blive glemt. Kommer der nye oplysninger i databasen, skal de med i `Service.Data` og `internal/web/accountdata.go`. Beskrivelsen af, hvad oplysningerne bruges til, står både dér og i `frontend/src/components/Privacy.tsx`.

**Gendannelse:** Gendannes databasen `konti` fra en sikkerhedskopi, kommer konti, der er slettet siden kopien blev taget, tilbage. De skal slettes igen:

1. Find loggens linjer »konto slettet« i Cockpit, fra kopien blev taget og til nu. Gør det med det samme, for loggen gemmes kun i syv dage ligesom kopierne. Hver linje slutter med kontoens id og oprettelsestidspunkt, f.eks. `konto=17/2027-01-02T08:15:30.123456Z`.
2. Sæt `TF_VAR_deleted_accounts` til værdierne efter `konto=`, adskilt af mellemrum, og kør `tofu apply`, før databasen gendannes.
3. Find kopiens id, og gendan den. Uden `database-name` skriver `scw` til den database, kopien er taget af, så angiv altid navnet:

   ```sh
   scw -p fortidsminder rdb backup list region=fr-par
   scw -p fortidsminder rdb backup restore <kopiens id> instance-id=<instansens id> database-name=konti region=fr-par
   ```

   Kontrollér bagefter med `scw rdb privilege list`, at brugeren `web` har `all` på `konti`. Ellers sættes det med `scw rdb privilege set`.
4. Udrul igen med `scripts/deploy.sh`, og prøv at logge ind. Serveren sletter kontiene, når den starter, og derefter hver time. Loggen skriver, hvor mange det var.
5. Fjern variablen igen ved næste `apply`.

Prøvet 2. januar 2027 til en ny database, `konti_proeve`: Det tog 8 sekunder, og størrelsen passede, men `web` fik `custom` i stedet for `all`. Login og gendannelse oven i `konti` er ikke prøvet. Slet prøvedatabasen bagefter med `scw rdb database delete`, for den har brugernes data.

## Skal afklares før markedsføring

| Hvem | Hvad |
| --- | --- |
| Slots- og Kulturstyrelsen | Om data fra registrene over fortidsminder og fredede bygninger må bruges og bearbejdes i guiden. De er angivet som CC BY-NC-ND 4.0. Om importen må bruge det udokumenterede JSON:API |
| Lex | Om importen må bruge tjenesten bag kortet på trap.lex.dk. At linke til artiklerne er tilladt |
| Os selv | Hvordan guiden opfylder ODbL for de oplysninger, den udleder af OpenStreetMap og gemmer. Listen over byer, øer og kommuner ligger allerede åbent i repoet under ODbL. Det kræver ingen tilladelse, men databasen kan være omfattet af krav om deling på samme vilkår |
| Kort og Grunddata | Om de historiske kort er omfattet af vilkårene for frie geografiske data. Siden om de høje målebordsblade henviser til dem, men vilkårene nævner ikke kortene |

GeoFA er afklaret: vilkårene tillader brug og bearbejdelse mod kreditering.

## Licens

Licensed under the EUPL.

Koden er udgivet under [European Union Public Licence 1.2](LICENSE) (`EUPL-1.2`). Licensen gælder ikke Vestigias navn og logo (`frontend/src/assets/vestigia-*.svg`), guidens logo (ikonerne i `frontend/public`), `internal/place/places.csv`, data fra kilderne ovenfor eller de biblioteker og skrifttyper, frontenden bruger. De har deres egne vilkår, som ligger på `/licenses.txt`.
