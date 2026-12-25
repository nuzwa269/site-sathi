export type Rot = 0 | 90 | 180 | 270;
/** Map a point on the upright source to the rotated picture, and back. Marks are stored only in source coordinates. */
export function rotatePoint([x, y]: [number, number], r: Rot, w: number, h: number): [number, number] { return r === 0 ? [x, y] : r === 90 ? [h - y, x] : r === 180 ? [w - x, h - y] : [y, w - x]; }
export function unrotatePoint([x, y]: [number, number], r: Rot, w: number, h: number): [number, number] { return r === 0 ? [x, y] : r === 90 ? [y, h - x] : r === 180 ? [w - x, h - y] : [w - y, x]; }
/** SVG transform equal to rotatePoint, for the on-screen view. */
export const rotateSvg = (r: Rot, w: number, h: number) => (r === 0 ? '' : r === 90 ? `translate(${h} 0) rotate(90)` : r === 180 ? `translate(${w} ${h}) rotate(180)` : `translate(0 ${w}) rotate(270)`);
