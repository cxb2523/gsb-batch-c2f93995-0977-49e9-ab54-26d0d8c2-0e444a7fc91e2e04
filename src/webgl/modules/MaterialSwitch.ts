import { ContextModule } from 'three-start'
import type { Material, Mesh, Texture } from 'three/webgpu'

import { ScaleMaterial } from '../materials/scale'
import { NormalMaterial } from '../materials/normal'
import { MatcapMaterial } from '../materials/matcap'

/**
 * The three switchable materials for the spinning cube.
 *
 * Every entry is a module-level singleton that is shared with other meshes
 * (NormalMaterial is also used by the floor and the physics sphere,
 * MatcapMaterial by Suzanne). The switcher only swaps `mesh.material`
 * references — it never clones, rebuilds the geometry, or disposes the
 * shared materials.
 */
export type MaterialId = 'scale' | 'normal' | 'matcap'

interface MaterialEntry {
  readonly id: MaterialId
  /** Exact name shown in the top-right HUD and used by the debug API. */
  readonly label: string
  readonly material: Material
  readonly keyCode: string
}

export const MATERIAL_ENTRIES: readonly MaterialEntry[] = [
  { id: 'scale', label: 'Scale', material: ScaleMaterial, keyCode: 'Digit1' },
  { id: 'normal', label: 'Normal', material: NormalMaterial, keyCode: 'Digit2' },
  { id: 'matcap', label: 'Matcap', material: MatcapMaterial, keyCode: 'Digit3' },
] as const

const KEY_TO_ID: ReadonlyMap<string, MaterialId> = new Map<
  string,
  MaterialId
>(
  MATERIAL_ENTRIES.flatMap((entry) => [
    [entry.keyCode, entry.id] as const,
    [`Numpad${entry.keyCode.slice('Digit'.length)}`, entry.id] as const,
  ]),
)

export interface MaterialSwitchState {
  /** The latest user selection (the only selection the queue keeps). */
  requested: MaterialId
  /** The material currently assigned to the cube. */
  applied: MaterialId
  /** Whether the asynchronous Matcap texture has arrived. */
  matcapReady: boolean
  /** True while a Matcap selection is waiting for its texture. */
  pending: boolean
  meshUuid: string | null
  geometryUuid: string | null
  materialUuid: string | null
  materialType: string | null
  /** Dispose calls observed on the shared singleton materials/textures (audit). */
  disposeLog: string[]
}

declare global {
  interface Window {
    /** Debug/verification handle: `window.__materialSwitch.select('matcap')`. */
    __materialSwitch?: {
      select: (id: MaterialId) => void
      getState: () => MaterialSwitchState
    }
  }
}

/**
 * Keyboard-driven material switcher for the rotating cube.
 *
 * Concurrency model
 * -----------------
 * The Matcap material depends on a texture that is loaded asynchronously.
 * A Matcap request made before the texture is ready is queued as a single
 * `requested` slot: every new key press overwrites it, so rapid presses only
 * keep the LAST choice. When the texture resolves, the singleton Matcap
 * material receives the texture (and is recompiled via `needsUpdate` if it
 * was already rendered with the procedural fallback) and the latest
 * selection is applied exactly once. There is no per-press async load, so a
 * stale callback can never overwrite a newer selection.
 */
export class MaterialSwitchModule extends ContextModule {
  private hudRoot!: HTMLDivElement
  private nameEl!: HTMLSpanElement
  private statusEl!: HTMLSpanElement
  private chips = new Map<MaterialId, HTMLButtonElement>()

  private cube: Mesh | null = null

  private requested: MaterialId = 'scale'
  private applied: MaterialId = 'scale'
  private matcapReady = false
  private pending = false
  private destroyed = false

  private disposeLog: string[] = []
  private disposeAudited = new WeakSet<object>()

  onAwake(): void {
    this.createHud()
    window.addEventListener('keydown', this.handleKeyDown)
    window.__materialSwitch = {
      select: (id) => this.select(id),
      getState: () => this.getState(),
    }
  }

  /**
   * Bind the switcher to the cube and to the Matcap texture readiness promise.
   * Must be called once after the cube and the texture load have been created.
   */
  bind(cube: Mesh, matcapTextureReady: Promise<Texture>): void {
    this.cube = cube

    // Audit disposal of the shared singletons without changing their behavior.
    for (const entry of MATERIAL_ENTRIES) {
      this.auditDisposable(entry.material, `material:${entry.id}:${entry.material.uuid}`)
    }

    this.syncHud()
    this.applyLatest()

    matcapTextureReady.then(
      (texture) => this.handleMatcapTexture(texture),
      (error: unknown) => {
        console.error('[MaterialSwitch] Matcap texture failed to load:', error)
        this.matcapReady = true // stop queueing; the material has a built-in fallback
        this.pending = false
        this.setStatus('Matcap 贴图加载失败，使用内置预览')
        this.applyLatest()
      },
    )
  }

  /**
   * Request a material switch. Accepts the same ids as the number keys and
   * is exposed on `window.__materialSwitch` for automated verification.
   */
  select(id: MaterialId): void {
    if (this.destroyed) return
    this.requested = id
    this.applyLatest()
  }

  getState(): MaterialSwitchState {
    const material = this.cube ? (this.cube.material as Material) : undefined
    return {
      requested: this.requested,
      applied: this.applied,
      matcapReady: this.matcapReady,
      pending: this.pending,
      meshUuid: this.cube?.uuid ?? null,
      geometryUuid: this.cube?.geometry?.uuid ?? null,
      materialUuid: material?.uuid ?? null,
      materialType: material?.type ?? null,
      disposeLog: [...this.disposeLog],
    }
  }

  /** Remove DOM/keyboard hooks. Shared GPU resources are owned elsewhere. */
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    window.removeEventListener('keydown', this.handleKeyDown)
    this.hudRoot?.remove()
    if (window.__materialSwitch) delete window.__materialSwitch
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return
    const id = KEY_TO_ID.get(event.code)
    if (!id) return

    const target = event.target as HTMLElement | null
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return
    }

    event.preventDefault()
    this.select(id)
  }

  /**
   * Resolve the current `requested` choice against Matcap readiness and apply
   * it. This is the single choke point for both key events and the texture
   * arrival callback, which guarantees coalescing.
   */
  private applyLatest(): void {
    if (!this.cube) {
      // Cube not bound yet; the selection is remembered and replayed by bind().
      this.syncHud()
      return
    }

    if (this.requested === 'matcap' && !this.matcapReady) {
      // Queue: keep only the latest request; do not touch the cube material yet.
      this.pending = true
      this.setStatus('Matcap 贴图加载中，已排队…')
      this.syncHud()
      return
    }

    this.pending = false
    this.setStatus('')
    this.applyMaterial(this.requested)
  }

  private handleMatcapTexture(texture: Texture): void {
    if (this.destroyed) return

    // The texture is the shared Matcap map used by both Suzanne and the cube.
    MatcapMaterial.matcap = texture
    // The singleton may already have been compiled with the procedural gradient
    // fallback (when the texture was late); force a rebuild so the real map is
    // used. This does not recreate the material or any mesh.
    MatcapMaterial.needsUpdate = true
    this.auditDisposable(texture, `texture:matcap:${texture.uuid}`)

    this.matcapReady = true

    // Flush the queue using ONLY the latest selection. If the user pressed
    // another key while waiting, that newer choice wins and Matcap is not
    // applied just because the texture arrived.
    this.applyLatest()
  }

  private applyMaterial(id: MaterialId): void {
    if (!this.cube) return
    const entry = MATERIAL_ENTRIES.find((item) => item.id === id)!

    // Reference swap only — the geometry and the Mesh instance stay untouched.
    if (this.cube.material !== entry.material) {
      this.cube.material = entry.material
    }

    this.applied = id
    this.hudRoot.dataset.currentMaterial = id
    this.nameEl.textContent = entry.label
    this.syncChips()

    // Render one frame immediately so the new material (and the refreshed MRT
    // normal/velocity quadrants) are on screen without waiting for the next
    // animation-loop tick. The loop keeps rendering every frame afterwards.
    try {
      this.ctx.render()
    } catch (error) {
      console.warn('[MaterialSwitch] immediate render failed:', error)
    }
  }

  private createHud(): void {
    this.hudRoot = document.createElement('div')
    this.hudRoot.id = 'material-hud'
    this.hudRoot.dataset.currentMaterial = 'scale'
    this.hudRoot.dataset.pending = 'false'
    this.hudRoot.setAttribute('role', 'status')
    this.hudRoot.setAttribute('aria-live', 'polite')

    const dot = document.createElement('span')
    dot.className = 'material-hud__dot'
    dot.setAttribute('aria-hidden', 'true')

    this.nameEl = document.createElement('span')
    this.nameEl.id = 'material-name'
    this.nameEl.className = 'material-hud__name'
    this.nameEl.textContent = 'Scale'

    const caption = document.createElement('span')
    caption.className = 'material-hud__caption'
    caption.textContent = '材质切换 · 1/2/3'

    this.statusEl = document.createElement('span')
    this.statusEl.className = 'material-hud__status'

    const keys = document.createElement('div')
    keys.className = 'material-hud__keys'

    for (const entry of MATERIAL_ENTRIES) {
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.className = 'material-key'
      chip.dataset.material = entry.id
      chip.setAttribute('aria-pressed', entry.id === this.applied ? 'true' : 'false')

      const kbd = document.createElement('kbd')
      kbd.textContent = entry.keyCode.slice('Digit'.length)

      const label = document.createElement('span')
      label.className = 'material-key__label'
      label.textContent = entry.label

      chip.append(kbd, label)
      chip.addEventListener('click', () => this.select(entry.id))
      this.chips.set(entry.id, chip)
      keys.append(chip)
    }

    this.hudRoot.append(dot, this.nameEl, caption, this.statusEl, keys)
    document.body.append(this.hudRoot)
  }

  private syncHud(): void {
    this.hudRoot.dataset.currentMaterial = this.applied
    this.nameEl.textContent = MATERIAL_ENTRIES.find((e) => e.id === this.applied)!.label
    this.syncChips()
  }

  private syncChips(): void {
    this.hudRoot.dataset.pending = String(this.pending)
    for (const [id, chip] of this.chips) {
      const isActive = id === this.applied && !this.pending
      const isPending = id === this.requested && this.pending
      chip.classList.toggle('is-active', isActive)
      chip.classList.toggle('is-pending', isPending)
      chip.setAttribute('aria-pressed', isActive ? 'true' : 'false')
    }
  }

  private setStatus(text: string): void {
    if (!this.statusEl) return
    this.statusEl.textContent = text
  }

  /**
   * Record (but never prevent) `dispose()` calls on shared resources so the
   * verification harness can prove the singleton materials are not disposed
   * while switching.
   */
  private auditDisposable(resource: object, label: string): void {
    if (this.disposeAudited.has(resource)) return
    this.disposeAudited.add(resource)

    const disposable = resource as { dispose?: () => void }
    const original = disposable.dispose
    if (typeof original !== 'function') return

    const audited = resource as { dispose: () => void }
    audited.dispose = () => {
      this.disposeLog.push(label)
      return original.call(resource)
    }
  }
}
