/**
 * Unit tests for ShaderExtractor's sampler→texture-unit tracking.
 *
 * Covers: name→unit mapping from uniform1i, latest-binding-wins on unit
 * rebind, invalidation on relink, cross-program name isolation, and
 * rejection of non-sampler uniform1i values.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ShaderExtractor } from './shader-extractor';
const VS = `
    #version 300 es
    layout(location = 0) in vec3 aPosition;
    layout(location = 3) in vec2 aUv;
    out vec2 vUv;
    void main() { vUv = aUv; gl_Position = vec4(aPosition, 1.0); }
`;

function fragmentSource(samplers: string[]): string {
    return `
        #version 300 es
        precision mediump float;
        in vec2 vUv;
        ${samplers.map((s) => `uniform sampler2D ${s};`).join('\n')}
        out vec4 fragColor;
        void main() { fragColor = texture(${samplers[0] ?? 'x'}, vUv); }
    `;
}

describe('ShaderExtractor sampler tracking', () => {
    let extractor: ShaderExtractor;

    beforeEach(() => {
        extractor = new ShaderExtractor();
    });

    function linkProgram(pid: number, samplers: string[]): void {
        extractor.captureShaderSource(100 + pid, 0x8B31 /* VERTEX */, VS);
        extractor.captureShaderSource(200 + pid, 0x8B30 /* FRAGMENT */, fragmentSource(samplers));
        extractor.captureLinkProgram(pid, 100 + pid, 200 + pid);
    }

    it('records a sampler→unit mapping from uniform1i', () => {
        linkProgram(1, ['uAlbedo', 'uNormal', 'uMR', 'uEmissive']);

        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', 0);
        extractor.captureUniform(1, 'uNormal', 'uniform1i', 1);
        extractor.captureUniform(1, 'uMR', 'uniform1i', 2);
        extractor.captureUniform(1, 'uEmissive', 'uniform1i', 3);

        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('uAlbedo');
        expect(extractor.getSamplerNameForUnit(1, 1)).toBe('uNormal');
        expect(extractor.getSamplerNameForUnit(1, 2)).toBe('uMR');
        expect(extractor.getSamplerNameForUnit(1, 3)).toBe('uEmissive');
        expect(Array.from(extractor.getSamplerUnitMap(1).entries()))
            .toEqual([[0, 'uAlbedo'], [1, 'uNormal'], [2, 'uMR'], [3, 'uEmissive']]);
    });

    it('follows the newest binding when a texture unit is rebound', () => {
        linkProgram(1, ['uAlbedo', 'uNormal']);

        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', 0);
        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('uAlbedo');

        // uNormal is now bound to the same unit — that binding must win.
        extractor.captureUniform(1, 'uNormal', 'uniform1i', 0);
        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('uNormal');

        // Rebinding again follows the latest sampler.
        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', 0);
        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('uAlbedo');
    });

    it('swaps two samplers across units', () => {
        linkProgram(1, ['uAlbedo', 'uNormal']);
        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', 0);
        extractor.captureUniform(1, 'uNormal', 'uniform1i', 1);

        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', 1);
        extractor.captureUniform(1, 'uNormal', 'uniform1i', 0);

        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('uNormal');
        expect(extractor.getSamplerNameForUnit(1, 1)).toBe('uAlbedo');
    });

    it('ignores non-sampler uniform1i calls (no bogus role)', () => {
        linkProgram(1, ['uAlbedo']);
        // uLayer is declared as a plain int in the shader, not a sampler.
        const prog = extractor.getProgram(1)!;
        prog.fragmentShader.source += '\nuniform int uLayer;';

        extractor.captureUniform(1, 'uLayer', 'uniform1i', 2);
        extractor.captureUniform(1, 'uMissingSampler', 'uniform1i', 3);

        expect(extractor.getSamplerNameForUnit(1, 2)).toBe('');
        expect(extractor.getSamplerNameForUnit(1, 3)).toBe('');
        expect(extractor.getSamplerUnitMap(1).size).toBe(0);
    });

    it('ignores invalid texture unit values without throwing', () => {
        linkProgram(1, ['uAlbedo']);
        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', -1);
        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', NaN);
        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', null);
        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('');
    });

    it('keeps sampler tables separate per program', () => {
        linkProgram(1, ['uAlbedo', 'uNormal']);
        linkProgram(2, ['uColor', 'uHeight']);

        // Same uniform *name* can exist in two programs at different units.
        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', 0);
        extractor.captureUniform(2, 'uColor', 'uniform1i', 0);
        extractor.captureUniform(2, 'uAlbedo', 'uniform1i', 5);

        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('uAlbedo');
        expect(extractor.getSamplerNameForUnit(2, 0)).toBe('uColor');
        // uAlbedo is not declared by program 2, so its binding is rejected.
        expect(extractor.getSamplerNameForUnit(2, 5)).toBe('');
    });

    it('invalidates sampler bindings when a program is relinked', () => {
        linkProgram(1, ['uAlbedo', 'uNormal']);
        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', 0);
        extractor.captureUniform(1, 'uNormal', 'uniform1i', 1);
        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('uAlbedo');

        // Relink with a modified fragment shader (same program id).
        extractor.captureShaderSource(201, 0x8B30, fragmentSource(['uNormalOnly']));
        extractor.captureLinkProgram(1, 101, 201);

        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('');
        expect(extractor.getSamplerNameForUnit(1, 1)).toBe('');
        expect(extractor.getSamplerUnitMap(1).size).toBe(0);

        // New bindings after the relink are accepted.
        extractor.captureUniform(1, 'uNormalOnly', 'uniform1i', 4);
        expect(extractor.getSamplerNameForUnit(1, 4)).toBe('uNormalOnly');
    });

    it('supports sampler arrays reported with a subscript', () => {
        linkProgram(1, ['uMaps']);
        extractor.captureUniform(1, 'uMaps[0]', 'uniform1i', 2);
        expect(extractor.getSamplerNameForUnit(1, 2)).toBe('uMaps');
    });

    it('clears sampler state', () => {
        linkProgram(1, ['uAlbedo']);
        extractor.captureUniform(1, 'uAlbedo', 'uniform1i', 0);
        extractor.clear();
        expect(extractor.getSamplerNameForUnit(1, 0)).toBe('');
        expect(extractor.getProgram(1)).toBeUndefined();
    });
});
