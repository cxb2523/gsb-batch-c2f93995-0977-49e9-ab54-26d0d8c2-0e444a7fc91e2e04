/**
 * Unit tests for the shared sampler-name helpers.
 *
 * Covers GLSL sampler declaration extraction, uniform-name normalization,
 * uniform1i value coercion, and PBR role inference.
 */

import { describe, it, expect } from 'vitest';
import {
    extractSamplerUniformNames,
    normalizeSamplerUniformName,
    samplerUnitFromValue,
    inferSamplerTextureRole,
} from './sampler-names';

describe('extractSamplerUniformNames', () => {
    it('finds plain sampler2D declarations', () => {
        const src = `
            uniform sampler2D uAlbedo;
            uniform sampler2D uNormal;
            uniform sampler2D uMR;
        `;
        expect(extractSamplerUniformNames(src)).toEqual(['uAlbedo', 'uNormal', 'uMR']);
    });

    it('handles precision qualifiers and higher-dimensional samplers', () => {
        const src = `
            uniform lowp sampler2D uColor;
            uniform highp samplerCube uEnv;
            uniform mediump sampler3D uVol;
            uniform sampler2DArray uLayers;
        `;
        expect(extractSamplerUniformNames(src)).toEqual([
            'uColor', 'uEnv', 'uVol', 'uLayers',
        ]);
    });

    it('handles struct members and arrays', () => {
        const src = `
            struct Material { sampler2D albedoMap; sampler2D normalMap; };
            uniform Material uMaterial;
            uniform sampler2D uMaps[4];
        `;
        expect(extractSamplerUniformNames(src)).toEqual([
            'uMaps', 'uMaterial.albedoMap', 'uMaterial.normalMap',
        ]);
    });

    it('ignores commented-out declarations', () => {
        const src = `
            // uniform sampler2D uLegacy;
            /* uniform sampler2D uBlocked; */
            uniform sampler2D uReal;
        `;
        expect(extractSamplerUniformNames(src)).toEqual(['uReal']);
    });

    it('does not duplicate a name declared twice', () => {
        const src = `
            uniform sampler2D uAlbedo;
            fragment: uniform sampler2D uAlbedo;
        `;
        expect(extractSamplerUniformNames(src)).toEqual(['uAlbedo']);
    });

    it('returns an empty array for empty / non-string input', () => {
        expect(extractSamplerUniformNames('')).toEqual([]);
        expect(extractSamplerUniformNames(undefined as unknown as string)).toEqual([]);
    });
});

describe('normalizeSamplerUniformName', () => {
    it('strips array subscripts', () => {
        expect(normalizeSamplerUniformName('uMaps[3]')).toBe('uMaps');
        expect(normalizeSamplerUniformName('uMaps')).toBe('uMaps');
        expect(normalizeSamplerUniformName('uMaterial.albedoMap')).toBe('uMaterial.albedoMap');
    });
});

describe('samplerUnitFromValue', () => {
    it('accepts integer and numeric-string-free values', () => {
        expect(samplerUnitFromValue(3)).toBe(3);
        expect(samplerUnitFromValue(0)).toBe(0);
        expect(samplerUnitFromValue([2])).toBe(2);
        expect(samplerUnitFromValue(new Int32Array([5]))).toBe(5);
        expect(samplerUnitFromValue(2.9)).toBe(2);
    });

    it('rejects unusable values without throwing', () => {
        expect(samplerUnitFromValue(-1)).toBeNull();
        expect(samplerUnitFromValue(null)).toBeNull();
        expect(samplerUnitFromValue(undefined)).toBeNull();
        expect(samplerUnitFromValue(NaN)).toBeNull();
        expect(samplerUnitFromValue(Infinity)).toBeNull();
        expect(samplerUnitFromValue('3')).toBeNull();
        expect(samplerUnitFromValue([])).toBeNull();
        expect(samplerUnitFromValue(new Int32Array(0))).toBeNull();
        expect(samplerUnitFromValue({})).toBeNull();
    });
});

describe('inferSamplerTextureRole', () => {
    it('maps common PBR sampler names to roles', () => {
        expect(inferSamplerTextureRole('uAlbedo')).toBe('albedo');
        expect(inferSamplerTextureRole('uDiffuseMap')).toBe('albedo');
        expect(inferSamplerTextureRole('baseColorTexture')).toBe('albedo');
        expect(inferSamplerTextureRole('uNormalMap')).toBe('normal');
        expect(inferSamplerTextureRole('uBumpMap')).toBe('normal');
        expect(inferSamplerTextureRole('uMetallicRoughness')).toBe('metallicRoughness');
        expect(inferSamplerTextureRole('uORM')).toBe('metallicRoughness');
        expect(inferSamplerTextureRole('uRoughnessMap')).toBe('metallicRoughness');
        expect(inferSamplerTextureRole('uEmissive')).toBe('emissive');
    });

    it('does not mistake a normal map for a colour map', () => {
        expect(inferSamplerTextureRole('normalMap')).toBe('normal');
        expect(inferSamplerTextureRole('metallicRoughnessMap')).toBe('metallicRoughness');
    });

    it('returns unknown for unrecognised or empty names', () => {
        expect(inferSamplerTextureRole('uWeights')).toBe('unknown');
        expect(inferSamplerTextureRole('')).toBe('unknown');
        expect(inferSamplerTextureRole(undefined as unknown as string)).toBe('unknown');
    });

    it('uses the label as a secondary signal', () => {
        expect(inferSamplerTextureRole('', 'metallic-roughness')).toBe('metallicRoughness');
    });
});
