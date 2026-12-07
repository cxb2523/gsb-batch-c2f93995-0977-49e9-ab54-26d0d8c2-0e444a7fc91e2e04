/**
 * Unit tests for sampler-name-driven texture role resolution in
 * SceneReconstructor.
 *
 * Exercises the three required scenarios end-to-end through reconstruct():
 *  1. sampler names correctly resolve albedo/normal/metallicRoughness/emissive
 *  2. unnamed bindings fall back to texture-unit order
 *  3. a texture unit rebound between draw calls follows the latest binding
 * Plus: a sampler pointing at a never-uploaded texture, and a texture that
 * must not be placed in two roles.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { SceneReconstructor } from './scene-reconstructor';
import { BufferExtractor } from '../capture/buffer-extractor';
import { TextureExtractor } from '../capture/texture-extractor';
import { ShaderExtractor } from '../capture/shader-extractor';
import type { CapturedDrawCall, TextureBinding } from '../types';

const VERTEX_SHADER = `
    #version 300 es
    layout(location = 0) in vec3 aPosition;
    void main() { gl_Position = vec4(aPosition, 1.0); }
`;

function fragmentShader(samplers: string[]): string {
    return `
        #version 300 es
        precision mediump float;
        ${samplers.map((s) => `uniform sampler2D ${s};`).join('\n')}
        out vec4 fragColor;
        void main() { fragColor = vec4(1.0); }
    `;
}

const PROGRAM_ID = 7;

describe('SceneReconstructor texture roles', () => {
    let bufferExtractor: BufferExtractor;
    let textureExtractor: TextureExtractor;
    let shaderExtractor: ShaderExtractor;
    let reconstructor: SceneReconstructor;
    let vaoId: number;

    beforeEach(() => {
        bufferExtractor = new BufferExtractor();
        textureExtractor = new TextureExtractor();
        shaderExtractor = new ShaderExtractor();
        reconstructor = new SceneReconstructor(bufferExtractor, textureExtractor, shaderExtractor);

        // Vertex buffer + attribute so a primitive (and thus material) is built.
        bufferExtractor.captureBufferData(
            1, 0x8892 /* ARRAY_BUFFER */, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer, 0x88E4,
        );
        vaoId = 10;
        bufferExtractor.onBindVertexArray(vaoId);
        bufferExtractor.onBindBuffer(0x8892, 1);
        bufferExtractor.captureVertexAttribPointer(0, 3, 0x1406 /* FLOAT */, false, 12, 0);
    });

    function linkProgram(samplers: string[]): void {
        shaderExtractor.captureShaderSource(1, 0x8B31 /* VERTEX */, VERTEX_SHADER);
        shaderExtractor.captureShaderSource(2, 0x8B30 /* FRAGMENT */, fragmentShader(samplers));
        shaderExtractor.captureLinkProgram(PROGRAM_ID, 1, 2);
    }

    function uploadTexture(id: number): void {
        textureExtractor.captureTexImage2D(
            id, 0x0DE1 /* TEXTURE_2D */, 0, 0x8058 /* RGBA8 */, 4, 4, 0x1908, 0x1401,
            new Uint8Array(4 * 4 * 4),
        );
    }

    function makeDrawCall(
        index: number,
        bindings: Omit<TextureBinding, 'target'>[],
    ): CapturedDrawCall {
        return {
            index,
            mode: 4,
            count: 3,
            offset: 0,
            instanceCount: 1,
            programId: PROGRAM_ID,
            vaoId,
            textureBindings: bindings.map((b) => ({ ...b, target: 0x0DE1 })),
            uniformSnapshot: {},
            framebufferId: 0,
            viewport: [0, 0, 4, 4],
            depthTest: true,
            blend: false,
            cullFace: false,
            indexed: false,
            indexType: 0,
        };
    }

    it('resolves roles from sampler names regardless of unit order', () => {
        linkProgram(['uAlbedo', 'uNormal', 'uMetallicRoughness', 'uEmissive']);
        // Deliberately bind in an "unusual" unit order: normal at unit 0.
        for (const [texId, unit, name] of [
            [101, 4, 'uAlbedo'],
            [102, 0, 'uNormal'],
            [103, 2, 'uMetallicRoughness'],
            [104, 1, 'uEmissive'],
        ] as [number, number, string][]) {
            uploadTexture(texId);
            shaderExtractor.captureUniform(PROGRAM_ID, name, 'uniform1i', unit);
        }

        const dc = makeDrawCall(0, [
            { unit: 4, textureId: 101, samplerUniform: 'uAlbedo' },
            { unit: 0, textureId: 102, samplerUniform: 'uNormal' },
            { unit: 2, textureId: 103, samplerUniform: 'uMetallicRoughness' },
            { unit: 1, textureId: 104, samplerUniform: 'uEmissive' },
        ]);

        const scene = reconstructor.reconstruct([dc], 'https://example.com', 0);
        const mat = scene.materials[0];

        // Export texture slots follow first-seen unit order: 0,1,2,4 → idx 0,1,2,3.
        expect(scene.textures).toHaveLength(4);
        expect(mat.normalTextureIndex).toBe(0);     // unit 0 → tex 102
        expect(mat.emissiveTextureIndex).toBe(1);   // unit 1 → tex 104
        expect(mat.metallicRoughnessTextureIndex).toBe(2); // unit 2 → tex 103
        expect(mat.albedoTextureIndex).toBe(3);     // unit 4 → tex 101

        // The actual role→texture mapping is correct, not positional.
        expect(scene.textures[mat.normalTextureIndex!].name).toMatch(/Texture_0$/);
        expect(scene.textures[mat.albedoTextureIndex!].name).toMatch(/Texture_3$/);
    });

    it('falls back to unit order when no sampler names are available', () => {
        linkProgram(['uAlbedo', 'uNormal']);
        uploadTexture(201);
        uploadTexture(202);
        uploadTexture(203);

        const dc = makeDrawCall(0, [
            { unit: 0, textureId: 201, samplerUniform: '' },
            { unit: 1, textureId: 202, samplerUniform: '' },
            { unit: 2, textureId: 203, samplerUniform: '' },
        ]);

        const scene = reconstructor.reconstruct([dc], 'https://example.com', 0);
        const mat = scene.materials[0];

        expect(mat.albedoTextureIndex).toBe(0);
        expect(mat.normalTextureIndex).toBe(1);
        expect(mat.metallicRoughnessTextureIndex).toBe(2);
        expect(mat.emissiveTextureIndex).toBeNull();
    });

    it('follows the latest binding when a unit is rebound between draws', () => {
        linkProgram(['uAlbedo', 'uNormal']);
        uploadTexture(301);
        uploadTexture(302);

        // Draw 1: unit 0 sampled by the albedo sampler.
        const first = makeDrawCall(0, [
            { unit: 0, textureId: 301, samplerUniform: 'uAlbedo' },
        ]);
        // Application rebinds unit 0 to uNormal before draw 2.
        shaderExtractor.captureUniform(PROGRAM_ID, 'uNormal', 'uniform1i', 0);
        shaderExtractor.captureUniform(PROGRAM_ID, 'uAlbedo', 'uniform1i', 1);

        // Draw 2: unit 0 now bound to the normal sampler, unit 1 to albedo.
        const second = makeDrawCall(1, [
            { unit: 0, textureId: 302, samplerUniform: 'uNormal' },
            { unit: 1, textureId: 301, samplerUniform: 'uAlbedo' },
        ]);

        // Stale draw-time names on draw 1 must not override the newer binding.
        const scene = reconstructor.reconstruct([first, second], 'https://example.com', 0);
        const mat = scene.materials[0];

        expect(mat.albedoTextureIndex).toBe(1);  // tex 301 → unit 1 → albedo
        expect(mat.normalTextureIndex).toBe(0);  // tex 302 → unit 0 → normal
        expect(scene.textures[mat.normalTextureIndex!].name).toBe('Texture_0');
        expect(scene.textures[mat.albedoTextureIndex!].name).toBe('Texture_1');
    });

    it('never assigns the same texture to two roles', () => {
        linkProgram(['uAlbedo', 'uNormal']);
        uploadTexture(401);

        const dc = makeDrawCall(0, [
            { unit: 0, textureId: 401, samplerUniform: 'uAlbedo' },
            { unit: 1, textureId: 401, samplerUniform: 'uNormal' },
        ]);

        const scene = reconstructor.reconstruct([dc], 'https://example.com', 0);
        const mat = scene.materials[0];
        const roles = [
            mat.albedoTextureIndex, mat.normalTextureIndex,
            mat.metallicRoughnessTextureIndex, mat.emissiveTextureIndex,
        ].filter((v): v is number => v !== null);

        expect(scene.textures).toHaveLength(1);
        expect(new Set(roles).size).toBe(roles.length);
        expect(roles).toEqual([0]);
    });

    it('ignores a sampler pointing at a never-uploaded texture', () => {
        linkProgram(['uAlbedo', 'uNormal']);
        uploadTexture(501);
        // Texture 502 is bound but never uploaded (no pixel data captured).

        const dc = makeDrawCall(0, [
            { unit: 0, textureId: 502, samplerUniform: 'uAlbedo' },
            { unit: 1, textureId: 501, samplerUniform: 'uNormal' },
        ]);

        // Must not throw, and the unuploaded texture must not claim a role.
        const scene = reconstructor.reconstruct([dc], 'https://example.com', 0);
        const mat = scene.materials[0];

        expect(scene.textures).toHaveLength(1);
        expect(mat.normalTextureIndex).toBe(0);
        // The unuploaded albedo sampler cannot claim a role; the normal map is
        // recognised by name and must not be demoted into albedo.
        expect(mat.albedoTextureIndex).toBeNull();
    });

    it('resolves roles from the program sampler table when bindings are unnamed', () => {
        linkProgram(['uAlbedo', 'uNormal']);
        uploadTexture(601);
        uploadTexture(602);
        // Capture produced no draw-time sampler names (legacy format), but the
        // extractor knows the live sampler→unit table.
        shaderExtractor.captureUniform(PROGRAM_ID, 'uNormal', 'uniform1i', 0);
        shaderExtractor.captureUniform(PROGRAM_ID, 'uAlbedo', 'uniform1i', 1);

        const dc = makeDrawCall(0, [
            { unit: 0, textureId: 601, samplerUniform: '' },
            { unit: 1, textureId: 602, samplerUniform: '' },
        ]);

        const scene = reconstructor.reconstruct([dc], 'https://example.com', 0);
        const mat = scene.materials[0];

        // unit 0 → uNormal (tex 601 → export 0), unit 1 → uAlbedo (tex 602 → 1)
        expect(mat.normalTextureIndex).toBe(0);
        expect(mat.albedoTextureIndex).toBe(1);
    });

    it('does not throw when a draw call has no texture bindings', () => {
        linkProgram(['uAlbedo']);
        const dc = makeDrawCall(0, []);

        const scene = reconstructor.reconstruct([dc], 'https://example.com', 0);
        const mat = scene.materials[0];

        expect(mat.albedoTextureIndex).toBeNull();
        expect(mat.normalTextureIndex).toBeNull();
        expect(scene.textures).toHaveLength(0);
    });
});
