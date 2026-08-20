import type { WorldRenderer3D } from "./WorldRenderer3D.ts";

/**
 * rendererRegistry.ts — a minimal module-level registry so non-canvas chrome
 * (MapControls, etc.) can reach the live renderer without prop drilling or
 * re-rendering React on every interaction.
 */
let current: WorldRenderer3D | null = null;

export function registerRenderer(renderer: WorldRenderer3D | null): void {
  current = renderer;
}

export function getRenderer(): WorldRenderer3D | null {
  return current;
}