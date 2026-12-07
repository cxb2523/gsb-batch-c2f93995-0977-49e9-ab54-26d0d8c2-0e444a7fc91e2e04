// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Matthew Kissinger

import { useEffect, useMemo } from 'react';
import type { TuftBuffers } from '../core/baked';
import { createGrassLayer, type GrassLayerOptions } from '../three/grassLayer';

export interface GrassLayerProps extends GrassLayerOptions {
  readonly buffers: TuftBuffers;
}

/**
 * Thin R3F adapter. Data loading and interaction updates stay app-owned. When a
 * far tier is configured, both meshes mount; otherwise only the near mesh does,
 * matching the single-tier behavior this adapter shipped with.
 */
export function GrassLayer({ buffers, ...options }: GrassLayerProps) {
  // The memo keys mirror the fields that change what createGrassLayer builds,
  // so mutating interaction in-place (same field object) does not rebuild the
  // layer while swapping presets or tier counts does.
  const {
    count, far, interaction, name, near, palette, preset, shape, style, sunDirection,
  } = options;
  const layer = useMemo(
    () => createGrassLayer(buffers, options),
    // Depth-1 keys: nested tier options are expected to be referentially
    // stable (module scope or memo), so swapping them rebuilds the layer while
    // editing a field in place does not.
    [
      buffers, count, far, interaction, name, near, palette, preset, shape, style,
      sunDirection,
    ],
  );
  useEffect(() => () => layer.dispose(), [layer]);
  return (
    <>
      <primitive object={layer.near} />
      {layer.far ? <primitive object={layer.far} /> : null}
    </>
  );
}
