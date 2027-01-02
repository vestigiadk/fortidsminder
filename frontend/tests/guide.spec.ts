import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { buildings, churches, mockApi, neighbours, test } from "./api";

const isMobile = () => test.info().project.name === "mobil";

async function start(page: Page, path = "/", extra: Parameters<typeof mockApi>[1] = []) {
  const seen = await mockApi(page, extra);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(path);
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
  return { seen, errors };
}

/** Folder panelet ud på mobil. */
async function expand(page: Page) {
  if (!isMobile()) return;
  await page.getByRole("button", { name: "Gør listen større" }).click();
}

async function accessible(page: Page, ...except: string[]) {
  // Midt i en farveovergang måler axe en farve, der er væk igen lige efter.
  await page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition) || a.playState !== "running"));
  const { violations } = await new AxeBuilder({ page }).disableRules(except).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

test("søgning filtrerer listen og kan deles som link", async ({ page }) => {
  const { errors } = await start(page);
  await page.getByRole("combobox", { name: "Søg efter steder" }).fill("poskær");
  await expect(page).toHaveURL(/q=posk/);
  await expect(page.getByRole("status").filter({ hasText: "1 sted på kortet" })).toBeVisible();
  await expand(page);
  await expect(page.getByRole("link", { name: /Poskær Stenhus/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Søg efter steder" })).toHaveValue("poskær");
  expect(errors).toEqual([]);
});

test("et mellemrum bliver stående, når man holder en pause mellem to ord", async ({ page }) => {
  await start(page);
  const input = page.getByRole("combobox", { name: "Søg efter steder" });
  await input.pressSequentially("store ");
  await expect(page).toHaveURL(/q=store/);
  await input.pressSequentially("jelling");
  await expect(input).toHaveValue("store jelling");
  await expect(page).toHaveURL(/q=store\+jelling/);
  await page.getByRole("button", { name: "Ryd søgning" }).click();
  await expect(input).toHaveValue("");
});

test("et bogstav, der skrives, mens søgningen sendes, går ikke tabt", async ({ page }) => {
  await start(page);
  const input = page.getByRole("combobox", { name: "Søg efter steder" });
  // Skriver »j«, efter at adressen er skiftet til »store«, men før siden er tegnet om.
  await input.evaluate((el: HTMLInputElement) => {
    const replace = history.replaceState.bind(history);
    history.replaceState = (state, unused, url) => {
      replace(state, unused, url);
      if (!String(url).endsWith("q=store")) return;
      history.replaceState = replace;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "store j");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
  });
  await input.fill("store");
  await expect(page).toHaveURL(/q=store\+j(#|$)/);
  await expect(input).toHaveValue("store j");
});

/** Åbner perioderne på mobil, kører handlingen og lukker igen. */
async function inPeriods(page: Page, act: () => Promise<void>) {
  if (isMobile()) await page.getByRole("button", { name: /^Perioder/ }).click();
  await act();
  if (isMobile()) await page.getByRole("button", { name: "Luk" }).click();
}
const period = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) });

test("flere perioder kan vælges og fjernes enkeltvis", async ({ page }) => {
  await start(page);
  await inPeriods(page, async () => { await period(page, "Stenalder").click(); await period(page, "Middelalder").click(); });
  await expect(page).toHaveURL(/periode=Stenalder&periode=Middelalder/);
  await expect(page.getByText("3 steder på kortet")).toBeVisible();
  await expand(page);
  await page.getByRole("button", { name: "Fjern Stenalder" }).click();
  await expect(page.getByText("1 sted på kortet")).toBeVisible();
  await page.getByRole("button", { name: "Fjern Middelalder" }).click();
  await expect(page).not.toHaveURL(/periode/);
});

test("et fortidsminde åbnes fra listen og tilbage bevarer filteret", async ({ page }) => {
  await start(page, "/?type=Runesten");
  await expand(page);
  await page.getByRole("link", { name: /Store Jellingsten/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Store Jellingsten" })).toBeFocused();
  await expect(page).toHaveTitle("Store Jellingsten, runesten – Find Fortiden");
  await expect(page.getByRole("link", { name: "Find vej" })).toHaveAttribute("href", /55\.75600%2C9\.42000/);
  await expect(page.getByRole("link", { name: /Thyras Høj.*m$/ })).toBeAttached();
  await accessible(page);
  await page.getByRole("button", { name: "Tilbage til listen" }).click();
  await expect(page).toHaveURL(/\/\?type=Runesten/);
});

test("nær mig sorterer efter afstand uden at sende placeringen", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 56.234567, longitude: 10.512345 });
  const { seen } = await start(page);
  await page.getByRole("button", { name: "I nærheden" }).click();
  await expect(page.getByText("Nærmest dig")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link").first()).toContainText("Poskær Stenhus");
  expect(seen.filter((u) => u.includes("56.2345") || u.includes("10.5123"))).toEqual([]);
});

test("nær mig følger med, når man flytter sig", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 56.23, longitude: 10.5 });
  await start(page);
  const near = page.getByRole("button", { name: "I nærheden" });
  const first = page.getByRole("main").getByRole("link").first();
  await near.click();
  await expect(first).toContainText("Poskær Stenhus");
  await context.setGeolocation({ latitude: 56.31, longitude: 10.58 });
  await expect(first).toContainText("Barkær");
  await near.click();
  await expect(page.getByText("Nærmest dig")).toHaveCount(0);
});

test("iPhone-appen følger med og holder op igen", async ({ page }) => {
  await page.addInitScript(() => {
    const at = (latitude: number, longitude: number) => ({ coords: { latitude, longitude } });
    const Geolocation = {
      getCurrentPosition: () => Promise.resolve(at(56.23, 10.5)),
      watchPosition: (_: unknown, moved: (p: unknown) => void) => { setTimeout(() => moved(at(56.31, 10.58)), 300); return Promise.resolve("7"); },
      clearWatch: ({ id }: { id: string }) => { document.documentElement.dataset.standset = id; return Promise.resolve(); },
    };
    Object.assign(window, { Capacitor: { isNativePlatform: () => true, Plugins: { Geolocation } } });
  });
  await start(page);
  await page.getByRole("button", { name: "I nærheden" }).click();
  await expect(page.getByRole("main").getByRole("link").first()).toContainText("Barkær");
  await page.getByRole("button", { name: "I nærheden" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-standset", "7");
});

test("afvist placering forklares", async ({ page, context }) => {
  await context.clearPermissions();
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, fail) => fail?.({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
  });
  await start(page);
  await page.getByRole("button", { name: "I nærheden" }).click();
  await expect(page.getByRole("alert")).toContainText("ikke givet adgang");
});

test("iPhone-appen finder selv placeringen, så man kun bliver spurgt én gang", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = () => { throw new Error("Browseren blev spurgt"); };
    let asked = 0;
    const getCurrentPosition = () => asked++ ? Promise.resolve({ coords: { latitude: 56.23, longitude: 10.5 } }) : Promise.reject(Object.assign(new Error("denied"), { code: "OS-PLUG-GLOC-0003" }));
    Object.assign(window, { Capacitor: { isNativePlatform: () => true, Plugins: { Geolocation: { getCurrentPosition } } } });
  });
  await start(page);
  await page.getByRole("button", { name: "I nærheden" }).click();
  await expect(page.getByText("Slå den til i telefonens indstillinger")).toBeVisible();
  await page.getByRole("button", { name: "I nærheden" }).click();
  await expect(page.getByText("Nærmest dig")).toBeVisible();
});

test("tomme resultater og manglende fortidsminder giver en vej videre", async ({ page }) => {
  await start(page, "/?q=findesikke");
  await expand(page);
  await page.getByRole("button", { name: "Ryd filtre" }).click();
  await expect(page).not.toHaveURL(/q=/);
  await page.goto("/fortidsminde/999");
  await expect(page.getByText("Stedet findes ikke")).toBeVisible();
});

test("fejl kan prøves igen", async ({ page }) => {
  await mockApi(page);
  let broken = true;
  await page.route("**/api/v1/groups?**", (r) => (broken ? r.abort() : r.fallback()));
  await page.goto("/?type=Runesten");
  await expect(page.getByText("Listen kunne ikke hentes.")).toBeAttached({ timeout: 15_000 });
  broken = false;
  await expand(page);
  await page.getByRole("button", { name: "Prøv igen" }).click();
  await expect(page.getByRole("link", { name: /Store Jellingsten/ })).toBeVisible();
});

test("kan kortet ikke hentes, virker resten af guiden", async ({ page }) => {
  await mockApi(page);
  await page.route("**/assets/MapView-*.js", (r) => r.abort());
  await page.goto("/");
  await expect(page.getByText("Kortet kunne ikke hentes.")).toBeVisible();
  await accessible(page);
  await page.getByRole("combobox", { name: "Søg efter steder" }).fill("poskær");
  await expand(page);
  await page.getByRole("link", { name: /Poskær Stenhus/ }).click();
  await expect(page.getByRole("heading", { name: "Poskær Stenhus" })).toBeVisible();
  await page.unroute("**/assets/MapView-*.js");
  if (isMobile()) await page.goto("/");
  else await page.getByRole("button", { name: "Hent siden igen" }).click();
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
});

test("forside og om-side er tilgængelige", async ({ page }) => {
  await start(page);
  await expand(page);
  await expect(page.getByRole("button", { name: /Runesten/ })).toBeVisible();
  await accessible(page);
  if (isMobile()) await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole(isMobile() ? "menuitem" : "link", { name: /^Om/ }).click();
  await expect(page.getByRole("heading", { name: "Find Fortiden" })).toBeVisible();
  await accessible(page);
});

test("afsenderen står på alle sider", async ({ page }) => {
  await mockApi(page);
  for (const path of ["/", "/fortidsminde/1", "/om", "/privatliv"]) {
    await page.goto(path);
    await expect(page.getByRole("link", { name: "Vestigia", exact: true }).filter({ visible: true }).first()).toHaveAttribute("href", "https://vestigia.dk/");
  }
  await page.goto("/om");
  const logo = page.getByRole("img", { name: "Vestigia" });
  await expect(logo).toBeVisible();
  expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test("alle ikoner findes", async ({ page, request }) => {
  await mockApi(page);
  await page.goto("/om");
  const links = await page.locator('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]').evaluateAll((all) => all.map((l) => l.getAttribute("href")!));
  expect(links).toHaveLength(4);
  const { icons } = await (await request.get("/site.webmanifest")).json() as { icons: { src: string }[] };
  for (const path of [...links, ...icons.map((i) => i.src)]) {
    const type = (await request.get(path)).headers()["content-type"];
    expect(type, path).toMatch(path.endsWith(".webmanifest") ? /json/ : /^image\//);
  }
});

test("OpenStreetMap er krediteret synligt på kortet", async ({ page }) => {
  await start(page);
  const credit = page.locator(".maplibregl-ctrl-attrib").getByRole("link", { name: /OpenStreetMap/ });
  await credit.click({ trial: true });
  await expand(page);
  await credit.click({ trial: true });
});

test("sidebaren kan foldes sammen, så kortet får mere plads", async ({ page }) => {
  test.skip(isMobile(), "På mobil styres listen med panelet.");
  await start(page);
  const canvas = page.locator("canvas.maplibregl-canvas");
  const before = (await canvas.boundingBox())!.width;
  await page.getByRole("button", { name: "Fold sidebaren sammen" }).click();
  await expect(page.getByRole("search")).toBeHidden();
  await expect(page.getByRole("button", { name: "Fold sidebaren ud" })).toBeFocused();
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(before + 250);
  await expect(page.getByRole("link", { name: "Find Fortiden" })).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Søg", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Søg efter steder" })).toBeFocused();
});

test("kortet kan zoomes ud til hele Danmark", async ({ page }) => {
  test.skip(isMobile(), "Knappen står i sidebaren.");
  await start(page, "/fortidsminde/1");
  await expect(page).toHaveURL(/#1[34]/);
  await page.getByRole("button", { name: "Vis hele Danmark" }).click();
  await expect(page).toHaveURL(/\/fortidsminde\/1#[56]\./);
});

test("Oldtid slår alle perioder før 1066 til, og de kan slås fra igen", async ({ page }) => {
  await start(page);
  await inPeriods(page, async () => {
    await period(page, "Oldtid").click();
    for (const name of ["Oldtid", "Vikingetid", "Stenalder"]) await expect(period(page, name)).toHaveAttribute("aria-pressed", "true");
    await accessible(page);
  });
  await expect(page).toHaveURL(/\?periode=Oldtid(#|$)/);
  await expect(page.getByText("5 steder på kortet")).toBeVisible();
  await inPeriods(page, async () => {
    await period(page, "Stenalder").click();
    await expect(period(page, "Oldtid")).toHaveAttribute("aria-pressed", "mixed");
  });
  await expect(page.getByText("3 steder på kortet")).toBeVisible();
  await inPeriods(page, () => period(page, "Stenalder").click());
  await expect(page).toHaveURL(/\?periode=Oldtid(#|$)/);
});

test("typer vælges enkeltvis og i grupper", async ({ page }) => {
  await start(page);
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await page.getByRole("checkbox", { name: /^Grave og gravhøje/ }).click();
  await expect(page).toHaveURL(/type=Grave\+og/);
  await expect(page.getByRole("checkbox", { name: /^Grave og gravhøje/ })).toBeChecked();
  await page.getByRole("button", { name: "Vis typer i Grave og gravhøje" }).click();
  await page.getByRole("checkbox", { name: /^Langhøj/ }).click();
  await expect(page).toHaveURL(/\?type=Rundh%C3%B8j(#|$)/);
  await page.getByRole("textbox", { name: "Find en type" }).fill("rune");
  await page.getByRole("checkbox", { name: "Runesten, 1", exact: true }).click();
  await accessible(page);
  await page.getByRole("button", { name: "Færdig" }).click();
  await expect(page.getByRole("button", { name: "2 valgt" })).toBeFocused();
  await expect(page.getByText("4 steder på kortet")).toBeVisible();
  await expand(page);
  await page.getByRole("button", { name: "Ryd alle" }).click();
  await expect(page).not.toHaveURL(/type=/);
});

test("emnet under musen i listen vises på kortet", async ({ page }) => {
  test.skip(isMobile(), "Der er ingen mus på mobil.");
  await start(page, "/?type=Runesten");
  const row = page.getByRole("link", { name: /Store Jellingsten/ });
  const marker = page.getByTestId("hovered");
  await row.hover();
  await expect(marker).toBeVisible();
  await page.mouse.move(900, 400);
  await expect(marker).toBeHidden();
  await page.getByRole("button", { name: "Runesten", exact: true }).focus();
  while (!(await row.evaluate((e) => e === document.activeElement))) await page.keyboard.press("Tab");
  await expect(marker).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Store Jellingsten" })).toBeVisible();
  await expect(marker).toBeHidden();
});

test("et link med en søgning zoomer til resultaterne, også når kortet er længe om at blive klar", async ({ page }) => {
  await mockApi(page);
  await page.route("**/assets/MapView-*.js", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  await page.goto("/?q=jellingsten");
  await expect(page).toHaveURL(/#14\.0\/55\.7/, { timeout: 10_000 });
});

test("markøren bliver på kortet, når listen hentes igen under musen", async ({ page }) => {
  test.skip(isMobile(), "Der er ingen mus på mobil.");
  await start(page);
  await page.getByRole("combobox", { name: "Søg efter steder" }).fill("jellingsten");
  await page.getByRole("link", { name: /Store Jellingsten/ }).hover();
  await expect(page.getByTestId("hovered")).toBeVisible();
  // Kortet zoomer stadig ind og henter listen igen for det nye udsnit.
  await expect(page).toHaveURL(/#14\.0\//);
  await page.waitForTimeout(500);
  await expect(page.getByTestId("hovered")).toBeVisible();
});

test("typer og perioder skifter på kortet uden at hente punkterne igen", async ({ page }) => {
  const { seen } = await start(page, "/?type=Grave+og+gravh%C3%B8je");
  await expect(page.getByText("4 steder på kortet")).toBeVisible();
  await inPeriods(page, () => period(page, "Stenalder").click());
  await expect(page.getByText("2 steder på kortet")).toBeVisible();
  expect(seen.filter((u) => u.includes(".geojson"))).toEqual(["/api/v1/monuments.geojson"]);
});

test("nær mig følger de valgte typer", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 56.23, longitude: 10.5 });
  await start(page, "/?type=Borge+og+forsvar");
  await page.getByRole("button", { name: "I nærheden" }).click();
  await expect(page.getByRole("main").getByRole("link", { name: /Kalø/ })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: /Poskær/ })).toHaveCount(0);
});

test("ens egen placering står frit mellem knapperne og panelet", async ({ page, context }) => {
  test.skip(!isMobile(), "Kun på mobil dækker noget for kortet.");
  const me = { latitude: 56.23, longitude: 10.5 };
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(me);
  await page.addInitScript(() => localStorage.setItem("mine-fortidsminder", '{"gemt":{},"besoegt":{"3":"2026-12-30T10:00:00Z"}}'));
  await start(page);
  const visited = (await page.getByRole("button", { name: /^Besøgt/ }).boundingBox())!;
  await page.getByRole("button", { name: "I nærheden" }).click();
  await expect(page).toHaveURL(/#12\.0\//);
  await expect.poll(async () => (await page.getByRole("button", { name: "Gør listen større" }).boundingBox())!.y).toBeLessThan(385);
  const panel = (await page.getByRole("button", { name: "Gør listen større" }).boundingBox())!;
  const map = (await page.locator(".maplibregl-map").boundingBox())!;
  // Kortets midte står i adressen. Regn ud, hvor langt nede på skærmen placeringen er.
  const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const center = Number(page.url().split("/").at(-2));
  const y = map.y + map.height / 2 + ((mercator(center) - mercator(me.latitude)) * 512 * 2 ** 12) / (2 * Math.PI);
  expect(y).toBeGreaterThan(visited.y + visited.height + 20);
  expect(y).toBeLessThan(panel.y - 20);
});

test("»I nærheden« kan slås til og fra, mens sidebaren er foldet ind", async ({ page, context }) => {
  test.skip(isMobile(), "På mobil styres listen med panelet.");
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 56.23, longitude: 10.5 });
  await start(page);
  await page.getByRole("button", { name: "Fold sidebaren sammen" }).click();
  const near = page.getByRole("region", { name: "Sidebar" }).getByTitle("I nærheden");
  await near.click();
  await expect(near).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/#12\.0\/56\.2300\/10\.5000/);
  await expect(page.getByRole("button", { name: "Fold sidebaren ud" })).toBeVisible();
  await accessible(page);
  await near.click();
  await expect(near).toHaveAttribute("aria-pressed", "false");
});

test("et langt typenavn skubber ikke knapperne ud af sidebaren", async ({ page }) => {
  await start(page, "/?type=Mindesm%C3%A6rker+og+krigergrave");
  const box = (await page.getByRole("button", { name: "I nærheden" }).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(isMobile() ? 370 : 320);
});

test("detaljevisningen linker til artikler om fortidsmindet", async ({ page }) => {
  await start(page, "/fortidsminde/1");
  await expect(page.getByRole("heading", { name: "Læs mere" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Jelling voldsted Lex – Danmarks Nationalleksikon" })).toHaveAttribute("href", "https://lex.dk/Jelling");
  await expect(page.getByRole("link", { name: "Borg/Voldsted, Jelling Trap Danmark på Lex" })).toBeVisible();
  for (const gone of ["Sted- og lokalitetsnummer", "Fredningsnummer", "Beskyttelseslinje"]) await expect(page.getByText(gone)).toHaveCount(0);
});

test("uden artikler er der ingen tom overskrift", async ({ page }) => {
  await start(page, "/fortidsminde/3");
  await expect(page.getByRole("heading", { name: "Poskær Stenhus" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Læs mere" })).toHaveCount(0);
});

test("detaljevisningen fortæller om parkering, toilet og kørestol", async ({ page }) => {
  await start(page, "/fortidsminde/1");
  const visit = page.getByRole("region", { name: "Før du tager afsted" });
  await expect(visit.getByRole("link", { name: "Parkering 180 m væk" })).toBeVisible();
  await expect(visit).toContainText("Toilet 240 m væk, ikke egnet til kørestol.");
  await expect(visit).toContainText("Toilet egnet til kørestol 1,2 km væk.");
  await expect(visit).toContainText("har registreret »Jellinghøjene« som delvist egnet til kørestol.");
  await accessible(page);
});

test("guiden siger, når den ikke kender forholdene", async ({ page }) => {
  await start(page, "/fortidsminde/3");
  const visit = page.getByRole("region", { name: "Før du tager afsted" });
  await expect(visit).toContainText("Vi kender ingen parkeringsplads inden for 1 km.");
  await expect(visit).toContainText("Vi kender intet offentligt toilet inden for 2 km.");
  await expect(visit).toContainText("Vi ved ikke, om stedet er tilgængeligt med kørestol.");
});

test("guiden siger, hvornår solen går ned eller står op ved et fortidsminde", async ({ page }) => {
  const visit = page.getByRole("region", { name: "Før du tager afsted" });
  await page.clock.install({ time: "2027-01-02T04:00:00+01:00" });
  await start(page, "/fortidsminde/3");
  await expect(visit).toContainText("Solen er ikke stået op endnu. Den står op kl. 08.50.");
  // Siden følger med, når den står åben.
  await page.clock.fastForward("05:00:00");
  await expect(visit).toContainText("Solen går ned kl. 15.52.");
  await page.clock.fastForward("08:00:00");
  await expect(visit).toContainText("Solen er gået ned. Den står op igen i morgen kl. 08.50.");
});

test("guiden viser ikke solens tider ved kirker og fredede bygninger", async ({ page }) => {
  for (const [extra, name] of [[churches, "Thorsager Kirke"], [buildings, "Rosenholm Mølle"]] as const) {
    await start(page, `/fortidsminde/${extra[0]!.id}`, extra);
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(page.getByRole("region", { name: "Før du tager afsted" })).toBeVisible();
    await expect(page.getByText(/Solen (går|er)/)).toHaveCount(0);
  }
});

test("detaljevisningen linker til det ansvarlige museum", async ({ page }) => {
  await start(page, "/fortidsminde/1");
  await expect(page.getByRole("link", { name: "Vejlemuseerne" })).toHaveAttribute("href", "https://www.vejlemuseerne.dk/");
  await page.goto("/fortidsminde/3");
  await expect(page.getByText("Vejlemuseerne")).toBeVisible();
  await expect(page.getByRole("link", { name: "Vejlemuseerne" })).toHaveCount(0);
});

test("detaljerne overtager periodernes plads, uden at kortet flytter sig", async ({ page }) => {
  test.skip(isMobile(), "På mobil fylder panelet hele bredden");
  await start(page, "/?periode=Vikingetid");
  const map = page.getByRole("region", { name: "Kort", exact: true });
  const periods = page.getByRole("button", { name: /^Vikingetid/ });
  const search = page.getByRole("combobox", { name: "Søg efter steder" });
  const before = await map.boundingBox();
  await expect(periods).toBeVisible();
  await page.getByRole("main").getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Fra registeret" })).toBeVisible();
  // Det om stedet selv kommer før andre steder.
  const sections = await page.getByRole("article").getByRole("heading", { level: 2 }).allTextContents();
  expect(sections.slice(-2)).toEqual(["Fra registeret", "Andre steder tæt på"]);
  await expect(periods).toHaveCount(0);
  await expect(search).toHaveCount(0);
  expect(await map.boundingBox()).toEqual(before);
  await accessible(page);
  // Søgning fra den sammenfoldede sidebar fører tilbage til listen.
  await page.getByRole("button", { name: "Fold sidebaren sammen" }).click();
  await expect(periods).toBeVisible();
  await page.getByRole("button", { name: "Søg", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(page).toHaveURL(/\/\?periode=Vikingetid/);
  await expect.poll(() => map.boundingBox()).toEqual(before);
});

for (const { device, userAgent, touch, directions, parking } of [
  { device: "Android", userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/150.0", touch: 5, directions: "geo:55.75600,9.42000?q=55.75600,9.42000(Store%20Jellingsten)", parking: "geo:55.75700,9.42000?q=55.75700,9.42000(Parkering)" },
  { device: "iPhone", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) Safari/604.1", touch: 5, directions: "geo-navigation:///directions?destination=55.75600,9.42000", parking: "geo-navigation:///place?coordinate=55.75700,9.42000" },
  { device: "iPad", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1", touch: 5, directions: "geo-navigation:///directions?destination=55.75600,9.42000", parking: "geo-navigation:///place?coordinate=55.75700,9.42000" },
  { device: "Mac", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1", touch: 0, directions: "https://www.openstreetmap.org/directions?route=%3B55.75600%2C9.42000", parking: "https://www.openstreetmap.org/?mlat=55.75700&mlon=9.42000#map=18/55.75700/9.42000" },
]) {
  test(`kortlinks passer til ${device}`, async ({ page }) => {
    await page.addInitScript(([ua, points]) => {
      Object.defineProperty(navigator, "userAgent", { get: () => ua });
      Object.defineProperty(navigator, "maxTouchPoints", { get: () => points });
    }, [userAgent, touch] as const);
    await start(page, "/fortidsminde/1");
    const app = device !== "Mac";
    for (const [name, href] of [["Find vej", directions], ["Parkering 180 m væk", parking]] as const) {
      const link = page.getByRole("link", { name });
      await expect(link).toHaveAttribute("href", href);
      expect(await link.getAttribute("target")).toBe(app ? null : "_blank");
    }
    await expect(page.getByRole("link", { name: "Vis på OpenStreetMap" })).toHaveCount(app ? 1 : 0);
    await accessible(page);
  });
}

test("ældre iPhones får Apples kort og kan vælge typer", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) Safari/604.1" });
    delete (window as { Iterator?: unknown }).Iterator;
    delete (Object as { groupBy?: unknown }).groupBy;
  });
  const { errors } = await start(page, "/fortidsminde/1");
  await expect(page.getByRole("link", { name: "Find vej" })).toHaveAttribute("href", "https://maps.apple.com/?daddr=55.75600,9.42000");
  await expect(page.getByRole("link", { name: "Parkering 180 m væk" })).toHaveAttribute("href", "https://maps.apple.com/?ll=55.75700,9.42000&q=Parkering");
  await page.getByRole("button", { name: "Tilbage til listen" }).click();
  await page.getByRole("button", { name: "Type", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Vælg typer" }).getByText("Grave og gravhøje")).toBeVisible();
  expect(errors).toEqual([]);
});

test("typen forklares med et link til Lex, når der er en artikel", async ({ page }) => {
  await start(page, "/fortidsminde/1");
  const links = page.getByRole("link", { name: /^Læs om .* på Lex$/ });
  await expect(links).toHaveText("Læs om runesten på Lex");
  await expect(links).toHaveAttribute("href", "https://lex.dk/runesten");
  await accessible(page);
  await page.goto("/fortidsminde/3");
  await expect(links).toHaveAttribute("href", "https://trap.lex.dk/gravhøj");
});

test("»Værd at besøge« viser seværdigheder og steder med skilt og kan deles", async ({ page }) => {
  const { seen } = await start(page);
  await page.getByRole("button", { name: "Værd at besøge" }).click();
  await expect(page).toHaveURL(/vaerd-at-besoege=1/);
  await expect(page.getByText("2 steder på kortet")).toBeVisible();
  expect(seen.filter((u) => u.includes(".geojson"))).toEqual(["/api/v1/monuments.geojson"]);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Værd at besøge/ })).toHaveAttribute("aria-pressed", "true");
  await expand(page);
  await expect(page.getByRole("link", { name: /Store Jellingsten.*Verdensarv/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Poskær Stenhus.*Skilt på stedet/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Thyras Høj/ })).toHaveCount(0);
  await accessible(page);
  await page.getByRole("button", { name: "Fjern Værd at besøge" }).click();
  await expect(page).not.toHaveURL(/vaerd/);
  await expect(page.getByText("6 steder på kortet")).toBeVisible();
});

test("»Ryd alle« fjerner også »Værd at besøge«", async ({ page }) => {
  await start(page, "/?type=Runesten&vaerd-at-besoege=1");
  await expect(page.getByText("1 sted på kortet")).toBeVisible();
  await expand(page);
  await page.getByRole("button", { name: "Ryd alle" }).click();
  await expect(page).not.toHaveURL(/type|vaerd/);
});

test("detaljevisningen siger, hvad registeret udpeger stedet som", async ({ page }) => {
  await start(page, "/fortidsminde/1");
  const marks = page.getByRole("list", { name: "Seværdighed og adgang" });
  await expect(marks.getByRole("listitem")).toHaveText(["Verdensarv", "Skilt på stedet"]);
  await page.goto("/fortidsminde/4");
  await expect(page.getByRole("heading", { level: 1, name: "Baunehøj" })).toBeVisible();
  await expect(marks).toHaveCount(0);
});

test("uden oplysninger i databasen er der ingen knap", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/v1/meta", (r) => r.fulfill({ json: { total: 6, updatedAt: null, types: [{ name: "Runesten", count: 1, group: "Andet" }], periods: [], worthVisiting: 0, mapLayers: false } }));
  await page.goto("/?type=Runesten");
  await expect(page.getByText("1 sted på kortet")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Værd at besøge/ })).toHaveCount(0);
});

test("detaljerne viser den mest præcise datering i toppen", async ({ page }) => {
  await start(page, "/fortidsminde/3");
  await expect(page.getByText("Bondestenalder, 3950–1700 f.Kr.")).toBeVisible();
  await expect(page.locator("dd", { hasText: /^Neolitikum$/ })).toBeVisible();
  // En bred datering vises som guidens egen periode.
  await page.goto("/fortidsminde/4");
  await expect(page.getByText("Oldtid, før 1066, ikke nærmere dateret")).toBeVisible();
});

test("parkering og toilet vises på kortet, når man peger på linket", async ({ page }) => {
  test.skip(isMobile(), "Der er ingen mus på mobil.");
  await start(page, "/fortidsminde/1#14.0/55.7560/9.4200");
  const spot = page.getByTestId("spot");
  await page.getByRole("link", { name: "Parkering 180 m væk" }).hover();
  await expect(spot).toHaveAttribute("data-kind", "parking");
  await expect(spot).toHaveAttribute("data-outside", "false");
  await page.getByRole("link", { name: "Toilet 240 m væk" }).hover();
  await expect(spot).toHaveAttribute("data-kind", "toilet");
  await page.getByRole("heading", { name: "Store Jellingsten" }).hover();
  await expect(spot).toHaveCount(0);
  // Tastaturet virker som musen.
  await page.getByRole("link", { name: "Find vej" }).focus();
  while (!(await page.getByRole("link", { name: "Parkering 180 m væk" }).evaluate((e) => e === document.activeElement))) await page.keyboard.press("Tab");
  await expect(spot).toHaveAttribute("data-kind", "parking");
});

test("et sted uden for kortet vises ved kanten, uden at kortet flytter sig", async ({ page }) => {
  test.skip(isMobile(), "Der er ingen mus på mobil.");
  await start(page, "/fortidsminde/1#17.0/55.7560/9.4200");
  await page.waitForTimeout(1000);
  const url = page.url();
  await page.getByRole("link", { name: "Toilet egnet til kørestol 1,2 km væk" }).hover();
  const spot = page.getByTestId("spot");
  await expect(spot).toHaveAttribute("data-outside", "true");
  const [box, map] = [await spot.boundingBox(), await page.getByRole("region", { name: "Kort", exact: true }).boundingBox()];
  if (!box || !map) throw new Error("mangler markør eller kort");
  expect(box.x).toBeGreaterThan(map.x);
  expect(box.x + box.width).toBeLessThan(map.x + map.width);
  expect(box.y).toBeGreaterThan(map.y);
  expect(page.url()).toBe(url);
});

test("parkering og toiletter vises under fortidsmindet, mens detaljerne er åbne", async ({ page }) => {
  await start(page, "/fortidsminde/1#15.0/55.7560/9.4200");
  const spots = page.getByTestId("fixed-spot");
  await expect(page.getByRole("heading", { name: "Før du tager afsted" })).toBeVisible();
  await expect(spots).toHaveCount(3);
  const layer = (id: string) => page.getByTestId(id).first().evaluate((e) => Number(getComputedStyle(e.closest(".maplibregl-marker") as Element).zIndex));
  expect(await layer("selected")).toBeGreaterThan(await layer("fixed-spot"));
  await page.getByRole("button", { name: "Tilbage til listen" }).click();
  await expect(spots).toHaveCount(0);
  // Et fortidsminde uden oplysninger har ingen markører.
  await page.goto("/om");
  await page.goto("/fortidsminde/4#15.0/56.3000/10.6000");
  await expect(page.getByRole("heading", { name: "Baunehøj" })).toBeVisible();
  await expect(spots).toHaveCount(0);
});

test("et tryk på parkeringen på kortet spørger, før der vises vej", async ({ page }) => {
  await start(page, "/fortidsminde/1#15.0/55.7560/9.4200");
  const spot = page.getByRole("button", { name: "Parkering 180 m væk. Find vej" });
  const dialog = page.getByRole("dialog", { name: "Vil du finde vej hertil?" });
  await spot.click();
  await expect(dialog).toContainText("Parkering 180 m fra Store Jellingsten.");
  await expect(dialog.getByRole("link", { name: "Find vej" })).toHaveAttribute("href", /directions.*55\.75700/);
  await accessible(page);
  await dialog.getByRole("button", { name: "Annullér" }).click();
  await expect(dialog).toHaveCount(0);
  // Trykket må ikke også vælge et sted under knappen.
  await expect(page).toHaveURL(/\/fortidsminde\/1[#?]/);
  // Tastaturet virker som et tryk.
  await spot.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(spot).toBeFocused();
});

const searchField = (page: Page) => page.getByRole("combobox", { name: "Søg efter steder" });

test("en by kan vælges i søgefeltet og flytter kortet", async ({ page }) => {
  await start(page, "/?type=Rundh%C3%B8j");
  await searchField(page).pressSequentially("kneb");
  const option = page.getByRole("option", { name: "Knebel Landsby i Syddjurs Kommune" });
  await expect(option).toBeVisible();
  await accessible(page);
  await option.click();
  await expect(page).toHaveURL(/\?type=Rundh%C3%B8j#13\.0\/56\.2/);
  await expect(searchField(page)).toHaveValue("");
  await expect(option).toHaveCount(0);
});

test("en kommune kan vælges med tastaturet", async ({ page }) => {
  await start(page);
  await searchField(page).pressSequentially("Syddjurs");
  await expect(page.getByRole("option", { name: "Syddjurs Kommune Hele kommunen" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/#(8|9|10)\.\d\/56\.[23]\d+\/10\.5/);
  await expect(searchField(page)).toHaveValue("");
});

test("Enter uden et valgt forslag søger på fortidsminder", async ({ page }) => {
  await start(page);
  await searchField(page).pressSequentially("kalø");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(searchField(page)).toHaveValue("kalø");
  await expect(page.getByText("1 sted på kortet")).toBeVisible();
});

test("en søgning uden fortidsminder tilbyder stedet i listen", async ({ page }) => {
  await start(page, "/?q=knebel");
  await expand(page);
  await page.getByRole("button", { name: "Knebel (Landsby i Syddjurs Kommune)" }).click();
  await expect(page).toHaveURL(/\/#13\.0\/56\.2/);
});

test("naboer med samme navn er samlet og kan foldes ud", async ({ page }) => {
  await start(page, "/?q=tustrup", neighbours);
  await expect(page.getByText("3 steder på kortet")).toBeVisible();
  await expand(page);
  const group = page.getByRole("button", { name: /^Tustrup, 3 fortidsminder/ });
  const members = page.getByRole("list", { name: "Tustrup" }).getByRole("link");
  await expect(group).toContainText("Skilt på stedet");
  await expect(members).toHaveCount(0);
  await group.click();
  await expect(members).toHaveCount(3);
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await accessible(page);
  await members.nth(1).click();
  await expect(page).toHaveURL(/fortidsminde\/8/);
  await page.getByRole("button", { name: "Tilbage til listen" }).click();
  await expect(members).toHaveCount(3);
  await group.click();
  await expect(members).toHaveCount(0);
});

test("kun fortidsminder, der passer til filteret, tæller med i en gruppe", async ({ page }) => {
  await start(page, "/?q=tustrup&type=Rundh%C3%B8j", neighbours);
  await expand(page);
  await page.getByRole("button", { name: /^Tustrup, 2 fortidsminder/ }).click();
  await expect(page.getByRole("list", { name: "Tustrup" }).getByRole("link")).toHaveCount(2);
});

test("I nærheden samler også naboer med samme navn", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 10.6225, latitude: 56.35 });
  await start(page, "/?q=tustrup", neighbours);
  await page.getByRole("button", { name: "I nærheden" }).click();
  await page.getByRole("button", { name: /^Tustrup, 3 fortidsminder/ }).click();
  await expect(page.getByRole("list", { name: "Tustrup" }).getByRole("link").first()).toContainText("30 m");
});

test("kortet kan skiftes, og valget følger med i links", async ({ page }) => {
  const tiles: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/tiles/")) tiles.push(r.url()); });
  await start(page, "/?type=Runesten");
  await page.getByRole("button", { name: "Vælg kort. Nu vises Kort" }).click();
  await accessible(page, "region"); // En åben menu ligger uden for sidens områder.
  await page.getByRole("menuitemradio", { name: /Terræn/ }).click();
  await expect(page).toHaveURL(/type=Runesten&kort=terraen/);
  await expect.poll(() => tiles.some((t) => /\/tiles\/terraen\/\d+\/\d+\/\d+$/.test(t))).toBe(true);
  await expect(page.getByRole("link", { name: "Danmarks Meteorologiske Institut, Kort og Grunddata" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Kort", exact: true }).getByRole("link", { name: "OpenStreetMap", exact: true })).toBeVisible(); // Navnene er stadig derfra.
  await page.getByRole("button", { name: "Vælg kort. Nu vises Terræn" }).click();
  await page.getByRole("menuitemradio", { name: /1800-tallet/ }).click();
  await expect(page.getByRole("region", { name: "Kort", exact: true }).getByRole("link", { name: "OpenStreetMap", exact: true })).toHaveCount(0); // De gamle kort har egne navne.
  await page.getByRole("button", { name: "Vælg kort. Nu vises 1800-tallet" }).click();
  await page.getByRole("menuitemradio", { name: /Terræn/ }).click();
  if (isMobile()) await page.getByRole("button", { name: "Gør listen større" }).click();
  await page.getByRole("link", { name: /Store Jellingsten/ }).click();
  await expect(page).toHaveURL(/fortidsminde\/1\?.*kort=terraen/);
  await page.getByRole("button", { name: "Vælg kort. Nu vises Terræn" }).click();
  await page.getByRole("menuitemradio", { name: /Veje, byer/ }).click();
  await expect(page).not.toHaveURL(/kort=/);
  await expect(page.getByRole("region", { name: "Kort", exact: true }).getByRole("link", { name: "OpenStreetMap", exact: true })).toBeVisible();
});

test("kortvælgeren er skjult, når serveren kun har vores eget kort", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/v1/meta", (r) => r.fulfill({ json: { total: 6, updatedAt: null, types: [], periods: [], worthVisiting: 0, mapLayers: false } }));
  await page.goto("/?kort=terraen");
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: /Vælg kort/ })).toHaveCount(0);
});

const toggle = (page: Page, name: string) => page.getByRole("article").getByRole("button", { name, exact: true });

test("et fortidsminde kan gemmes og mærkes som besøgt, og det huskes", async ({ page }) => {
  const { seen, errors } = await start(page, "/fortidsminde/3");
  await toggle(page, "Gem").click();
  await expect(toggle(page, "Gemt")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Husket i denne browser")).toBeVisible();
  await page.goto("/fortidsminde/5");
  await toggle(page, "Besøgt").click();
  await page.reload();
  await expect(toggle(page, "Besøgt")).toHaveAttribute("aria-pressed", "true");
  await expect(toggle(page, "Gem")).toHaveAttribute("aria-pressed", "false");
  await accessible(page);
  await expect(page).toHaveURL(/#14\.0\/56\.2/);
  await page.getByRole("button", { name: "Tilbage til listen" }).click();
  await expect(page.getByText("1 sted på kortet")).toBeVisible();

  // Kortet flytter til stederne, og listen viser dem alle uden at spørge serveren.
  const before = seen.length;
  await page.getByRole("button", { name: "Gemt 1" }).click();
  await expect(page).toHaveURL(/mine=gemt.*#14\.0\/56\.2/);
  await expect(page.getByText("1 gemt sted", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Besøgt 1" }).click();
  await page.getByRole("menuitemradio", { name: "Kun besøgte" }).click();
  await expect(page.getByText("2 gemte eller besøgte steder")).toBeVisible();
  const rows = page.getByRole("main").getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Kalø"); // Den nyeste står først.
  await expect(rows.first().getByRole("img", { name: "Besøgt" })).toBeAttached();
  await accessible(page);
  expect(seen.slice(before).filter((u) => u.includes("mine") || u.includes("/groups"))).toEqual([]);
  expect(errors).toEqual([]);
});

const marks = (page: Page, gemt: number[], besoegt: number[]) => page.addInitScript(([g, b]) => {
  const all = (ids: number[]) => Object.fromEntries(ids.map((id) => [id, "2026-12-30T10:00:00Z"]));
  if (!localStorage.getItem("mine-fortidsminder")) localStorage.setItem("mine-fortidsminder", JSON.stringify({ gemt: all(g!), besoegt: all(b!) }));
}, [gemt, besoegt]);

test("et gemt sted, man har besøgt, er ikke gemt længere, og det kan fortrydes", async ({ page }) => {
  await marks(page, [3], []);
  await start(page, "/fortidsminde/3");
  await toggle(page, "Besøgt").click();
  await expect(toggle(page, "Besøgt")).toHaveAttribute("aria-pressed", "true");
  await expect(toggle(page, "Gem")).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Fortryd" }).click();
  await expect(toggle(page, "Gemt")).toHaveAttribute("aria-pressed", "true");
  await expect(toggle(page, "Besøgt")).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("mine-fortidsminder")!).gemt)).toEqual({ 3: "2026-12-30T10:00:00Z" });
  // Vil man tilbage, kan man gemme det igen.
  await toggle(page, "Besøgt").click();
  await toggle(page, "Gem").click();
  await expect(toggle(page, "Gemt")).toHaveAttribute("aria-pressed", "true");
  await expect(toggle(page, "Besøgt")).toHaveAttribute("aria-pressed", "true");
});

test("besøgte steder kan vises alene, skjules og vises igen", async ({ page }) => {
  await marks(page, [3, 5], [5, 8]);
  const { seen } = await start(page, "/?mine=besoegt#6/56/10.5", neighbours); // Alle steder er på kortet.
  await expand(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const choice = (name: string) => page.getByRole("menuitemradio", { name });
  const rows = page.getByRole("main").getByRole("listitem");
  await expect(rows).toHaveCount(2);
  const before = seen.length;
  // Menuen viser alle tre muligheder, og hvad der er valgt. Et tryk på knappen ændrer ikke noget i sig selv.
  await button("Kun besøgte").click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Alle steder", "Kun besøgte", "Skjul besøgte"]);
  await expect(choice("Kun besøgte")).toHaveAttribute("aria-checked", "true");
  await accessible(page, "region"); // En åben menu ligger uden for sidens områder.
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(2);
  await button("Kun besøgte").click();
  await choice("Skjul besøgte").click();
  await expect(page).toHaveURL(/skjul=besoegt/);
  await expect(button("Besøgte skjult")).toBeVisible();
  await expect(page.getByText("7 steder på kortet")).toBeVisible();
  await expect(rows.getByText("Kalø")).toHaveCount(0);
  await expect(rows.first()).toContainText("Barkær"); // Samme rækkefølge som fra serveren.
  await page.getByRole("button", { name: /Tustrup, 2 fortidsminder/ }).click();
  await expect(page.getByRole("list", { name: "Tustrup" }).getByRole("listitem")).toHaveCount(2);
  await accessible(page);
  // Serveren får ikke at vide, hvor man har været.
  expect(seen.slice(before).filter((u) => u.includes("/groups"))).toEqual([]);

  // Sammen med de gemte er det dem, man mangler at besøge.
  await page.getByRole("button", { name: "Gemt 2" }).click();
  await expect(page.getByText("1 gemt sted", { exact: true })).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Poskær Stenhus");
  await button("Besøgte skjult").click();
  await choice("Alle steder").click();
  await expect(page).not.toHaveURL(/skjul=/);
  await button("Besøgt 2").click();
  await expect(choice("Alle steder")).toHaveAttribute("aria-checked", "true");
  await choice("Kun besøgte").click();
  await expect(page).toHaveURL(/mine=gemt&mine=besoegt/);
});

/** Står ved Poskær Stenhus. */
async function atPoskaer(page: Page, path = "/", extra: Parameters<typeof mockApi>[1] = []) {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 56.2301, longitude: 10.5 });
  await page.clock.install();
  return start(page, path, extra);
}
const question = (page: Page) => page.getByRole("status").filter({ hasText: "Du er tæt på" });
/** Venter, til placeringen er fundet, og lader så tiden gå. */
async function wait(page: Page) {
  await page.waitForTimeout(1000);
  await page.clock.runFor(6_000);
}

test("guiden foreslår at markere et sted som besøgt, når man har været der lidt", async ({ page }) => {
  await marks(page, [3], []);
  const { seen } = await atPoskaer(page);
  await page.waitForTimeout(1000);
  await expect(question(page)).toHaveCount(0);
  await wait(page);
  await expect(question(page)).toContainText("Poskær Stenhus");
  await accessible(page);
  await question(page).getByRole("button", { name: "Markér som besøgt" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(page.getByText("fjernet fra dine gemte steder")).toBeVisible();
  await expect(page.getByRole("button", { name: "Besøgt 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Gemt/ })).toHaveCount(0);
  // Fortryder man, bliver man ikke spurgt igen.
  await page.getByRole("button", { name: "Fortryd" }).click();
  await wait(page);
  await expect(page.getByRole("button", { name: "Gemt 1" })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
  expect(seen.filter((u) => u.includes("56.2301"))).toEqual([]);
});

test("beskeder ligger fri af telefonens statuslinje og bundkant", async ({ page }, info) => {
  test.skip(info.project.name !== "mobil");
  const top = 59, bottom = 34;
  const cdp = await page.context().newCDPSession(page);
  await atPoskaer(page);
  await wait(page);
  await expect(question(page)).toBeVisible();
  // I en almindelig browser er der ingen sikre kanter, og så flytter beskeden sig ikke.
  await expect.poll(async () => (await question(page).boundingBox())!.y).toBe(8);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom } });
  await expect.poll(async () => (await question(page).boundingBox())!.y).toBeGreaterThanOrEqual(top);
  await question(page).getByRole("button", { name: "Markér som besøgt" }).click();
  const message = page.locator(".MuiSnackbar-root");
  await expect(message).toHaveCount(1);
  await expect.poll(async () => { const box = (await message.boundingBox())!; return box.y + box.height; }).toBeLessThanOrEqual(page.viewportSize()!.height - bottom);
});

test("siger man nej tak, bliver man ikke spurgt om stedet igen", async ({ page }) => {
  await atPoskaer(page);
  await wait(page);
  await question(page).getByRole("button", { name: "Nej tak" }).click();
  await page.reload();
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
  await wait(page);
  await expect(question(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Besøgt/ })).toHaveCount(0);
});

test("man bliver ikke spurgt om et sted, man har besøgt, eller som man kører forbi", async ({ page, context }) => {
  await marks(page, [], [3]);
  await atPoskaer(page);
  await wait(page);
  await expect(question(page)).toHaveCount(0);
  await context.setGeolocation({ latitude: 56.3, longitude: 10.6 }); // Baunehøj
  await page.waitForTimeout(1000);
  await context.setGeolocation({ latitude: 56.27, longitude: 10.6 });
  await wait(page);
  await expect(question(page)).toHaveCount(0);
});

test("man bliver først spurgt, når man er helt henne ved stedet", async ({ page, context }) => {
  await atPoskaer(page);
  await context.setGeolocation({ latitude: 56.2303, longitude: 10.5 }); // 33 meter fra
  await page.reload();
  await wait(page);
  await expect(question(page)).toHaveCount(0);
  await context.setGeolocation({ latitude: 56.2301, longitude: 10.5 }); // 11 meter fra
  await wait(page);
  await expect(question(page)).toContainText("Poskær Stenhus");
});

test("en usikker placering giver intet forslag", async ({ page, context }) => {
  await atPoskaer(page);
  await context.setGeolocation({ latitude: 56.3, longitude: 10.6, accuracy: 800 });
  await page.reload();
  await wait(page);
  await expect(question(page)).toHaveCount(0);
});

test("guiden beder ikke selv om adgang til placeringen", async ({ page }) => {
  await page.addInitScript(() => {
    const asked = () => { document.documentElement.dataset.spurgt = "ja"; return 1; };
    Object.assign(navigator.geolocation, { getCurrentPosition: asked, watchPosition: asked });
  });
  await start(page);
  await page.waitForTimeout(1000);
  await expect(page.locator("html")).not.toHaveAttribute("data-spurgt");
});

test("appen foreslår også steder, når den har adgang til placeringen", async ({ page }) => {
  await page.addInitScript(() => {
    const Geolocation = {
      checkPermissions: () => Promise.resolve({ location: "granted", coarseLocation: "granted" }),
      watchPosition: (_: unknown, moved: (p: unknown) => void) => { setTimeout(() => moved({ coords: { latitude: 56.23, longitude: 10.5, accuracy: 8 } }), 100); return Promise.resolve("7"); },
      clearWatch: () => Promise.resolve(),
    };
    Object.assign(window, { Capacitor: { isNativePlatform: () => true, Plugins: { Geolocation } } });
  });
  await page.clock.install();
  await start(page);
  await wait(page);
  await expect(question(page)).toContainText("Poskær Stenhus");
});

test("appens widget får de gemte og besøgte steder", async ({ page }) => {
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    const Widget = { mark: async (ids: unknown) => { sent.push(ids); } };
    Object.assign(window, { sent, Capacitor: { isNativePlatform: () => true, Plugins: { Widget } } });
  });
  await start(page, "/fortidsminde/1");
  const last = () => page.evaluate(() => (window as unknown as { sent: unknown[] }).sent.at(-1));
  expect(await last()).toEqual({ gemt: [], besoegt: [] });
  await page.getByRole("button", { name: "Gem", exact: true }).click();
  await expect.poll(last).toEqual({ gemt: [1], besoegt: [] });
  await page.getByRole("button", { name: "Besøgt", exact: true }).click();
  await expect.poll(last).toEqual({ gemt: [], besoegt: [1] });
});

test("knapperne til egne steder er skjult, indtil der er nogen", async ({ page }) => {
  await start(page);
  await expect(page.getByRole("button", { name: /I nærheden/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Gemt|Besøgt)/ })).toHaveCount(0);
});

test("et tomt filter på egne steder forklarer, hvad man gør", async ({ page }) => {
  await start(page, "/?mine=gemt");
  await expand(page);
  await expect(page.getByText("vælg »Gem«")).toBeVisible();
  await page.getByRole("button", { name: "Ryd filtre" }).click();
  await expect(page).not.toHaveURL(/mine=/);
});

test("ødelagte data i browseren stopper ikke guiden", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mine-fortidsminder", '{"gemt":{"x":1,"3":"2026-12-30T10:00:00Z"},"besoegt":7'));
  const { errors } = await start(page, "/fortidsminde/3");
  await toggle(page, "Besøgt").click();
  await expect(toggle(page, "Besøgt")).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("guiden siger til, når browseren ikke kan huske", async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException("Fuld", "QuotaExceededError"); }; });
  await start(page, "/fortidsminde/3");
  await toggle(page, "Gem").click();
  await expect(page.getByText("Din browser kan ikke huske det")).toBeVisible();
});

const scheme = (page: Page) => page.evaluate(() => ({ farver: document.documentElement.dataset.farver, husket: localStorage.getItem("udseende"), baggrund: getComputedStyle(document.body).backgroundColor }));
const [lys, mork] = ["rgb(244, 246, 243)", "rgb(16, 23, 22)"];

test("udseendet følger systemet, til man selv vælger", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await start(page);
  await expect.poll(() => scheme(page)).toEqual({ farver: "dark", husket: null, baggrund: mork });
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => scheme(page)).toEqual({ farver: "light", husket: null, baggrund: lys });

  await page.getByRole("button", { name: isMobile() ? "Menu" : "Vælg udseende. Nu: Som systemet" }).click();
  await page.getByRole("menuitemradio", { name: "Mørkt" }).click();
  await expect.poll(() => scheme(page)).toEqual({ farver: "dark", husket: "dark", baggrund: mork });
  await page.reload();
  await expect.poll(() => scheme(page)).toEqual({ farver: "dark", husket: "dark", baggrund: mork });
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", "#101716");

  await page.getByRole("button", { name: isMobile() ? "Menu" : "Vælg udseende. Nu: Mørkt" }).click();
  await page.getByRole("menuitemradio", { name: "Som systemet" }).click();
  await expect.poll(async () => (await scheme(page)).farver).toBe("light");
});

test("mørkt udseende kan læses på alle sider", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await start(page, "/?type=Runesten&periode=Vikingetid");
  await expand(page);
  await expect(page.getByRole("link", { name: /Store Jellingsten/ })).toBeVisible();
  await accessible(page);
  await page.getByRole("link", { name: /Store Jellingsten/ }).click();
  await page.getByRole("button", { name: "Gem", exact: true }).click();
  await expect(page.getByRole("button", { name: "Gemt", exact: true })).toBeVisible();
  await accessible(page);
  for (const path of ["/om", "/privatliv"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await accessible(page);
  }
});

/** Stryger med en finger. Playwright kan kun trykke. */
async function swipe(page: Page, x: number, from: number, to: number) {
  const client = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) => client.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x, y }] });
  await touch("touchStart", from);
  for (let i = 1; i <= 10; i++) { await touch("touchMove", from + ((to - from) * i) / 10); await page.waitForTimeout(25); }
  await page.waitForTimeout(120); // Fingeren ligger stille, så det er afstanden og ikke farten, der tæller.
  await touch("touchEnd");
}

test("panelet trækkes i toppen og i indholdet, når det er rullet helt op", async ({ page }) => {
  test.skip(!isMobile(), "Panelet findes kun på mobil.");
  await page.setViewportSize({ width: 390, height: 560 });
  await start(page);
  await page.addStyleTag({ content: "main li { min-height: 200px }" }); // Så der er noget at rulle.
  const main = page.getByRole("main", { includeHidden: true });
  const top = async () => Math.round((await main.boundingBox())!.y);
  const rolled = () => main.evaluate((e) => Math.round(e.scrollTop));
  // Foldet sammen slutter panelet efter antallet og ikke midt i en linje.
  await expect.poll(top).toBe(560);
  const count = page.getByText("steder på kortet");
  const { y } = (await count.boundingBox())!;
  await swipe(page, 60, y + 10, 60);
  await expect.poll(top).toBeLessThan(170);
  // Længere nede i indholdet ruller et strøg nedad kun indholdet.
  await swipe(page, 60, 500, 300);
  await expect.poll(rolled).toBeGreaterThan(50);
  const before = await top();
  await swipe(page, 60, 300, 330);
  expect(await top()).toBe(before);
  await main.evaluate((e) => e.scrollTo(0, 0));
  await swipe(page, 60, 250, 450);
  await expect.poll(top).toBeGreaterThan(300);
  await swipe(page, 60, 400, 550);
  await expect.poll(top).toBe(560);
});

test("menuen på mobil samler konto, udseende og om", async ({ page }) => {
  test.skip(!isMobile(), "På computer er der plads til knapperne.");
  await start(page);
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Som systemet" })).toHaveAttribute("aria-checked", "true");
  await accessible(page, "region"); // En åben menu ligger uden for sidens områder.
  await page.getByRole("menuitem", { name: "Om guiden" }).click();
  await expect(page.getByRole("button", { name: "Tilbage til kortet" })).toBeVisible();
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("menuitem", { name: "Om guiden" })).toHaveAttribute("aria-current", "page");
});

test("tilbage til listen viser det samme udsnit og det samme sted i listen", async ({ page }) => {
  await page.setViewportSize({ width: isMobile() ? 390 : 1280, height: 560 });
  await start(page, "/?type=Rundh%C3%B8j#7.0/56.2000/10.5000");
  await page.addStyleTag({ content: "main li { min-height: 300px }" }); // Så der er noget at rulle.
  await expand(page);
  const main = page.getByRole("main").last();
  const rows = main.locator('a[href^="/fortidsminde/"]');
  await expect(rows.first()).toBeVisible();
  await expect(page).toHaveURL(/#7\.0\/56\.2000\/10\.5000/);
  const count = await rows.count();
  const most = await main.evaluate((e) => { e.scrollTo(0, 60); return e.scrollTop; });
  expect(most).toBe(60);
  await rows.nth(1).dispatchEvent("click"); // Et rigtigt klik ruller først linjen frem.
  await expect(page).toHaveURL(/\/fortidsminde\/\d+.*#14\.0/);
  await page.getByRole("button", { name: "Tilbage til listen" }).click();
  await expect(page).toHaveURL(/\/\?type=Rundh%C3%B8j#7\.0\/56\.2000\/10\.5000/);
  await expect(rows).toHaveCount(count);
  await expect.poll(() => main.evaluate((e) => e.scrollTop)).toBe(most);
  // Listen er det samme trin i historikken, så browserens tilbageknap åbner ikke stedet igen.
  expect(await page.evaluate(() => (history.state as { idx: number }).idx)).toBe(0);
});

for (const [name, width, height] of [["en liggende telefon", 844, 390], ["en lille liggende telefon", 640, 360], ["en stående tablet", 820, 1180]] as const) {
  test(`${name} viser listen ved siden af kortet`, async ({ page }) => {
    test.skip(!isMobile(), "Det er telefoner og tablets, det handler om.");
    await page.setViewportSize({ width, height });
    const { errors } = await start(page, "/?type=Rundh%C3%B8j");
    await expect(page.getByRole("button", { name: "Gør listen større" })).toHaveCount(0);
    const map = (await page.locator(".maplibregl-map").boundingBox())!;
    expect(map.width).toBeGreaterThanOrEqual(320);
    expect(map.height).toBe(height);
    await expect(page.getByRole("link", { name: /Poskær Stenhus/ })).toBeVisible();
    await accessible(page);
    // Ingen knapper på kortet må ligge oven i hinanden eller uden for det.
    const boxes = await Promise.all([page.getByRole("button", { name: "Menu" }), page.getByRole("button", { name: /Vælg kort/ }), page.locator(".maplibregl-ctrl-group")].map(async (l) => (await l.boundingBox())!));
    const inOrder = boxes.sort((a, b) => a.x - b.x);
    expect(inOrder[0]!.x).toBeGreaterThan(map.x);
    inOrder.slice(1).forEach((b, i) => expect(b.x).toBeGreaterThanOrEqual(inOrder[i]!.x + inOrder[i]!.width));
    // Knappen viser selv, at filteret er slået til. På en lav skærm skal det ikke også stå under den.
    await page.getByRole("button", { name: /^Værd at besøge/ }).click();
    await expect(page.getByRole("button", { name: "Fjern Værd at besøge" })).toHaveCount(height < 500 ? 0 : 1);
    await page.getByRole("button", { name: /^Værd at besøge/ }).click();
    await page.getByRole("button", { name: "Perioder" }).click();
    await page.getByRole("button", { name: /^Stenalder/ }).click();
    await page.getByRole("button", { name: "Luk" }).click();
    await expect(page).toHaveURL(/periode=Stenalder/);
    await page.getByRole("link", { name: /Poskær Stenhus/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Poskær Stenhus" })).toBeVisible();
    await page.getByRole("button", { name: "Tilbage til listen" }).click();
    await expect(page.getByRole("link", { name: /Poskær Stenhus/ })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("»Zoom ind« og »Del« står ved siden af vejen tilbage", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: undefined }));
  await start(page, "/fortidsminde/1");
  await page.getByRole("button", { name: "Del" }).click();
  await expect(page.getByText("Linket er kopieret")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/fortidsminde\/1$/);
  // På mobil ligger filtrene oven på kortet og ville lukke fortidsmindet igen.
  await expect(page.getByRole("button", { name: "Værd at besøge" })).toHaveCount(0);
  await page.getByRole("button", { name: "Zoom ind" }).click();
  await expect(page).toHaveURL(/#15\.0\//);
  if (isMobile()) await expect(page.getByRole("region", { name: "Valgt sted" })).toContainText("Store Jellingsten");
});
