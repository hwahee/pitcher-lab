/**
 * Procedural equirectangular baseball texture: white leather with the two
 * red seam curves, so the ball's rotation (the whole point of simulating
 * spin and seam orientation) is actually visible.
 */
import { CanvasTexture, SRGBColorSpace } from 'three';

export function makeBaseballTexture(): CanvasTexture {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  ctx.fillStyle = '#f3ede2';
  ctx.fillRect(0, 0, width, height);

  // Two sinusoidal seams (the classic equirectangular approximation of the
  // figure-eight stitch line), phase-shifted by half a turn.
  ctx.strokeStyle = '#b3392f';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  for (const phase of [0, Math.PI]) {
    ctx.beginPath();
    for (let i = 0; i <= 256; i += 1) {
      const u = i / 256;
      const v = 0.5 + 0.27 * Math.sin(2 * Math.PI * 2 * u + phase);
      const x = u * width;
      const y = v * height;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Stitch ticks across the seams.
  ctx.lineWidth = 3;
  for (const phase of [0, Math.PI]) {
    for (let i = 0; i < 64; i += 1) {
      const u = (i + 0.5) / 64;
      const angle = 2 * Math.PI * 2 * u + phase;
      const v = 0.5 + 0.27 * Math.sin(angle);
      // Perpendicular to the local seam direction (1, dv/du·aspect).
      const slope = 0.27 * Math.cos(angle) * 2 * Math.PI * 2 * (height / width);
      const norm = Math.hypot(1, slope);
      const nx = (-slope / norm) * 11;
      const ny = (1 / norm) * 11;
      const x = u * width;
      const y = v * height;
      ctx.beginPath();
      ctx.moveTo(x - nx, y - ny);
      ctx.lineTo(x + nx, y + ny);
      ctx.stroke();
    }
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
