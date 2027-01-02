# Appen

En tynd skal om [findfortiden.dk](https://findfortiden.dk/), lavet med [Capacitor](https://capacitorjs.com/). Ændringer på siden slår igennem i appen uden en ny udgave. Brug uden net ligger i sidens egen service worker (`frontend/src/sw.js`).

## Widget

iPhone-appen har en widget med de nærmeste steder, man ikke har besøgt (`ios/App/Widget`, kræver iOS 17). Den er skrevet i Swift, så ændringer i den kræver en ny udgave.

Appen og widgetten deler et lager på telefonen, App Group `group.dk.vestigia.findfortiden` (`ios/App/Shared/Places.swift`). Appen henter stederne fra findfortiden.dk, når den åbnes, højst én gang om ugen, og siden giver den de gemte og besøgte steder (`frontend/src/widget.ts`). Widgetten regner selv afstandene ud, så placeringen forlader ikke telefonen.


GitHub bygger Android- og iPhone-appen, når noget her ændres (`.github/workflows/app.yml`), og prøver dem i en emulator og en simulator. Prøveudgaven til Android ligger som `find-fortiden-android` under kørslen. Den er signeret med en tilfældig nøgle, så fjern den gamle fra telefonen, før du installerer en ny.

Med Java 21 og Android SDK kan den også bygges selv:

```sh
npm ci && npm run sync
cd android && ./gradlew assembleDebug
```

Til iPhone kræver det Xcode: `npm ci && npm run sync:ios`, og åbn så `ios/App/App.xcodeproj`.

## TestFlight

`gh workflow run testflight.yml` bygger iPhone-appen fra `main`, signerer den og sender den til TestFlight. Nøglen til App Store Connect ligger som `ASC_KEY`, `ASC_KEY_ID` og `ASC_ISSUER_ID` i miljøet `appstore` på GitHub, som kun `main` har adgang til.

## Google Play

`gh workflow run googleplay.yml` bygger Android-appen fra `main` som `find-fortiden-googleplay` (`.aab`), signeret med vores upload-nøgle, og lægger den i den interne test. GitHub får adgang uden en nøgle, se `gcp/googleplay.tf` i `vestigiadk/infra`. Kontoen må kun udgive til test og rette butikssiden; udgivelse til alle sker i Play Console. Upload-nøglen ligger som `UPLOAD_KEY` og `UPLOAD_PASSWORD` i miljøet `googleplay` på GitHub, som kun `main` har adgang til. Google signerer selv den app, folk henter, så går upload-nøglen tabt, kan den erstattes i Play Console.

## Butiksbilleder

Billederne til App Store og Google Play ligger i `butik/`, og filnavnene bestemmer rækkefølgen. `node butik/billeder.mjs` tager dem igen af findfortiden.dk; ikon og banner laves i hånden.

`gh workflow run butik.yml` tjekker billederne og adgangen uden at ændre noget. `gh workflow run butik.yml -f erstat=true` skifter billederne begge steder. Kørslen sender ikke appen til godkendelse og udgiver ikke noget.
