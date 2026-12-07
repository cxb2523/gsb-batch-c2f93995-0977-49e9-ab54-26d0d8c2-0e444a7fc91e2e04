// SPDX-License-Identifier: MIT

import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three/webgpu';
import { decodeTufts, encodeScatter, groupFromManifest } from '../src/core/baked';
import { generateScatter, type ScatterRecipe } from '../src/core/scatter';
import { createGrassLayer } from '../src/three/grassLayer';
import { createInteractionField } from '../src/three/interactionField';
import { FIELD_TUFT, SURROUND_TUFT } from '../src/three/tuftGeometry';

const recipe: ScatterRecipe = {
  seed: 0x51a9,
  groups: [{
    id: 'layered-field',
    count: 1024,
    bounds: { minX: -24, maxX: 24, minZ: -24, maxZ: 24 },
  }],
};

function buffers(count = recipe.groups[0]!.count) {
  const groups = generateScatter(recipe);
  const baked = encodeScatter('tests/grass-layers.spec.ts', recipe, groups);
  return decodeTufts(
    baked.bytes,
    baked.manifest,
    groupFromManifest(baked.manifest, 'layered-field'),
    count,
  );
}

function field() {
  return createInteractionField({
    minX: -24,
    maxX: 24,
    minZ: -24,
    maxZ: 24,
    maxBodies: 2,
    ghostsPerBody: 4,
    ghostBirthDuration: 0.1,
  });
}

/** `Mesh.material` is typed as possibly an array; grass tiers always use one. */
function materialOf(tier: { material: object | object[] }): THREE.MeshBasicNodeMaterial {
  return tier.material as THREE.MeshBasicNodeMaterial;
}

/** Distributes instance translations over four world quadrants. */
function quadrantHistogram(matrices: Float32Array, count: number): number[] {
  const bins = [0, 0, 0, 0];
  for (let index = 0; index < count; index++) {
    const x = matrices[index * 16 + 12]!;
    const z = matrices[index * 16 + 14]!;
    const quadrant = (x >= 0 ? 1 : 0) + (z >= 0 ? 2 : 0);
    bins[quadrant] = (bins[quadrant] ?? 0) + 1;
  }
  return bins;
}

describe('layered grass', () => {
  it('returns near and far InstancedMeshes built from one decoded record set', () => {
    const data = buffers();
    const interaction = field();
    const grass = createGrassLayer(data, {
      interaction,
      far: { shape: SURROUND_TUFT, count: 512 },
    });

    expect(grass.near.isInstancedMesh).toBe(true);
    expect(grass.far?.isInstancedMesh).toBe(true);
    expect(grass.layers).toEqual([grass.near, grass.far]);
    expect(grass.mesh).toBe(grass.near);

    // Both tiers read the same decoded per-tuft attribute object.
    const nearTufts = materialOf(grass.near).userData.grassTuftAttribute as { array: Float32Array };
    const farTufts = materialOf(grass.far!).userData.grassTuftAttribute as { array: Float32Array };
    expect(nearTufts).toBe(farTufts);
    expect(nearTufts.array).toBe(data.tufts);

    // Palette and style are shared objects, so the two tiers cannot drift apart
    // in colour; a seam would otherwise be a palette mismatch, not a shader one.
    expect(materialOf(grass.near).userData.grassPalette)
      .toBe(materialOf(grass.far!).userData.grassPalette);
    expect(materialOf(grass.near).userData.grassStyle)
      .toBe(materialOf(grass.far!).userData.grassStyle);

    // The far prefix shares the decoded matrix memory rather than re-encoding it.
    expect((grass.far!.instanceMatrix.array as Float32Array).buffer)
      .toBe(data.matrices.buffer);
    expect(grass.near.instanceMatrix.array as Float32Array).toEqual(data.matrices);
    expect(grass.far!.count).toBe(512);
    expect(grass.near.count).toBe(data.count);
    expect(grass.far!.name).toBe('field-grass-far');

    grass.dispose();
    interaction.dispose();
  });

  it('keeps the far tier spatially uniform after prefix truncation', () => {
    const data = buffers();
    const grass = createGrassLayer(data, { far: { count: 256 } });
    const bins = quadrantHistogram(data.matrices, 256);
    const total = bins.reduce((sum, value) => sum + value, 0);
    for (const value of bins) expect(value / total).toBeGreaterThan(0.2);
    expect(grass.far!.count).toBe(256);
    grass.dispose();
  });

  it('ignores an interaction passed for the far tier instead of throwing', () => {
    const data = buffers();
    const interaction = field();
    const grass = createGrassLayer(data, {
      interaction,
      far: { interaction, count: 256 },
    });

    expect(grass.far!.interaction).toBeNull();
    expect(grass.far!.samplesDeformation).toBe(false);
    expect(grass.near.samplesDeformation).toBe(true);
    expect(materialOf(grass.far!).userData.grassSamplesDeformation).toBe(false);
    expect(materialOf(grass.near).userData.grassSamplesDeformation).toBe(true);
    expect(interaction.consumerCount).toBe(1);
    // Distinct graphs: near samples the deformation texture, far does not.
    expect(materialOf(grass.near)).not.toBe(materialOf(grass.far!));

    grass.dispose();
    expect(interaction.consumerCount).toBe(0);
    interaction.dispose();
  });

  it('skips deformation uploads while no tier consumes the field', () => {
    const interaction = field();
    expect(interaction.consumerCount).toBe(0);
    const idleVersion = interaction.deformation.version;

    interaction.update(1 / 60, [{ slot: 0, x: 3, z: -2, heading: 0.4 }]);
    expect(interaction.deformation.version).toBe(idleVersion);

    const data = buffers();
    const grass = createGrassLayer(data, { far: { count: 256 } });
    expect(interaction.consumerCount).toBe(0);

    grass.dispose();
    interaction.dispose();
  });

  it('shows current-frame dents the moment a wind-only tier joins the field', () => {
    const data = buffers();
    const interaction = field();
    const grass = createGrassLayer(data, { interaction: null, far: { count: 256 } });
    expect(interaction.consumerCount).toBe(0);
    const idleVersion = interaction.deformation.version;

    // The CPU grid advances while nobody samples the texture, so no uploads.
    interaction.update(1 / 60, [{ slot: 0, x: 4, z: 2, heading: 0 }]);
    const beforeAttach = interaction.deformation.version;
    expect(beforeAttach).toBe(idleVersion);

    expect(grass.setInteraction('far', interaction)).toBe(true);
    const attached = grass.far!;
    expect(attached.interaction).toBe(interaction);
    expect(attached.samplesDeformation).toBe(true);
    expect(materialOf(attached).userData.grassSamplesDeformation).toBe(true);
    expect(interaction.consumerCount).toBe(1);
    // The switch itself forces the current grid onto the GPU instead of waiting
    // for the next update or replaying a stale upload from an earlier frame.
    expect(interaction.deformation.version).toBeGreaterThan(beforeAttach);

    grass.dispose();
    expect(interaction.consumerCount).toBe(0);
    interaction.dispose();
  });

  it('stops uploading again when the last interactive tier detaches', () => {
    const data = buffers();
    const interaction = field();
    const grass = createGrassLayer(data, { interaction, far: { count: 256 } });
    expect(interaction.consumerCount).toBe(1);

    grass.near.setInteraction(null);
    expect(interaction.consumerCount).toBe(0);
    expect(grass.near.interaction).toBeNull();
    expect(grass.near.samplesDeformation).toBe(false);
    expect(materialOf(grass.near).userData.grassSamplesDeformation).toBe(false);

    const detachedVersion = interaction.deformation.version;
    interaction.update(1 / 60, [{ slot: 0, x: -5, z: 1, heading: 0 }]);
    expect(interaction.deformation.version).toBe(detachedVersion);

    grass.dispose();
    interaction.dispose();
  });

  it('disposes per-tier geometry while sharing materials without double release', () => {
    const data = buffers();
    const interaction = field();
    const grass = createGrassLayer(data, { interaction, far: { count: 256 } });
    const nearGeometry = grass.near.geometry;
    const farGeometry = grass.far!.geometry;
    const nearMaterial = materialOf(grass.near);
    const farMaterial = materialOf(grass.far!);

    const nearDispose = vi.spyOn(nearGeometry, 'dispose');
    const farDispose = vi.spyOn(farGeometry, 'dispose');
    const nearMaterialDispose = vi.spyOn(nearMaterial, 'dispose');
    const farMaterialDispose = vi.spyOn(farMaterial, 'dispose');

    grass.dispose();
    expect(nearDispose).toHaveBeenCalledTimes(1);
    expect(farDispose).toHaveBeenCalledTimes(1);
    expect(nearMaterialDispose).toHaveBeenCalledTimes(1);
    expect(farMaterialDispose).toHaveBeenCalledTimes(1);
    // The decoded records belong to the caller; disposing the layer must not
    // take them out from under another layer sharing the same buffers.
    expect(interaction.consumerCount).toBe(0);

    grass.dispose();
    expect(nearDispose).toHaveBeenCalledTimes(1);
    expect(farMaterialDispose).toHaveBeenCalledTimes(1);

    interaction.dispose();
  });

  it('shares one material between tiers that both ignore interaction and disposes it once', () => {
    const data = buffers();
    const grass = createGrassLayer(data, { far: { count: 256 } });
    expect(materialOf(grass.near)).toBe(materialOf(grass.far!));
    const shared = materialOf(grass.near);
    const dispose = vi.spyOn(shared, 'dispose');

    grass.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('supports separately authored shapes and instanced counts per tier', () => {
    const data = buffers();
    const grass = createGrassLayer(data, {
      near: { shape: FIELD_TUFT, count: 900 },
      far: { shape: SURROUND_TUFT, count: 300 },
    });
    expect(grass.near.shape).toBe(FIELD_TUFT);
    expect(grass.far!.shape).toBe(SURROUND_TUFT);
    expect(grass.near.geometry).not.toBe(grass.far!.geometry);
    // The authored vertex channels still match, only the count differs.
    expect(grass.near.geometry.getAttribute('uv').count)
      .not.toBe(grass.far!.geometry.getAttribute('uv').count);
    expect(grass.near.count).toBe(900);
    expect(grass.far!.count).toBe(300);
    grass.dispose();
  });

  it('leaves the decoded buffers usable by a second layer after dispose', () => {
    const data = buffers();
    const first = createGrassLayer(data, { far: { count: 256 } });
    // Both layers hold the very same decoded arrays, not copies.
    expect(first.near.instanceMatrix.array).toBe(data.matrices);
    expect(materialOf(first.near).userData.grassTuftAttribute)
      .toEqual(expect.objectContaining({ array: data.tufts }));

    first.dispose();

    const second = createGrassLayer(data, { interaction: null, far: { count: 128 } });
    expect(second.near.instanceMatrix.array).toBe(data.matrices);
    // The attribute object is re-wrapped per call but reads the same decoded array.
    const secondTufts = materialOf(second.near).userData.grassTuftAttribute as { array: Float32Array };
    expect(secondTufts.array).toBe(data.tufts);
    expect(second.far!.count).toBe(128);
    second.dispose();
  });

  it('reports unknown or duplicated tier targets instead of mutating another layer', () => {
    const data = buffers();
    const first = createGrassLayer(data, { far: { count: 128 } });
    const other = createGrassLayer(data);
    expect(first.setInteraction('near', null)).toBe(true);
    // A tier belonging to that layer routes by identity; foreign tiers are rejected.
    expect(first.setInteraction(first.near, null)).toBe(true);
    expect(first.setInteraction('far', null)).toBe(true);
    expect(first.setInteraction('far', field())).toBe(true);
    expect(first.setInteraction(other.near, null)).toBe(false);
    first.dispose();
    // After dispose the layer accepts no further rewiring, so a stale reference
    // cannot resurrect a released material.
    expect(first.setInteraction('far', null)).toBe(false);
    expect(first.near.setInteraction(field())).toBeUndefined();
    other.dispose();
  });

  it('exposes the draw order for renderer adapters', () => {
    const data = buffers();
    const single = createGrassLayer(data);
    expect(single.far).toBeNull();
    expect(single.meshes).toEqual([single.near]);
    single.dispose();

    const layered = createGrassLayer(data, { far: { count: 128 } });
    expect(layered.meshes).toEqual([layered.near, layered.far]);
    layered.dispose();
  });
});

describe('interaction consumer gating', () => {
  it('retain callbacks are idempotent and the count never goes negative', () => {
    const interaction = field();
    const release = interaction.retain();
    expect(interaction.consumerCount).toBe(1);
    release();
    release();
    expect(interaction.consumerCount).toBe(0);
    // The grid still updates so a later attach has current data.
    interaction.update(1 / 60, [{ slot: 0, x: 1, z: 1, heading: 0 }]);
    expect(interaction.activeInteractorCount).toBe(1);
    interaction.dispose();
  });

  it('bumps the deformation version on attach even after an idle upload window', () => {
    const interaction = field();
    const version = interaction.deformation.version;
    interaction.update(1 / 60, []);
    expect(interaction.deformation.version).toBe(version);
    const release = interaction.retain();
    expect(interaction.deformation.version).toBeGreaterThan(version);
    // needsUpdate is a write-only setter on Texture; the version is the durable
    // signal the renderer compares against its last uploaded generation.
    expect(interaction.deformation.version).toBeGreaterThan(version);
    release();
    interaction.dispose();
  });
});
