/**
 * Unit tests for WebGLHook's sampler-name annotation of texture bindings.
 *
 * The hook is exercised without install() (no DOM needed): program shader
 * declarations, uniform1i bindings and texture-unit state are driven directly
 * through the public tracking maps and helpers.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { WebGLHook } from './webgl-hook';

const VS = `#version 300 es
layout(location = 0) in vec3 aPosition;
void main() { gl_Position = vec4(aPosition, 1.0); }`;

function fs(samplers: string[]): string {
    return `#version 300 es
precision mediump float;
${samplers.map((s) => `uniform sampler2D ${s};`).join('\n')}
out vec4 fragColor;
void main() { fragColor = vec4(1.0); }`;
}

describe('WebGLHook texture binding sampler names', () => {
    let hook: WebGLHook;

    beforeEach(() => {
        hook = new WebGLHook();
    });

    function declareProgram(pid: number, samplers: string[]): void {
        hook.shaderSources.set(100 + pid, VS);
        hook.shaderSources.set(200 + pid, fs(samplers));
        hook.programSamplerNames.set(pid, new Set(samplers));
        hook.programShaderStages.set(pid, { vsId: 100 + pid, fsId: 200 + pid });
    }

    function bindTexture(unit: number, texId: number): void {
        if (!hook.textureBindings.has(unit)) hook.textureBindings.set(unit, new Map());
        hook.textureBindings.get(unit)!.set(0x0DE1 /* TEXTURE_2D */, texId);
    }

    it('annotates each texture unit with the sampler bound for the program', () => {
        declareProgram(1, ['uAlbedo', 'uNormal']);
        bindTexture(0, 11);
        bindTexture(1, 22);

        hook.recordSamplerUnit(1, 1, 'uAlbedo', 0);
        hook.recordSamplerUnit(1, 1, 'uNormal', 1);

        const bindings = hook.getActiveTextureBindings(1);
        expect(bindings).toEqual([
            { unit: 0, target: 0x0DE1, textureId: 11, samplerUniform: 'uAlbedo' },
            { unit: 1, target: 0x0DE1, textureId: 22, samplerUniform: 'uNormal' },
        ]);
    });

    it('leaves units without a sampler name as empty strings', () => {
        declareProgram(1, ['uAlbedo']);
        bindTexture(0, 11);
        bindTexture(5, 55);
        hook.recordSamplerUnit(1, 1, 'uAlbedo', 0);

        const bindings = hook.getActiveTextureBindings(1);
        expect(bindings.find((b) => b.unit === 5)!.samplerUniform).toBe('');
    });

    it('follows the latest sampler when the same unit is rebound', () => {
        declareProgram(1, ['uAlbedo', 'uNormal']);
        bindTexture(0, 11);
        hook.recordSamplerUnit(1, 1, 'uAlbedo', 0);
        expect(hook.getSamplerNameForUnit(1, 0)).toBe('uAlbedo');

        hook.recordSamplerUnit(1, 1, 'uNormal', 0);
        expect(hook.getSamplerNameForUnit(1, 0)).toBe('uNormal');
        expect(hook.getActiveTextureBindings(1)[0].samplerUniform).toBe('uNormal');
    });

    it('rejects uniform names that the program does not declare as samplers', () => {
        declareProgram(1, ['uAlbedo']);
        // uNormal belongs to a different program; feeding it to program 1
        // must not fabricate a mapping.
        hook.recordSamplerUnit(1, 1, 'uNormal', 0);
        expect(hook.getSamplerUnitMap(1).size).toBe(0);
    });

    it('keeps program tables isolated', () => {
        declareProgram(1, ['uAlbedo']);
        declareProgram(2, ['uColor']);
        hook.recordSamplerUnit(1, 1, 'uAlbedo', 0);
        hook.recordSamplerUnit(2, 2, 'uColor', 0);

        expect(hook.getSamplerNameForUnit(1, 0)).toBe('uAlbedo');
        expect(hook.getSamplerNameForUnit(2, 0)).toBe('uColor');
        expect(hook.getSamplerNameForUnit(3, 0)).toBe('');
    });

    it('excludes deleted (0) texture bindings and does not throw', () => {
        bindTexture(0, 0);
        bindTexture(1, 3);
        const bindings = hook.getActiveTextureBindings(1);
        expect(bindings).toHaveLength(1);
        expect(bindings[0]).toMatchObject({ unit: 1, textureId: 3, samplerUniform: '' });
    });

    it('invalidates sampler state on relink', () => {
        declareProgram(1, ['uAlbedo', 'uNormal']);
        bindTexture(0, 11);
        hook.recordSamplerUnit(1, 1, 'uAlbedo', 0);
        expect(hook.getSamplerNameForUnit(1, 0)).toBe('uAlbedo');

        // Simulate what the linkProgram wrapper does on relink.
        (hook as unknown as { invalidateProgram(id: number): void }).invalidateProgram(1);

        expect(hook.getSamplerNameForUnit(1, 0)).toBe('');
        expect(hook.getActiveTextureBindings(1)[0].samplerUniform).toBe('');
    });

    it('resetIds clears sampler state between sessions', () => {
        declareProgram(1, ['uAlbedo']);
        bindTexture(0, 11);
        hook.recordSamplerUnit(1, 1, 'uAlbedo', 0);

        hook.resetIds();

        expect(hook.getSamplerNameForUnit(1, 0)).toBe('');
        expect(hook.getActiveTextureBindings(1)).toHaveLength(0);
        expect(hook.programSamplerNames.size).toBe(0);
    });
});
