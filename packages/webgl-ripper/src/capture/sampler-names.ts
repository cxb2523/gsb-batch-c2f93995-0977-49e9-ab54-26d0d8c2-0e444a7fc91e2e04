/**
 * Pure helpers for sampler-uniform name handling.
 *
 * Kept free of DOM/WebGL dependencies so the interception layer and the
 * shader extractor can share one implementation (and so it is unit-testable
 * in a plain Node environment).
 */

/** Maximum GLSL snippet length analysed (protects against runaway regexes). */
const MAX_ANALYSIS_LENGTH = 100_000;

function stripComments(source: string): string {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/\/\/[^\n]*/g, ' ');
}

/**
 * Extract sampler uniform declarations from a GLSL source snippet.
 *
 * Handles precision qualifiers, struct members (`material.albedoMap`),
 * arrays (`u_maps[4]`), and `samplerExternalOES`. Comments are stripped
 * first so a commented-out declaration cannot poison role inference.
 */
export function extractSamplerUniformNames(source: string): string[] {
    if (typeof source !== 'string' || source.length === 0) return [];
    const src = source.length > MAX_ANALYSIS_LENGTH
        ? source.slice(0, MAX_ANALYSIS_LENGTH)
        : source;

    const clean = stripComments(src);
    const samplers: string[] = [];

    // 1) Direct uniform sampler declarations: `uniform sampler2D uAlbedo;`
    const uniformRegex = /uniform\s+(?:lowp\s+|mediump\s+|highp\s+)?sampler[A-Za-z0-9_]*\s+([A-Za-z_]\w*(?:\.\w+)*)/g;
    let match: RegExpExecArray | null;
    while ((match = uniformRegex.exec(clean)) !== null) {
        const name = match[1];
        if (!samplers.includes(name)) samplers.push(name);
    }

    // 2) Sampler fields inside a struct, surfaced as `<instance>.<member>`
    //    by getUniformLocation (e.g. `uniform Material uMaterial;` + field
    //    `sampler2D albedoMap;`).
    const structRegex = /struct\s+([A-Za-z_]\w*)\s*\{([\s\S]*?)\}/g;
    const structFields = new Map<string, string[]>();
    while ((match = structRegex.exec(clean)) !== null) {
        const structName = match[1];
        // Fields may share a line ("sampler2D a; sampler2D b;"), so split on
        // the terminating semicolon instead of relying on line anchors.
        const fields: string[] = [];
        for (const decl of match[2].split(';')) {
            const fieldMatch = /^\s*(?:lowp\s+|mediump\s+|highp\s+)?sampler[A-Za-z0-9_]*\s+([A-Za-z_]\w*)\s*$/.exec(decl);
            if (fieldMatch) fields.push(fieldMatch[1]);
        }
        if (fields.length > 0) structFields.set(structName, fields);
    }

    if (structFields.size > 0) {
        const instanceRegex = /uniform\s+([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*;/g;
        while ((match = instanceRegex.exec(clean)) !== null) {
            const fields = structFields.get(match[1]);
            if (!fields) continue;
            for (const field of fields) {
                const name = `${match[2]}.${field}`;
                if (!samplers.includes(name)) samplers.push(name);
            }
        }
    }

    return samplers;
}

/**
 * Normalize a sampler uniform name as returned by getUniformLocation.
 * Array elements are reported as `u_maps[0]`; the declaration (and therefore
 * the sampler-unit map key) is the base name `u_maps`.
 */
export function normalizeSamplerUniformName(name: string): string {
    if (typeof name !== 'string') return '';
    return name.split('[')[0];
}

/**
 * Read a texture unit from the value passed to uniform1i / uniform1iv.
 * Returns null when the value is not a usable, non-negative integer.
 */
export function samplerUnitFromValue(value: unknown): number | null {
    let raw: unknown = value;

    if (ArrayBuffer.isView(value)) {
        const view = value as unknown as { length: number; [index: number]: number };
        if (view.length === 0) return null;
        raw = view[0];
    } else if (Array.isArray(value)) {
        if (value.length === 0) return null;
        raw = value[0];
    }

    if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
    const unit = Math.trunc(raw);
    return unit >= 0 ? unit : null;
}

export type SamplerTextureRole = 'albedo' | 'normal' | 'metallicRoughness' | 'emissive' | 'unknown';

/**
 * Infer a PBR texture role from a sampler uniform name (and optional label
 * derived from the texture's pixel format).
 *
 * Order matters: "normalmap" must not fall through to the generic "map",
 * and "metallicRoughnessMap" must win over a bare "map" suffix.
 */
export function inferSamplerTextureRole(uniformName: string, label = ''): SamplerTextureRole {
    // Score the sampler *name* and the texture *label* independently: a label
    // of "unknown" contributes nothing, and a strong name signal must not be
    // overridden by a weak/generic label.
    const fromName = inferRoleFromText(uniformName ?? '');
    if (fromName !== 'unknown') return fromName;
    return inferRoleFromText(label ?? '');
}

function inferRoleFromText(text: string): SamplerTextureRole {
    const name = text.toLowerCase();
    if (name.trim() === '' || name.includes('unknown')) return 'unknown';

    // Emissive before generic colour words.
    if (/emissi|emission|glow|self.?illum/.test(name)) return 'emissive';
    // Normal map — check before albedo so "normalMap" isn't read as a map.
    if (/normal|bumpmap|bump|nrm|normalmap/.test(name)) return 'normal';
    // Metallic-roughness / ORM / specular workflows.
    if (/metallic|metalness|roughness|orm|\bmr\b|mr.?map|specular|gloss/.test(name)) return 'metallicRoughness';
    // Albedo / diffuse / base colour.
    if (/albedo|albedomap|diffuse|base.?colou?r|color.?map|colour.?map|\bcolor\b|\bcolour\b|s_?color|s_?albedo|s_?diffuse/.test(name)) return 'albedo';

    return 'unknown';
}
