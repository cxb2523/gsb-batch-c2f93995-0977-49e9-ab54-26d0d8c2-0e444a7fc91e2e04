// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Matthew Kissinger

import * as THREE from 'three/webgpu';
import type { TuftBuffers } from '../core/baked';
import {
  DEFAULT_GRASS_PALETTE,
  DEFAULT_GRASS_STYLE,
  makeGrassMaterial,
  STORYBOOK_GRASS_STYLE,
  type GrassMaterialInputs,
  type GrassMaterialStyle,
  type GrassPalette,
} from './grassMaterial';
import type { InteractionField } from './interactionField';
import {
  buildTuftGeometry,
  FIELD_TUFT,
  STORYBOOK_TUFT,
  SURROUND_TUFT,
  type TuftShape,
} from './tuftGeometry';

export interface GrassPreset {
  readonly name: string;
  readonly shape: TuftShape;
  readonly palette: GrassPalette;
  readonly style: GrassMaterialStyle;
}

export const FIELD_GRASS_PRESET: GrassPreset = {
  name: 'field',
  shape: FIELD_TUFT,
  palette: DEFAULT_GRASS_PALETTE,
  style: DEFAULT_GRASS_STYLE,
};

export const STORYBOOK_GRASS_PRESET: GrassPreset = {
  name: 'storybook',
  shape: STORYBOOK_TUFT,
  palette: {
    dark: '#6f8756',
    light: '#a9bc72',
    surround: '#879665',
    wornEarth: '#b99b72',
    sunGlow: '#e8ca83',
  },
  style: STORYBOOK_GRASS_STYLE,
};

/**
 * One tier of a layered grass field: a real {@link THREE.InstancedMesh} carrying
 * the data source and interaction wiring a caller may later change.
 *
 * A single {@link createGrassLayer} call builds these from one decoded record
 * set. A near tier samples the deformation field; a far tier only reads wind.
 * Both share the tuft attribute, palette, style, and wind phase, so their
 * silhouettes line up with no seam.
 */
export interface GrassTier extends THREE.InstancedMesh {
  /** This tier again, so `tier.mesh`, `tier` and `grass.mesh` agree. */
  readonly mesh: THREE.InstancedMesh;
  /** Field this tier currently samples, or `null` when it only reads wind. */
  readonly interaction: InteractionField | null;
  /** Shape this tier's geometry was authored with. */
  readonly shape: TuftShape;
  /** Instances drawn. A far tier draws a prefix of the decoded records. */
  readonly count: number;
  /**
   * Whether this tier's material graph samples the deformation texture. A far
   * tier is `false`, which is the renderer-visible proof it never reads it.
   */
  readonly samplesDeformation: boolean;
  /**
   * Rewires this tier against another field, or `null` to stop sampling one.
   * A far tier ignores a field at construction, but this is the explicit way to
   * opt it in later. Switching on immediately uploads the current deformation
   * grid, so the first frame after the switch already shows this frame's dents.
   */
  setInteraction(field: InteractionField | null | undefined): void;
}

export interface GrassTierOptions {
  /** Tuft shape for this tier. Defaults to the preset shape near, SURROUND_TUFT far. */
  readonly shape?: TuftShape;
  /**
   * Field sampled by this tier. A far tier never reads the deformation texture,
   * so a value supplied here is ignored rather than rejected.
   */
  readonly interaction?: InteractionField | null;
  /** Instances drawn from the shared decoded records. A prefix stays spatially fair. */
  readonly count?: number;
  readonly name?: string;
}

export interface GrassLayerOptions extends Omit<GrassMaterialInputs, 'tufts' | 'interaction'> {
  /** A complete data preset. Explicit shape, palette, or style wins over it. */
  readonly preset?: GrassPreset;
  readonly shape?: TuftShape;
  readonly name?: string;
  /** Interaction for the near tier. */
  readonly interaction?: InteractionField | null;
  /** Instances for the near tier; defaults to every decoded record. */
  readonly count?: number;
  /** Near tier configuration. Wins over the top-level shape/name/count/interaction. */
  readonly near?: GrassTierOptions;
  /**
   * Far tier configuration. Omit to build the single-tier layer this function
   * shipped with; supply it to get a second wind-only tier over the same records.
   */
  readonly far?: GrassTierOptions;
}

export interface GrassLayer {
  /** Interactive tier. */
  readonly near: GrassTier;
  /** Wind-only tier, or `null` when no far configuration was supplied. */
  readonly far: GrassTier | null;
  /** Tiers built by this call, near first. */
  readonly layers: readonly GrassTier[];
  /** Both meshes in draw order, `[near]` or `[near, far]`. */
  readonly meshes: readonly THREE.InstancedMesh[];
  /** Backwards-compatible alias for the near mesh. */
  readonly mesh: THREE.InstancedMesh;
  /** Backwards-compatible alias for the near material. */
  readonly material: THREE.MeshBasicNodeMaterial;
  /** Rewires one tier. Returns false for an unknown tier or a disposed layer. */
  setInteraction(tier: GrassTier | 'near' | 'far', field: InteractionField | null | undefined): boolean;
  dispose(): void;
}

interface MaterialEntry {
  readonly material: THREE.MeshBasicNodeMaterial;
  users: number;
}

interface TierState {
  readonly tier: GrassTier;
  readonly geometry: THREE.BufferGeometry;
  field: InteractionField | null;
  materialEntry: MaterialEntry;
  releaseConsumer: (() => void) | null;
}

const TIER_MARKER: unique symbol = Symbol('grass-tier');

type MutableGrassTier = THREE.InstancedMesh & {
  mesh: THREE.InstancedMesh;
  shape: TuftShape;
  interaction: InteractionField | null;
  samplesDeformation: boolean;
  setInteraction: (field: InteractionField | null | undefined) => void;
  [TIER_MARKER]: TierState;
};

function clampCount(requested: number, available: number): number {
  if (!Number.isFinite(requested)) return available;
  return Math.max(0, Math.min(available, Math.floor(requested)));
}

/** Material identity records its data sources, so shared wiring is inspectable. */
function makeTierMaterial(
  inputs: Omit<GrassMaterialInputs, 'interaction'>,
  field: InteractionField | null,
): THREE.MeshBasicNodeMaterial {
  const material = makeGrassMaterial({ ...inputs, interaction: field });
  material.userData.grassSamplesDeformation = field !== null;
  // Both tiers read the same per-tuft attribute, palette, and style objects.
  // Recording them keeps that contract testable instead of implicit.
  material.userData.grassTuftAttribute = inputs.tufts;
  material.userData.grassStyle = inputs.style ?? null;
  material.userData.grassPalette = inputs.palette ?? null;
  return material;
}

/**
 * Build one or two instanced draws from the same decoded baked records.
 *
 * The near tier samples the deformation field; the far tier never does, even
 * when the caller passes one for it. Both are built from the same
 * `TuftBuffers`, share the per-tuft attribute, palette, style, and wind phase,
 * and a far tier's instance count takes the head of the already-shuffled
 * records, which stays spatially uniform. Per-tier geometry is disposed exactly
 * once; materials shared between tiers whose interaction matches are disposed
 * exactly once; decoded attributes are never disposed here because they belong
 * to the caller's `TuftBuffers`.
 */
export function createGrassLayer(buffers: TuftBuffers, options: GrassLayerOptions = {}): GrassLayer {
  const preset = options.preset ?? FIELD_GRASS_PRESET;
  const palette = options.palette ?? preset.palette;
  const style = options.style ?? preset.style;
  const sunDirection = options.sunDirection;

  const nearOptions: GrassTierOptions = options.near ?? {};
  const nearShape = nearOptions.shape ?? options.shape ?? preset.shape;
  const nearName = nearOptions.name ?? options.name ?? 'field-grass';
  const nearField = nearOptions.interaction !== undefined
    ? nearOptions.interaction ?? null
    : options.interaction ?? null;
  const nearCount = clampCount(
    nearOptions.count ?? options.count ?? buffers.count,
    buffers.count,
  );

  const farOptions = options.far;
  const farShape = farOptions?.shape ?? SURROUND_TUFT;
  const farName = farOptions?.name ?? 'field-grass-far';
  const farCount = clampCount(farOptions?.count ?? buffers.count, buffers.count);

  const tuftAttribute = new THREE.InstancedBufferAttribute(buffers.tufts, 4, false);
  const nearMatrices = new THREE.InstancedBufferAttribute(buffers.matrices, 16, false);
  nearMatrices.setUsage(THREE.StaticDrawUsage);

  // A prefix of a shuffled group stays spatially fair, so the far tier can draw
  // fewer instances from the same decoded array without leaving a side bare.
  // A view keeps that honest while still sharing the decoded record memory.
  let farMatrices = nearMatrices;
  if (farCount > 0 && farCount * 16 < buffers.matrices.length) {
    farMatrices = new THREE.InstancedBufferAttribute(
      buffers.matrices.subarray(0, farCount * 16),
      16,
      false,
    );
    farMatrices.setUsage(THREE.StaticDrawUsage);
  }

  const materialEntries = new Map<InteractionField | null, MaterialEntry>();

  function acquireMaterial(field: InteractionField | null): MaterialEntry {
    const existing = materialEntries.get(field);
    if (existing) {
      existing.users++;
      return existing;
    }
    const material = makeTierMaterial(
      { tufts: tuftAttribute, palette, style, sunDirection },
      field,
    );
    const entry: MaterialEntry = { material, users: 1 };
    materialEntries.set(field, entry);
    return entry;
  }

  function releaseMaterial(entry: MaterialEntry): void {
    entry.users--;
    if (entry.users > 0) return;
    for (const [field, candidate] of materialEntries) {
      if (candidate === entry) materialEntries.delete(field);
    }
    entry.material.dispose();
  }

  function prepareTier(
    shape: TuftShape,
    matrices: THREE.InstancedBufferAttribute,
    instanceCount: number,
    name: string,
    initialField: InteractionField | null,
  ): TierState {
    const entry = acquireMaterial(initialField);
    const geometry = buildTuftGeometry(shape);
    const mesh = new THREE.InstancedMesh(geometry, entry.material, instanceCount);
    mesh.name = name;
    mesh.instanceMatrix = matrices;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    const tier = mesh as unknown as MutableGrassTier;
    const releaseConsumer = initialField ? initialField.retain() : null;

    const state: TierState = {
      tier,
      geometry,
      field: initialField,
      materialEntry: entry,
      releaseConsumer,
    };

    tier.mesh = tier;
    tier.setInteraction = (field: InteractionField | null | undefined): void => {
      if (disposed) return;
      const next = field ?? null;
      if (next === state.field) return;
      // Drop the old consumer first so a field losing its last consumer stops
      // uploading immediately, then attach the new one. retain() bumps the
      // deformation version, so the current CPU grid reaches the GPU with this
      // tier's first frame instead of leaving a stale upload on screen.
      if (state.releaseConsumer) {
        state.releaseConsumer();
        state.releaseConsumer = null;
      }
      const previousEntry = state.materialEntry;
      state.materialEntry = acquireMaterial(next);
      state.field = next;
      tier.material = state.materialEntry.material;
      state.releaseConsumer = next ? next.retain() : null;
      releaseMaterial(previousEntry);
    };
    Object.defineProperties(tier, {
      shape: { configurable: true, enumerable: true, value: shape },
      interaction: { configurable: true, enumerable: true, get: () => state.field },
      samplesDeformation: { configurable: true, enumerable: true, get: () => state.field !== null },
      [TIER_MARKER]: { configurable: true, value: state },
    });
    return state;
  }

  function resolveTier(target: GrassTier | 'near' | 'far'): GrassTier | null {
    if (target === 'near') return nearState.tier;
    if (target === 'far') return far ? farState?.tier ?? null : null;
    // Only tiers owned by this call carry the marker. A tier from another layer
    // is rejected so its materials cannot be swapped by the wrong owner.
    const marker = (target as unknown as Record<symbol, unknown> | null)?.[TIER_MARKER];
    return marker !== undefined && (target === nearState.tier || (farState && target === farState.tier))
      ? target
      : null;
  }

  const nearState = prepareTier(nearShape, nearMatrices, nearCount, nearName, nearField);
  const farState = farOptions
    ? prepareTier(farShape, farMatrices, farCount, farName, null)
    : null;
  const near = nearState.tier;
  const far = farState?.tier ?? null;
  const tiers: GrassTier[] = far ? [near, far] : [near];
  let disposed = false;

  return {
    near,
    far,
    layers: tiers,
    meshes: far ? [near, far] : [near],
    mesh: near,
    material: nearState.materialEntry.material,
    setInteraction(target, field): boolean {
      if (disposed) return false;
      const tier = resolveTier(target);
      if (!tier) return false;
      tier.setInteraction(field);
      return true;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const state of [nearState, farState]) {
        if (!state) continue;
        state.tier.removeFromParent();
        if (state.releaseConsumer) {
          state.releaseConsumer();
          state.releaseConsumer = null;
        }
      }
      // Each tier owns its geometry, so release both once. Instance attributes
      // belong to the caller's decoded buffers and are deliberately left alone:
      // disposing them here would break a second layer reading the same records.
      for (const state of [nearState, farState]) {
        if (!state) continue;
        state.geometry.dispose();
      }
      // Materials are shared between tiers whose effective interaction matches;
      // dispose each unique material once.
      const released = new Set<THREE.Material>();
      for (const entry of materialEntries.values()) {
        if (released.has(entry.material)) continue;
        released.add(entry.material);
        entry.material.dispose();
        entry.users = 0;
      }
      materialEntries.clear();
    },
  };
}
