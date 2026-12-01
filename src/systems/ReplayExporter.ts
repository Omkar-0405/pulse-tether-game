export interface ReplayEnemySnap {
  kind: string;
  x: number;
  y: number;
  r: number;
  rot: number;
  shielded?: boolean;
  stunned?: boolean;
}

export interface ReplayHalfSnap {
  x: number;
  y: number;
  angle: number;
  r: number;
  sides: number;
  col: number;
  a: number;
  bowling?: boolean;
}

export interface ReplayWaveSnap {
  x: number;
  y: number;
  r: number;
  lw: number;
  col: number;
  a: number;
}

export interface ReplaySparkSnap {
  x: number;
  y: number;
  col: number;
  a: number;
  sz: number;
}

export interface ReplayPopupSnap {
  x: number;
  y: number;
  text: string;
  col: string;
  a: number;
  size: number;
}

export interface ReplayFrame {
  t: number;
  arenaW: number;
  arenaH: number;
  isFever: boolean;
  isSlicing: boolean;
  charge: number;
  gridPulse: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx?: number;
  cy?: number;
  enemies: ReplayEnemySnap[];
  halves: ReplayHalfSnap[];
  shockwaves: ReplayWaveSnap[];
  sparks: ReplaySparkSnap[];
  popups: ReplayPopupSnap[];
}

export interface ReplayClipMeta {
  clipLabel: string;
  score: number;
  badgeTitle: string;
  badgeHex: string;
  primaryHex: string;
  chargeHex: string;
  primaryNum: number;
  chargeNum: number;
  accentNum: number;
}

function toRgba(num: number, alpha: number): string {
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function enemyStyle(kind: string): { stroke: number; fill: number; sides: number } {
  switch (kind) {
    case 'chonk':
      return { stroke: 0xffd166, fill: 0x5c3d00, sides: 10 };
    case 'thief':
      return { stroke: 0xbef264, fill: 0x26380a, sides: 3 };
    case 'showoff':
      return { stroke: 0xf72585, fill: 0x3b0926, sides: 6 };
    case 'hypeman':
      return { stroke: 0xff70a6, fill: 0x3b0d24, sides: 10 };
    case 'pulsebomb':
      return { stroke: 0x00f5d4, fill: 0x063832, sides: 8 };
    case 'dasher':
      return { stroke: 0xff5400, fill: 0x3d1300, sides: 4 };
    case 'twin':
      return { stroke: 0xff0054, fill: 0x3d0017, sides: 6 };
    case 'mine':
      return { stroke: 0xffbe0b, fill: 0x3a0618, sides: 8 };
    case 'splitter':
    case 'miniorb':
      return { stroke: 0x38ef7d, fill: 0x07361d, sides: 8 };
    default:
      return { stroke: 0xff4d6d, fill: 0x3b0a22, sides: 6 };
  }
}

export function renderReplayFrame2D(
  ctx: CanvasRenderingContext2D,
  frame: ReplayFrame,
  canvasW: number,
  canvasH: number,
  meta: ReplayClipMeta
): void {
  const scale = Math.min(canvasW / Math.max(1, frame.arenaW), canvasH / Math.max(1, frame.arenaH));
  const ox = (canvasW - frame.arenaW * scale) * 0.5;
  const oy = (canvasH - frame.arenaH * scale) * 0.5;
  const px = (x: number): number => ox + x * scale;
  const py = (y: number): number => oy + y * scale;

  // 1. Cyber background & subtle grid
  ctx.fillStyle = '#050711';
  ctx.fillRect(0, 0, canvasW, canvasH);

  const gridCol = frame.isFever ? 0xffd166 : meta.accentNum;
  ctx.strokeStyle = toRgba(gridCol, 0.14 + frame.gridPulse * 0.2);
  ctx.lineWidth = 1;
  const step = Math.max(24, 64 * scale);
  for (let gx = (frame.t * 16) % step; gx < canvasW; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, canvasH);
    ctx.stroke();
  }
  for (let gy = (frame.t * 16) % step; gy < canvasH; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(canvasW, gy);
    ctx.stroke();
  }

  // Center ring
  ctx.strokeStyle = toRgba(gridCol, 0.22);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(canvasW * 0.5, canvasH * 0.5, 160 * scale, 0, Math.PI * 2);
  ctx.stroke();

  // 2. Shockwaves
  for (const sw of frame.shockwaves) {
    ctx.strokeStyle = toRgba(sw.col, sw.a * 0.9);
    ctx.lineWidth = Math.max(1, sw.lw * scale);
    ctx.beginPath();
    ctx.arc(px(sw.x), py(sw.y), Math.max(2, sw.r * scale), 0, Math.PI * 2);
    ctx.stroke();
  }

  // 3. Sliced halves
  for (const h of frame.halves) {
    const strokeCol = h.bowling ? 0xffd166 : h.col;
    ctx.strokeStyle = toRgba(strokeCol, h.a);
    ctx.fillStyle = toRgba(h.col, h.a * 0.35);
    ctx.lineWidth = h.bowling ? 2.5 : 1.6;
    ctx.beginPath();
    const halfSteps = Math.max(3, Math.floor(h.sides / 2));
    for (let k = 0; k <= halfSteps; k++) {
      const a = h.angle + (k / halfSteps) * Math.PI;
      const hx = px(h.x) + Math.cos(a) * Math.max(3, h.r * scale);
      const hy = py(h.y) + Math.sin(a) * Math.max(3, h.r * scale);
      if (k === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // 4. Active Enemies
  for (const e of frame.enemies) {
    const st = enemyStyle(e.kind);
    const ex = px(e.x);
    const ey = py(e.y);
    const er = Math.max(5, e.r * scale);

    ctx.fillStyle = toRgba(st.fill, 0.9);
    ctx.strokeStyle = toRgba(e.stunned ? 0x38bdf8 : st.stroke, 0.95);
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k <= st.sides; k++) {
      const a = e.rot + (k / st.sides) * Math.PI * 2;
      const vx = ex + Math.cos(a) * er;
      const vy = ey + Math.sin(a) * er;
      if (k === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (e.shielded) {
      ctx.strokeStyle = 'rgba(247, 37, 133, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(ex, ey, er + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Minimalist upright eyes
    const eyeOffX = Math.max(2, er * 0.32);
    const eyeOffY = -er * 0.08;
    const eyeR = Math.max(1.5, er * 0.16);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - eyeOffX, ey + eyeOffY, eyeR, 0, Math.PI * 2);
    ctx.arc(ex + eyeOffX, ey + eyeOffY, eyeR, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Tether Beams + Active Cores
  const ax = px(frame.ax);
  const ay = py(frame.ay);
  const bx = px(frame.bx);
  const by = py(frame.by);
  const beamCol = frame.isFever ? 0xffd166 : frame.isSlicing ? 0xffffff : meta.primaryNum;
  const glowCol = frame.isFever ? 0xffd166 : meta.chargeNum;

  const drawBeam = (x1: number, y1: number, x2: number, y2: number, col: number): void => {
    ctx.strokeStyle = toRgba(col, 0.34);
    ctx.lineWidth = Math.max(5, (frame.isSlicing ? 12 : 7) * scale);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = toRgba(frame.isSlicing ? 0xffffff : col, 0.96);
    ctx.lineWidth = Math.max(2.2, (frame.isSlicing ? 5 : 2.8) * scale);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  drawBeam(ax, ay, bx, by, beamCol);
  if (frame.isFever && frame.cx !== undefined && frame.cy !== undefined) {
    const cxp = px(frame.cx);
    const cyp = py(frame.cy);
    drawBeam(bx, by, cxp, cyp, 0x00f5d4);
    drawBeam(cxp, cyp, ax, ay, 0x00f5d4);
    drawCoreDot(ctx, cxp, cyp, Math.max(5, 13 * scale), 0x00f5d4);
  }
  drawCoreDot(ctx, ax, ay, Math.max(6, 15 * scale), glowCol);
  drawCoreDot(ctx, bx, by, Math.max(6, 15 * scale), glowCol);

  // 6. Sparks
  for (const sp of frame.sparks) {
    ctx.fillStyle = toRgba(sp.col, sp.a);
    ctx.beginPath();
    ctx.arc(px(sp.x), py(sp.y), Math.max(1.2, sp.sz * scale), 0, Math.PI * 2);
    ctx.fill();
  }

  // 7. World Popups
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const pop of frame.popups) {
    const fz = Math.max(10, Math.round(pop.size * Math.max(0.55, scale)));
    ctx.font = `900 ${fz}px system-ui, -apple-system, sans-serif`;
    ctx.globalAlpha = Math.max(0, Math.min(1, pop.a));
    ctx.fillStyle = pop.col;
    ctx.fillText(pop.text, px(pop.x), py(pop.y));
  }
  ctx.globalAlpha = 1;

  // 8. Watermark Overlay Bars (Replay tag + clean shareable Pulse Tether branding)
  ctx.fillStyle = 'rgba(5, 7, 17, 0.72)';
  ctx.fillRect(0, 0, canvasW, 28);
  ctx.fillRect(0, canvasH - 28, canvasW, 28);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '800 11px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`★  ${meta.clipLabel}`, 12, 14);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('INSTANT REPLAY', canvasW - 12, 14);

  ctx.textAlign = 'left';
  ctx.font = '900 12px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = meta.primaryHex;
  ctx.fillText('PULSE', 12, canvasH - 14);
  const pulseW = ctx.measureText('PULSE').width;
  ctx.fillStyle = meta.chargeHex;
  ctx.fillText('TETHER', 15 + pulseW, canvasH - 14);

  ctx.textAlign = 'right';
  ctx.font = '800 11px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = meta.badgeHex;
  ctx.fillText(`${meta.score.toLocaleString()} PTS  •  ${meta.badgeTitle.toUpperCase()}`, canvasW - 12, canvasH - 14);
}

function drawCoreDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: number
): void {
  ctx.fillStyle = toRgba(color, 0.32);
  ctx.beginPath();
  ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = toRgba(color, 0.95);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
  ctx.fill();
}

export async function exportReplayClip(
  frames: ReplayFrame[],
  meta: ReplayClipMeta
): Promise<'shared' | 'downloaded' | 'failed'> {
  if (typeof document === 'undefined' || frames.length === 0) return 'failed';

  const w = 640;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return 'failed';

  const supportsVideo =
    typeof MediaRecorder !== 'undefined' && typeof canvas.captureStream === 'function';

  let blob: Blob | null = null;
  let ext = 'png';
  let mime = 'image/png';

  if (supportsVideo) {
    const mimeCandidate =
      ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) =>
        MediaRecorder.isTypeSupported(m)
      ) ?? '';
    try {
      const stream = canvas.captureStream(30);
      const recorder = mimeCandidate
        ? new MediaRecorder(stream, { mimeType: mimeCandidate })
        : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev): void => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const recorded = new Promise<Blob>((resolve) => {
        recorder.onstop = (): void => {
          resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
        };
      });

      recorder.start();
      const totalDurationMs = Math.max(1800, Math.min(3100, frames.length * 42));
      const startMs = performance.now();

      await new Promise<void>((resolve) => {
        const step = (): void => {
          const elapsed = performance.now() - startMs;
          const frac = Math.min(1, elapsed / totalDurationMs);
          const idx = Math.min(frames.length - 1, Math.floor(frac * frames.length));
          renderReplayFrame2D(ctx, frames[idx], w, h, meta);
          if (frac < 1) {
            window.requestAnimationFrame(step);
          } else {
            resolve();
          }
        };
        window.requestAnimationFrame(step);
      });

      recorder.stop();
      blob = await recorded;
      if (blob.size > 0) {
        ext = 'webm';
        mime = blob.type || 'video/webm';
      } else {
        blob = null;
      }
    } catch {
      blob = null;
    }
  }

  // PNG highlight frame fallback if MediaRecorder is unavailable or empty
  if (!blob) {
    const peakIdx = Math.min(frames.length - 1, Math.floor(frames.length * 0.65));
    renderReplayFrame2D(ctx, frames[peakIdx], w, h, meta);
    blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/png');
    });
    ext = 'png';
    mime = 'image/png';
  }

  if (!blob) return 'failed';

  const shareText = `Scored ${meta.score.toLocaleString()} and earned "${meta.badgeTitle}" in PULSE TETHER!`;
  const file = new File([blob], `pulse-tether-highlight.${ext}`, { type: mime });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    (!navigator.canShare || navigator.canShare({ files: [file] }))
  ) {
    try {
      await navigator.share({
        title: 'PULSE TETHER Highlight',
        text: shareText,
        files: [file]
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'failed';
      }
      // Fall through to one-click download below
    }
  }

  try {
    await navigator.clipboard?.writeText(shareText);
  } catch {
    // Ignore clipboard denial
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pulse-tether-${meta.badgeTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
