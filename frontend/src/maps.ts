type Place = { lat: number; lon: number };

const point = ({ lat, lon }: Place) => `${lat.toFixed(5)},${lon.toFixed(5)}`;

/** iPadOS udgiver sig for at være en Mac, men en Mac har ingen berøringsskærm. */
const platform = () => {
  const { userAgent, maxTouchPoints } = navigator;
  if (/Android/.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "ios";
  return "other";
};

/**
 * geo-navigation: åbner den kortapp, man selv har valgt, men findes først i iOS 18.4. Det gør Iterator også, og i
 * modsætning til versionsnummeret kan det ses ens på iPhone, iPad og i appen. Ældre telefoner får Apples kort.
 * Linket har intet felt til stedets navn, og et navn i stedet for koordinaterne ville blive slået op et forkert sted.
 */
const ownMapApp = () => "Iterator" in window;

/** Om links åbner brugerens egen kortapp. En side kan ikke se, om det lykkes, så vis også et almindeligt link. */
export const usesMapApp = () => platform() !== "other";

export const osmUrl = (p: Place) =>
  `https://www.openstreetmap.org/?mlat=${p.lat.toFixed(5)}&mlon=${p.lon.toFixed(5)}#map=18/${p.lat.toFixed(5)}/${p.lon.toFixed(5)}`;

const web = (href: string) => ({ href, target: "_blank", rel: "noreferrer" });

// Android har den åbne standard, RFC 5870. Med q får stedet en nål og et navn.
const android = (p: Place, name: string) => ({ href: `geo:${point(p)}?q=${point(p)}(${encodeURIComponent(name.replace(/[()]/g, " "))})` });

/** Viser et sted i brugerens kortapp eller på OpenStreetMap. */
export function placeLink(p: Place, name: string) {
  switch (platform()) {
    case "android": return android(p, name);
    case "ios": return ownMapApp() ? { href: `geo-navigation:///place?coordinate=${point(p)}` } : web(`https://maps.apple.com/?ll=${point(p)}&q=${encodeURIComponent(name)}`);
    default: return web(osmUrl(p));
  }
}

/** Viser vej til et sted. geo: kan kun vise stedet, så på Android vælger man selv rutevejledning. */
export function directionsLink(p: Place, name: string) {
  switch (platform()) {
    case "android": return android(p, name);
    case "ios": return ownMapApp() ? { href: `geo-navigation:///directions?destination=${point(p)}` } : web(`https://maps.apple.com/?daddr=${point(p)}`);
    default: return web(`https://www.openstreetmap.org/directions?route=%3B${p.lat.toFixed(5)}%2C${p.lon.toFixed(5)}`);
  }
}
