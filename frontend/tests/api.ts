import { test as base, expect, type Page, type Route } from "@playwright/test";
import type { components } from "../src/api/schema";

type Monument = components["schemas"]["Monument"];

/** Fejler, hvis siden kalder API'et uden et fast svar fra mockApi eller mockAccounts. */
export const test = base.extend({
  context: async ({ context }, use) => {
    const unanswered: string[] = [];
    await context.route("**/api/**", (r) => { unanswered.push(r.request().url()); return r.abort(); });
    await use(context);
    expect(unanswered, "Kald uden fast svar").toEqual([]);
  },
});

export const monuments: Monument[] = [
  { id: 1, name: "Store Jellingsten", type: "Runesten", dating: "Vikingetid", period: "Vikingetid", lon: 9.42, lat: 55.756, attraction: "world", sign: true },
  { id: 2, name: "Thyras Høj", type: "Rundhøj", dating: "Vikingetid", period: "Vikingetid", lon: 9.421, lat: 55.757 },
  { id: 3, name: "Poskær Stenhus", type: "Rundhøj", dating: "Neolitikum", period: "Stenalder", lon: 10.5, lat: 56.23, sign: true },
  { id: 4, name: "Baunehøj", type: "Rundhøj", dating: "Oldtid", period: "Oldtid, uspecificeret", lon: 10.6, lat: 56.3 },
  { id: 6, name: "Barkær", type: "Langhøj", dating: "Neolitikum", period: "Stenalder", lon: 10.58, lat: 56.31 },
  { id: 5, name: "Kalø", type: "Borg/Voldsted", dating: "Middelalder", period: "Middelalder", lon: 10.47, lat: 56.28 },
];

/** Tre naboer med samme navn, til testene af grupper. */
export const neighbours: Monument[] = [
  { id: 7, name: "Tustrup", type: "Rundhøj", dating: "Neolitikum", period: "Stenalder", lon: 10.62, lat: 56.35 },
  { id: 8, name: "Tustrup", type: "Langhøj", dating: "Neolitikum", period: "Stenalder", lon: 10.621, lat: 56.35, sign: true },
  { id: 9, name: "Tustrup", type: "Rundhøj", dating: "Bronzealder", period: "Bronzealder", lon: 10.622, lat: 56.35 },
];

/** Fredede bygninger: én, man kan besøge, og ét hjem, der kun ses udefra. */
export const buildings: Monument[] = [
  { id: 1000000001, name: "Rosenholm Mølle", type: "Mølle", dating: "Opført 1750", period: "Nyere tid", lon: 10.55, lat: 56.25, visit: "inside" },
  { id: 1000000002, name: "Ryomgård", type: "Herregård", dating: "Ældste del opført 1520", period: "Middelalder", lon: 10.5, lat: 56.38, visit: "outside" },
];

/** To kirker: en fra middelalderen og en, hvor byggetiden er ukendt. */
export const churches: Monument[] = [
  { id: 1500000001, name: "Thorsager Kirke", type: "Rundkirke", dating: "Middelalder", period: "Middelalder", lon: 10.46, lat: 56.34, church: true },
  { id: 1500000002, name: "Bregnet Kirke", type: "Kirkebygning", dating: "Historisk tid", period: "Historisk tid, uspecificeret", lon: 10.49, lat: 56.29, church: true },
];

/** Id'et på gruppen, hvis fortidsmindet ikke selv er det første i den. */
const memberOf: Record<number, number> = { 8: 7, 9: 7 };

const groupOf: Record<string, string> = { Runesten: "Runesten og andre sten", "Rundhøj": "Grave og gravhøje", "Langhøj": "Grave og gravhøje", "Borg/Voldsted": "Borge og forsvar", "Mølle": "Fredede bygninger", "Herregård": "Fredede bygninger", Rundkirke: "Kirker", Kirkebygning: "Kirker" };

const count = (all: Monument[], key: "type" | "period") =>
  Object.entries(Object.groupBy(all, (m) => m[key])).map(([name, ms]) => ({ name, count: ms!.length }));

const access: Record<number, components["schemas"]["Access"]> = {
  1: {
    parking: { distance: 182, lon: 9.42, lat: 55.757 },
    toilet: { distance: 240, lon: 9.42, lat: 55.758, wheelchair: "no" },
    wheelchairToilet: { distance: 1240, lon: 9.43, lat: 55.76, wheelchair: "yes" },
    site: { name: "Jellinghøjene", wheelchair: "limited" },
  },
  3: {},
  1000000001: {},
  1500000001: {},
};

const articles = [
  { title: "Jelling voldsted", url: "https://lex.dk/Jelling" },
  { title: "Borg/Voldsted, Jelling", url: "https://trap.lex.dk/Borg/Voldsted,_Jelling" },
];

const places: components["schemas"]["Place"][] = [
  { name: "Knebel", kind: "village", municipality: "Syddjurs Kommune", west: 10.4864, south: 56.2139, east: 10.4864, north: 56.2139 },
  { name: "Syddjurs Kommune", kind: "municipality", west: 10.1605, south: 56.0947, east: 10.8473, north: 56.4483 },
  { name: "Kalø Vig", kind: "suburb", municipality: "Syddjurs Kommune", west: 10.45, south: 56.27, east: 10.45, north: 56.27 },
];

/** Svarer som API'et med få fortidsminder. Kortet hentes aldrig. */
export async function mockApi(page: Page, extra: Monument[] = []) {
  const all = [...monuments, ...extra];
  const seen: string[] = [];
  await page.route("https://findfortiden-kort.s3.fr-par.scw.cloud/**", (r) => r.abort());
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes("/tiles/")) return route.abort();
    seen.push(url.pathname + url.search);
    const p = url.searchParams;
    const words = (p.get("q") ?? "").toLowerCase().split(/\s+/);
    const [w, s, e, n] = (p.get("bbox") ?? "-180,-90,180,90").split(",").map(Number) as [number, number, number, number];
    const hits = all.filter((m) =>
      words.every((x) => `${m.name} ${m.type}`.toLowerCase().includes(x)) && (!p.has("type") || p.getAll("type").some((t) => t === m.type || t === groupOf[m.type])) &&
      (p.get("worthVisiting") !== "true" || m.attraction || m.sign || m.visit === "inside" || m.church) && (!p.has("register") || (m.church ? "churches" : m.visit ? "buildings" : "monuments") === p.get("register")) && (!p.has("period") || p.getAll("period").includes(m.period)) && m.lon >= w && m.lon <= e && m.lat >= s && m.lat <= n && (!p.has("group") || (memberOf[m.id] ?? m.id) === Number(p.get("group"))));
    if (url.pathname.endsWith("/meta"))
      return route.fulfill({ json: { total: all.length, updatedAt: "2026-12-29T12:00:00Z", types: count(extra.some((m) => m.visit || m.church) ? all : monuments, "type").map((t) => ({ ...t, group: groupOf[t.name] ?? "Andet" })), periods: count(monuments, "period"), worthVisiting: monuments.filter((m) => m.attraction || m.sign).length, mapLayers: true, accounts: false } satisfies components["schemas"]["Meta"] });
    if (url.pathname.endsWith(".geojson"))
      return route.fulfill({ json: { type: "FeatureCollection", features: hits.map(({ id, name, type, period, lon, lat, attraction, sign, visit, church }) => ({ type: "Feature", id, properties: { id, name, type, period, attraction, sign, visit, church, group: memberOf[id] }, geometry: { type: "Point", coordinates: [lon, lat] } })) } satisfies components["schemas"]["PointCollection"] });
    if (url.pathname.endsWith("/groups")) {
      const groups = Object.entries(Object.groupBy(hits, (m) => memberOf[m.id] ?? m.id)).map(([id, ms]) => ({
        id: Number(id), count: ms!.length, types: [...new Set(ms!.map((m) => m.type))], periods: [...new Set(ms!.map((m) => m.period))], sign: ms!.some((m) => m.sign), first: ms![0]!,
      }));
      return route.fulfill({ json: { total: hits.length, groups: groups.length, page: 1, pageSize: 50, items: groups } satisfies components["schemas"]["GroupPage"] });
    }
    if (url.pathname.endsWith("/places"))
      return route.fulfill({ json: { items: places.filter((x) => x.name.toLowerCase().startsWith((p.get("q") ?? "").toLowerCase())) } satisfies components["schemas"]["PlaceList"] });
    const id = Number(url.pathname.split("/monuments/")[1]);
    if (id) {
      const m = all.find((x) => x.id === id);
      if (!m) return route.fulfill({ status: 404, json: { title: "Not Found", status: 404, detail: "Findes ikke." } });
      return route.fulfill({ json: { ...m, museum: "Vejlemuseerne", museumUrl: id === 1 ? "https://www.vejlemuseerne.dk/" : undefined, siteNo: "170905-1", protectionId: "2909", protectionZone: true, sourceUrl: "https://kulturarv.slks.dk/lokaliteter/1", articles: id === 1 ? articles : m.church ? [{ title: m.name, url: "https://danmarkskirker.natmus.dk/Home/GetChurch/9000" }] : [], access: access[id], ...(m.church && { museum: "", municipality: "Syddjurs", website: id === 1500000001 ? "https://www.thorsagerkirke.dk" : "https://sogn.dk/bregnet", sourceUrl: "https://www.wikidata.org/wiki/Q1" }), ...(m.visit && { museum: "", building: { municipality: "Syddjurs", ...(m.visit === "inside" ? { address: "Møllevej 1" } : { home: true }) } }) } satisfies components["schemas"]["MonumentDetails"] });
    }
    return route.fulfill({ json: { total: hits.length, page: 1, pageSize: 50, items: hits } satisfies components["schemas"]["MonumentPage"] });
  });
  return seen;
}

type Marks = components["schemas"]["Marks"];

/** En konto-server i hukommelsen. Kaldes efter mockApi. Koden er altid 123456. */
export async function mockAccounts(page: Page, marks: Marks = { saved: {}, visited: {} }, signedIn = false) {
  const server = { marks, signedIn, offline: false, remember: false, email: "gorm@example.com" };
  await page.route("**/api/v1/meta", (r) => r.fulfill({ json: { total: monuments.length, updatedAt: null, types: [], periods: [], worthVisiting: 0, mapLayers: false, accounts: true } satisfies components["schemas"]["Meta"] }));
  await page.route("**/api/v1/account**", (r) => account(r));
  await page.route("**/api/v1/account/**", (r) => account(r));
  const account = (r: Route) => {
    if (server.offline) return r.abort();
    const call = `${r.request().method()} ${new URL(r.request().url()).pathname.replace("/api/v1/account", "")}`;
    const body = r.request().postDataJSON() as { email?: string; code?: string; remember?: boolean } & Marks;
    const problem = (status: number, detail: string) => r.fulfill({ status, json: { title: "", status, detail } });
    const done = () => r.fulfill({ status: 204 });
    if (call === "GET ") return r.fulfill({ json: { account: server.signedIn ? { email: server.email, createdAt: "2026-12-30T10:00:00Z", marks: server.marks } : null } satisfies components["schemas"]["Session"] });
    if (call === "POST /login") return body.email?.includes("@") ? done() : problem(400, "Skriv en hel mailadresse.");
    if (call === "POST /session") {
      if (body.code?.replace(" ", "") !== "123456") return problem(400, "Koden er forkert eller udløbet.");
      server.signedIn = true;
      server.remember = !!body.remember;
      return done();
    }
    if (call === "DELETE /session") { server.signedIn = false; return done(); }
    if (!server.signedIn) return problem(401, "Du er ikke logget ind længere.");
    if (call === "GET /data") {
      const list = (kind: keyof Marks) => Object.entries(server.marks[kind]).map(([id, markedAt]) => {
        const m = monuments.find((x) => x.id === Number(id));
        return { kind, monumentId: Number(id), name: m?.name, type: m?.type, url: `https://findfortiden.dk/fortidsminde/${id}`, markedAt };
      });
      return r.fulfill({ headers: { "Content-Disposition": "attachment" }, json: {
        generatedAt: "2026-12-30T10:00:00Z", controller: { name: "Vestigia", address: "Vej 1", cvr: "1", email: "kontakt@example.com" }, about: [{ title: "Dine rettigheder", text: "Du kan klage." }],
        account: { email: server.email, createdAt: "2026-12-30T10:00:00Z" }, marks: [...list("saved"), ...list("visited")],
        sessions: [{ lastUsedAt: "2026-12-30T10:00:00Z", current: true, remember: server.remember }], logins: [],
      } satisfies components["schemas"]["AccountData"] });
    }
    if (call === "DELETE ") { server.signedIn = false; server.marks = { saved: {}, visited: {} }; return done(); }
    if (call === "POST /marks") {
      server.marks = { saved: { ...body.saved, ...server.marks.saved }, visited: { ...body.visited, ...server.marks.visited } };
      return done();
    }
    const [, kind, id] = /^DELETE \/marks\/(saved|visited)\/(\d+)$/.exec(call) ?? [];
    if (!kind) return problem(404, call);
    delete server.marks[kind as keyof Marks][id!];
    return done();
  };
  return server;
}
