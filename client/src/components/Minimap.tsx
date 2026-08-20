import { useEffect, useRef } from "react";
import { getRenderer } from "../world/rendererRegistry.ts";
import type { PollFrame } from "../hooks/useSnapshotPoll.ts";

const SIZE = 168;

/**
 * Minimap — a small 2D overview of the world (bottom-right). Shows terrain,
 * water, settlements and the camera's visible footprint. Clicking or dragging
 * moves the camera. Pure observational input → renderer.panTo; never mutates
 * simulation state.
 */
export function Minimap({ frame }: { frame: PollFrame }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      const r = getRenderer();
      const map = r?.getMinimap();
      if (!map || !ctx) return;
      const { width, height, rgb } = map;
      const scale = Math.min(SIZE / width, SIZE / height);
      const dw = width * scale;
      const dh = height * scale;
      const dx = (SIZE - dw) / 2;
      const dy = (SIZE - dh) / 2;

      ctx.clearRect(0, 0, SIZE, SIZE);
      const img = ctx.createImageData(width, height);
      img.data.set(rgb);
      ctx.putImageData(img, 0, 0);
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(canvas, 0, 0, width, height, dx, dy, dw, dh);
      ctx.restore();

      // settlements
      const snaps = frame.snapshot;
      if (snaps) {
        ctx.fillStyle = "rgba(255, 210, 122, 0.95)";
        for (const [, x, y] of snaps.settlements) {
          ctx.beginPath();
          ctx.arc(dx + (x / width) * dw, dy + (y / height) * dh, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // camera footprint
      const rect = r?.getCameraRect();
      if (rect) {
        const rx = dx + (rect.x0 / width) * dw;
        const ry = dy + (rect.z0 / height) * dh;
        const rw = ((rect.x1 - rect.x0) / width) * dw;
        const rh = ((rect.z1 - rect.z0) / height) * dh;
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.lineWidth = 1;
        ctx.strokeRect(rx, ry, Math.max(1, rw), Math.max(1, rh));
      }
    };

    draw();
    const id = window.setInterval(draw, 350);
    return () => window.clearInterval(id);
  }, [frame.snapshot]);

  const toCell = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = getRenderer();
    const map = r?.getMinimap();
    if (!map) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const { width, height } = map;
    const scale = Math.min(SIZE / width, SIZE / height);
    const dw = width * scale;
    const dh = height * scale;
    const dx = (SIZE - dw) / 2;
    const dy = (SIZE - dh) / 2;
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const cx = Math.max(0, Math.min(width - 1, Math.floor(((px - dx) / dw) * width)));
    const cy = Math.max(0, Math.min(height - 1, Math.floor(((py - dy) / dh) * height)));
    r?.panTo(cx, cy);
  };

  return (
    <div className="pointer-events-auto relative rounded-xl border border-edge bg-panel/85 p-1 shadow-xl shadow-black/40 backdrop-blur">
      <canvas
        ref={canvasRef}
        width={SIZE}
        height={SIZE}
        className="block touch-none rounded-lg"
        style={{ cursor: "crosshair" }}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          toCell(e);
        }}
        onPointerMove={(e) => {
          if (dragging.current) toCell(e);
        }}
        onPointerUp={(e) => {
          dragging.current = false;
          e.currentTarget.releasePointerCapture(e.pointerId);
        }}
      />
      <div className="absolute -top-2 left-2 rounded-md bg-black/50 px-1.5 py-0.5 text-[8px] tracking-widest text-text-low uppercase">
        World
      </div>
    </div>
  );
}