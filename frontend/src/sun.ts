import type { Position } from "./geo";

const day = 86_400_000;
/** 1. januar 2000 kl. 12 UTC, som formlerne regner dage fra. */
const epoch = Date.UTC(2000, 0, 1, 12);
const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 180);
const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);

/**
 * Solopgang og solnedgang omkring den middag, der ligger n dage efter epoch. Rammer inden for et par minutter,
 * se https://en.wikipedia.org/wiki/Sunrise_equation. I Danmark står solen op og går ned alle årets dage.
 */
function sunTimes({ lon, lat }: Position, n: number) {
  const noon = n - lon / 360;
  const anomaly = 357.5291 + 0.98560028 * noon;
  const longitude = anomaly + 1.9148 * sin(anomaly) + 0.02 * sin(2 * anomaly) + 0.0003 * sin(3 * anomaly) + 282.9372;
  const transit = noon + 0.0053 * sin(anomaly) - 0.0069 * sin(2 * longitude);
  const sinDeclination = sin(longitude) * sin(23.44);
  // Solens øverste kant rører horisonten, når midten står 0,833 grader under den.
  const half = Math.acos((sin(-0.833) - sin(lat) * sinDeclination) / (cos(lat) * Math.sqrt(1 - sinDeclination ** 2))) / (2 * Math.PI);
  return { rise: epoch + (transit - half) * day, set: epoch + (transit + half) * day };
}

// Stederne ligger i Danmark, også når man planlægger turen et andet sted fra.
const timeZone = "Europe/Copenhagen";
const clock = new Intl.DateTimeFormat("da-DK", { timeZone, hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat("da-DK", { timeZone, dateStyle: "short" });

/** Mens det er lyst, hvornår solen går ned, og ellers hvornår den står op. */
export function describeSun(place: Position, now: number) {
  const today = Math.floor((now - epoch) / day);
  const days = [today - 1, today, today + 1, today + 2].map((n) => sunTimes(place, n));
  const { rise, set } = days.find((d) => d.set > now)!;
  if (rise <= now) return `Solen går ned kl. ${clock.format(set)}.`;
  return date.format(rise) === date.format(now)
    ? `Solen er ikke stået op endnu. Den står op kl. ${clock.format(rise)}.`
    : `Solen er gået ned. Den står op igen i morgen kl. ${clock.format(rise)}.`;
}
