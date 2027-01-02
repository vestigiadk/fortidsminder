import type { Register } from "./api/client";

type Point = [number, number];

/** Punkter på en blød kurve (kubisk Bézier) fra a til d, uden det første. */
const curve = (a: Point, b: Point, c: Point, d: Point): Point[] => Array.from({ length: 16 }, (_, i) => {
  const t = (i + 1) / 16, u = 1 - t;
  const along = (k: 0 | 1) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k];
  return [along(0), along(1)];
});

/**
 * Kortets symboler, tegnet på 28 x 28: en gravhøj, et hus og et kors. Formen viser, hvad stedet er, og farven perioden.
 * Korsets arme er slanke, for med tykke arme ligner et rødt kors Røde Kors, og med arme, der bliver bredere udad, ligner det Jernkorset.
 */
const outlines: Record<Register, Point[]> = {
  monuments: [[0, 21.5], ...curve([0, 21.5], [1.5, 12], [6, 6.5], [11.5, 6.5]), [16.5, 6.5], ...curve([16.5, 6.5], [22, 6.5], [26.5, 12], [28, 21.5])],
  buildings: [[14, 1], [27.5, 12.5], [24, 12.5], [24, 27], [4, 27], [4, 12.5], [0.5, 12.5]],
  churches: [[11.2, 0.5], [16.8, 0.5], [16.8, 11.2], [27.5, 11.2], [27.5, 16.8], [16.8, 16.8], [16.8, 27.5], [11.2, 27.5], [11.2, 16.8], [0.5, 16.8], [0.5, 11.2], [11.2, 11.2]],
};
export const shapeSize = 28;
/** Symbolet som punkter til en polygon i SVG. */
export const shapePoints = (register: Register) => outlines[register].join(" ");

// Luften om figuren giver plads til den lyse kant.
const margin = 10;
const size = shapeSize + 2 * margin;

/** Symbolet som afstandsfelt, så det kan få periodens farve og en skarp kant i alle størrelser. 192 er selve kanten, og hvert punkt er 32 trin. */
export function shapeImage(register: Register) {
  const outline = outlines[register];
  const data = new Uint8ClampedArray(size * size * 4);
  for (let row = 0; row < size; row++) for (let column = 0; column < size; column++) {
    const [x, y] = [column + 0.5 - margin, row + 0.5 - margin];
    let distance = Infinity;
    let inside = false;
    outline.forEach(([ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length]!;
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      distance = Math.min(distance, Math.hypot(ax + t * dx - x, ay + t * dy - y));
      // Punktet er inde i figuren, når en vandret linje fra det krydser kanten et ulige antal gange.
      if (ay > y !== by > y && x < ax + ((y - ay) * dx) / dy) inside = !inside;
    });
    data[(row * size + column) * 4 + 3] = 192 + (inside ? distance : -distance) * 32;
  }
  return { width: size, height: size, data };
}
