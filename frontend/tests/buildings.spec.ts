import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { buildings, mockApi, test } from "./api";

const isMobile = () => test.info().project.name === "mobil";

async function start(page: Page, path = "/") {
  const seen = await mockApi(page, buildings);
  await page.goto(path);
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
  return seen;
}

test("man kan vælge kun fortidsminder eller kun fredede bygninger", async ({ page }) => {
  const seen = await start(page, "/?type=Rundh%C3%B8j");
  await expect(page.getByText("3 steder på kortet")).toBeVisible();
  await page.getByRole("button", { name: "Rundhøj", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Vælg typer" });
  await dialog.getByRole("button", { name: "Bygninger", exact: true }).click();
  await expect(dialog.getByRole("group", { name: "Fredede bygninger" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Grave og gravhøje" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Færdig" }).click();
  await expect(page).toHaveURL(/\?vis=bygninger/);
  await expect(page.getByText("2 fredede bygninger på kortet")).toBeVisible();
  expect(seen.some((url) => url.includes("register=buildings"))).toBe(true);
  await page.reload();
  await expect(page.getByText("2 fredede bygninger på kortet")).toBeVisible();
  if (isMobile()) await page.getByRole("button", { name: "Gør listen større" }).click();
  await page.getByRole("button", { name: "Fjern Fredede bygninger" }).click();
  await expect(page).not.toHaveURL(/vis=/);
});

test("en bygning, man kan besøge, er værd at besøge, og et hjem er ikke", async ({ page }) => {
  await start(page, "/?vaerd-at-besoege=1&vis=bygninger");
  await expect(page.getByText("1 fredet bygning på kortet")).toBeVisible();
});

test("detaljerne siger, om man kan besøge bygningen", async ({ page }) => {
  await start(page, "/fortidsminde/1000000001");
  const article = page.getByRole("article");
  await expect(article.getByRole("heading", { name: "Rosenholm Mølle" })).toBeVisible();
  await expect(article.getByText("fredet bygning", { exact: true })).toBeVisible();
  await expect(article.getByRole("list", { name: "Seværdighed og adgang" })).toHaveText("Kan besøges");
  await expect(article).toContainText("Tjek åbningstiderne");
  await expect(article).toContainText("Møllevej 1");
  await expect(article).not.toContainText("Ansvarligt museum");
});

test("ved et privat hjem beder guiden om hensyn og viser ingen adresse", async ({ page }) => {
  await start(page, "/fortidsminde/1000000002");
  const article = page.getByRole("article");
  await expect(article.getByRole("list", { name: "Seværdighed og adgang" })).toHaveText("Ses udefra");
  await expect(article).toContainText("Her bor nogen. Se bygningen fra vejen");
  await expect(article).not.toContainText("Adresse");
  await page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition) || a.playState !== "running"));
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
});

test("et hus på kortet åbner bygningen", async ({ page }) => {
  await start(page, "/#16/56.25/10.55");
  await expect(page.getByText("1 sted på kortet")).toBeVisible();
  const box = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  await expect(async () => {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(/fortidsminde\/1000000001/, { timeout: 1000 });
  }).toPass();
});

test("detaljerne siger, at stedet er et fortidsminde", async ({ page }) => {
  await start(page, "/fortidsminde/3");
  await expect(page.getByRole("article").getByText("fortidsminde", { exact: true })).toBeVisible();
});
