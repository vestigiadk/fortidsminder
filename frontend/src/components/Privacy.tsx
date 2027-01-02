import { Link, Typography } from "@mui/material";
import { contact } from "../site";
import { Page, Section } from "./Page";

/** De samme oplysninger står i brugerens egne data, internal/web/accountdata.go. */
export function Privacy({ onBack }: { onBack: () => void }) {
  return (
    <Page title="Privatliv" onBack={onBack}>
      <Section>
        <Typography>Du kan bruge hele guiden uden konto. Her står, hvad vi gemmer, hvis du opretter en, og hvad der bliver gemt, når du bare besøger guiden.</Typography>
      </Section>
      <Section title="Hvad vi gemmer">
        <Typography>Har du en konto, gemmer vi din mailadresse, de steder, du har gemt eller markeret som besøgt, og hvornår du gjorde det. Listen er kun synlig for dig, når du er logget ind. Vi bruger den ikke til andet end at vise dig den, og vi giver den ikke videre til andre formål.</Typography>
      </Section>
      <Section title="Hvorfor vi må">
        <Typography>Vi behandler oplysningerne for at levere den konto, du selv har bedt om. Det er databeskyttelsesforordningens artikel 6, stk. 1, litra b.</Typography>
      </Section>
      <Section title="Hvem der hjælper os">
        <Typography>Vi bruger to leverandører til at drive guiden. Den ene er Scaleway, et fransk firma, der udlejer servere. Hos dem ligger både guiden og den database, hvor din konto er gemt.</Typography>
        <Typography>Den anden er Lettermint, en hollandsk tjeneste, der sender mails. Du logger ind med en kode i stedet for en adgangskode, og det er Lettermint, der sender koden til dig. Derfor får de din mailadresse.</Typography>
        <Typography>Begge handler på vores vegne som databehandlere, og oplysningerne bliver i EU.</Typography>
      </Section>
      <Section title="Hvor længe">
        <Typography>Oplysningerne på din konto bliver liggende, til du fjerner dem eller sletter kontoen. Sletningen sker med det samme. Vores sikkerhedskopier overskrives efter syv dage. Imens husker vi kontoens nummer og oprettelsestidspunkt, men ikke din mailadresse, så vi kan slette kontoen igen, hvis vi må gendanne en kopi.</Typography>
        <Typography>Når du beder om en kode, gemmer vi din mailadresse i omkring et døgn for at begrænse misbrug, også hvis du ikke ender med at oprette en konto.</Typography>
        <Typography>Lettermint sletter mailen med koden og din adresse efter 28 dage, også selv om du sletter kontoen før. Deres sikkerhedskopier forsvinder op til 14 dage senere, og statistik over mails, hvor adressen er erstattet af en kode, efter 90 dage. Kan en mail ikke leveres, eller melder du den som spam, står adressen på Lettermints spærreliste, indtil vi fjerner den. <Link href={`mailto:${contact}`}>Skriv til os</Link>, hvis du vil have den fjernet.</Typography>
      </Section>
      <Section title="Når du besøger guiden">
        <Typography>Når nogen besøger guiden, også uden konto, gemmer Scaleway IP-adresse, tidspunkt og browsertype i 70 dage af hensyn til drift og sikkerhed. Hvilke sider det gælder, gemmes ikke.</Typography>
        <Typography>Beder du om en kode til at logge ind, husker serveren også din IP-adresse i op til en time for at begrænse misbrug. Den bliver ikke skrevet i databasen.</Typography>
        <Typography>Alle kort kommer fra vores egne servere hos Scaleway. Hverken OpenStreetMap eller Datafordeleren, som data kommer fra, får din IP-adresse eller ved, hvad du kigger på.</Typography>
      </Section>
      <Section title="Cookies og din browser">
        <Typography>Vi bruger kun cookies, når du logger ind. Den ene bruges i ti minutter, mens du skriver koden. Den anden holder dig logget ind og forsvinder, når du lukker browseren. Sætter du flueben ved »Husk mig på denne enhed«, bliver den liggende i op til et halvt år, efter du sidst har brugt guiden. Du kan altid fjerne den ved at logge ud. Vi bruger ikke cookies til at følge dig.</Typography>
        <Typography>De steder, du gemmer eller markerer som besøgt, huskes i din browser. Det samme gør dit valg af lyst eller mørkt udseende og de steder, du har sagt nej til at markere som besøgt, når guiden foreslog det. Når du gemmer et sted eller markerer det som besøgt, lægger vi også selve guiden, oplysningerne om dine gemte og besøgte steder og kortet omkring dem der, så du kan bruge dem uden net. Det hele bliver fjernet igen, når du ikke har flere gemte eller besøgte steder, eller når du logger ud.</Typography>
        <Typography>Bruger du appens widget på iPhone, får den en kopi af listen over dine gemte og besøgte steder og husker den seneste placering, den har fået af telefonen. Afstandene regnes ud på telefonen, så hverken placeringen eller listen sendes videre af widgetten.</Typography>
      </Section>
      <Section title="Dine rettigheder">
        <Typography>Når du er logget ind, kan du under »Din konto« se alt, vi har gemt om dig, hente det som PDF eller JSON og bede os glemme dig. Du har også ret til at få forkerte oplysninger rettet, til at gøre indsigelse og til at bede om, at brugen begrænses. Er du utilfreds, kan du klage til <Link href="https://www.datatilsynet.dk/">Datatilsynet</Link>.</Typography>
      </Section>
      <Section title="Dataansvarlig">
        <Typography>Vestigia<br />Kratvej 43<br />2760 Måløv<br />CVR-nr.: 46487982<br /><Link href={`mailto:${contact}`}>{contact}</Link></Typography>
        <Typography>Skriv til os, hvis du har spørgsmål om dine oplysninger eller vil bruge dine rettigheder.</Typography>
      </Section>
    </Page>
  );
}
