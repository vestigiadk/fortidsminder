import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { buildings, churches, mockApi, test } from "./api";

async function start(page: Page, path = "/") {
  const seen = await mockApi(page, [...buildings, ...churches]);
  await page.goto(path);
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
  return seen;
}

test("man kan vælge kun kirker", async ({ page }) => {
  const seen = await start(page);
  await page.getByRole("button", { name: "Type", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Vælg typer" });
  await dialog.getByRole("button", { name: "Kirker", exact: true }).click();
  await expect(dialog.getByRole("group", { name: "Kirker" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Fredede bygninger" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Færdig" }).click();
  await expect(page).toHaveURL(/\?vis=kirker/);
  await expect(page.getByText("2 kirker på kortet")).toBeVisible();
  expect(seen.some((url) => url.includes("register=churches"))).toBe(true);
});

test("kun fortidsminder er uden kirker", async ({ page }) => {
  await start(page, "/?vis=fortidsminder");
  await expect(page.getByText("6 fortidsminder på kortet")).toBeVisible();
});

test("kirken har datering, websted og et link til Danmarks Kirker", async ({ page }) => {
  await start(page, "/fortidsminde/1500000001");
  const article = page.getByRole("article");
  await expect(article.getByRole("heading", { name: "Thorsager Kirke" })).toBeVisible();
  await expect(article.getByText(/^(fortidsminde|fredet bygning|kirke)$/i)).toHaveCount(0);
  await expect(article).toContainText("Middelalder, 1066–1536");
  await expect(article.getByRole("link", { name: "Kirkens websted" })).toHaveAttribute("href", "https://www.thorsagerkirke.dk");
  await expect(article.getByRole("link", { name: /Danmarks Kirker, Nationalmuseet/ })).toHaveAttribute("href", "https://danmarkskirker.natmus.dk/Home/GetChurch/9000");
  await expect(article).not.toContainText("officielle registrering");
  await expect(article).not.toContainText("må ikke ændres");
  await page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition) || a.playState !== "running"));
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
});

test("en kirke uden kendt byggetid viser ingen datering", async ({ page }) => {
  await start(page, "/fortidsminde/1500000002");
  const article = page.getByRole("article");
  await expect(article.getByRole("link", { name: "Sognets side på sogn.dk" })).toHaveAttribute("href", "https://sogn.dk/bregnet");
  await expect(article).not.toContainText("Historisk tid");
});

test("et kors på kortet åbner kirken", async ({ page }) => {
  await start(page, "/#16/56.34/10.46");
  await expect(page.getByText("1 sted på kortet")).toBeVisible();
  const box = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  await expect(async () => {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(/fortidsminde\/1500000001/, { timeout: 1000 });
  }).toPass();
});

test("det valgte sted har samme symbol som på kortet", async ({ page }) => {
  for (const [id, shape] of [[1, "monuments"], [1000000001, "buildings"], [1500000001, "churches"]] as const) {
    await start(page, `/fortidsminde/${id}`);
    await expect(page.getByTestId("selected").locator("svg")).toHaveAttribute("data-shape", shape);
  }
});

test("både prikken langt ude og symbolet tæt på kan vælges", async ({ page }) => {
  for (const zoom of [11, 12]) {
    await start(page, `/#${zoom}/56.28/10.47`);
    const box = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
    await expect(async () => {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page).toHaveURL(/fortidsminde\/5/, { timeout: 1000 });
    }).toPass();
    await page.goto("about:blank");
  }
});

test("alle kirker er værd at besøge", async ({ page }) => {
  await start(page, "/?vaerd-at-besoege=1&vis=kirker");
  await expect(page.getByText("2 kirker på kortet")).toBeVisible();
});

test("kirkerne er også på kortet, når man vælger »Værd at besøge«", async ({ page }) => {
  await start(page, "/?vaerd-at-besoege=1#16/56.34/10.46");
  await expect(page.getByText("1 sted på kortet")).toBeVisible();
  const box = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  await expect(async () => {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(/fortidsminde\/1500000001/, { timeout: 1000 });
  }).toPass({ timeout: 15000 });
});
