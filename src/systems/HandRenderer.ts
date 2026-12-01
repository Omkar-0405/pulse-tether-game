import Phaser from 'phaser';

export interface NeonHandOptions {
  scale?: number;
  alpha?: number;
  /** 0 = open hovering hand, 1 = pressed down / holding */
  press?: number;
  rimColor?: number;
  fillColor?: number;
  /** Additional tilt in radians around index fingertip */
  tilt?: number;
}

const HAND_SILHOUETTE: ReadonlyArray<readonly [number, number]> = [
  [-3.2, 2.5],
  [-3.6, 0.0],
  [-2.6, -2.6],
  [0.0, -3.5],
  [2.7, -2.5],
  [3.6, 0.2],
  [4.1, 11.4],
  [7.0, 10.2],
  [9.8, 12.0],
  [9.9, 15.0],
  [12.6, 11.8],
  [15.2, 13.6],
  [14.9, 16.8],
  [17.4, 14.0],
  [19.8, 16.0],
  [19.2, 23.4],
  [16.5, 29.5],
  [15.6, 33.8],
  [2.2, 33.8],
  [1.6, 29.2],
  [-4.2, 24.0],
  [-10.6, 16.6],
  [-11.3, 13.2],
  [-8.6, 11.8],
  [-4.5, 15.6],
  [-3.6, 11.0]
];

/** Draws a glowing pointing/pressing vector hand with index fingertip anchored at (tipX, tipY). */
export function drawNeonHand(
  g: Phaser.GameObjects.Graphics,
  tipX: number,
  tipY: number,
  options: NeonHandOptions = {}
): void {
  const scale = options.scale ?? 1;
  const alpha = options.alpha ?? 1;
  const press = Phaser.Math.Clamp(options.press ?? 0, 0, 1);
  const rimColor = options.rimColor ?? 0x00f5d4;
  const fillColor = options.fillColor ?? 0xf8fafc;
  const tilt = (options.tilt ?? 0) - press * 0.14;

  const sx = scale * (1 - press * 0.06);
  const sy = scale * (1 - press * 0.13);
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);

  const transform = (lx: number, ly: number): { x: number; y: number } => {
    const px = lx * sx;
    const py = ly * sy;
    return {
      x: tipX + px * cos - py * sin,
      y: tipY + px * sin + py * cos
    };
  };

  const pts = HAND_SILHOUETTE.map(([lx, ly]) => transform(lx, ly));

  // Soft outer neon rim aura
  g.lineStyle(5 * scale, rimColor, 0.24 * alpha);
  g.strokePoints(pts, true, true);

  // Crisp filled hand + rim border
  g.fillStyle(fillColor, 0.96 * alpha);
  g.fillPoints(pts, true);
  g.lineStyle(2 * scale, rimColor, 0.96 * alpha);
  g.strokePoints(pts, true, true);

  // Inner wrist cuff + curled knuckle separator accents
  const cuffA = transform(2.4, 29.8);
  const cuffB = transform(15.8, 29.8);
  const knuck1A = transform(9.8, 14.8);
  const knuck1B = transform(9.8, 19.6);
  const knuck2A = transform(14.9, 16.5);
  const knuck2B = transform(14.5, 20.6);

  g.lineStyle(1.4 * scale, rimColor, 0.55 * alpha);
  g.beginPath();
  g.moveTo(cuffA.x, cuffA.y);
  g.lineTo(cuffB.x, cuffB.y);
  g.moveTo(knuck1A.x, knuck1A.y);
  g.lineTo(knuck1B.x, knuck1B.y);
  g.moveTo(knuck2A.x, knuck2A.y);
  g.lineTo(knuck2B.x, knuck2B.y);
  g.strokePath();

  // Fingertip glowing tap accent
  const nail = transform(0, 0.5);
  g.fillStyle(rimColor, (0.45 + press * 0.45) * alpha);
  g.fillCircle(nail.x, nail.y, 2.3 * scale);
}

