import {
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  input,
  output,
  signal,
  type Signal,
  effect,
  inject,
  DestroyRef,
  PLATFORM_ID,
  AfterViewInit,
  NgZone,
  viewChild,
  untracked,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  Rive,
  RiveFile,
  Layout,
  Fit,
  Alignment,
  StateMachineInput,
  type LayoutParameters,
  type RiveEvent,
  EventType,
  ViewModelInstance,
} from '../rive-sdk';
import { RiveLoadError, type RiveColor } from '../models';
import type { DataBindingValue, DataBindingChangeEvent } from '../models';
import {
  ElementObserver,
  RiveLogger,
  RIVE_DEBUG_CONFIG,
  RIVE_RUNTIME_CONFIG,
  validateConfiguration,
  validateInput,
  RiveErrorCode,
  createValidationError,
  CanvasResizeController,
  CanvasVisibilityController,
} from '../utils';
import { ensureRiveRuntimeReady } from '../utils/rive-runtime';
import { RiveDataBindingController } from '../controllers/data-binding.controller';

/**
 * Standalone Angular component for Rive animations
 *
 * Features:
 * - Signal-based inputs for reactive updates
 * - Automatic canvas sizing via ResizeObserver with DPR support
 * - OnPush change detection strategy
 * - SSR compatible
 * - Zoneless architecture ready
 * - Automatic resource cleanup
 * - Runs outside Angular zone for optimal performance
 *
 * @example
 * ```html
 * <rive-canvas
 *   src="assets/animations/rive/animation.riv"
 *   [stateMachines]="'StateMachine'"
 *   [autoplay]="true"
 *   [fit]="Fit.Cover"
 *   [alignment]="Alignment.Center"
 *   (loaded)="onLoad()"
 * />
 * ```
 */
@Component({
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'rive-canvas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <canvas #canvas [style.width.%]="100" [style.height.%]="100"></canvas>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        height: 100%;
      }

      canvas {
        display: block;
      }
    `,
  ],
})
export class RiveCanvasComponent implements AfterViewInit {
  private readonly canvas =
    viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  readonly #destroyRef = inject(DestroyRef);
  readonly #platformId = inject(PLATFORM_ID);
  readonly #ngZone = inject(NgZone);
  readonly #globalDebugConfig = inject(RIVE_DEBUG_CONFIG, { optional: true });
  readonly #runtimeConfig = inject(RIVE_RUNTIME_CONFIG, { optional: true });
  readonly #elementObserver = inject(ElementObserver);

  public readonly src = input<string>();
  public readonly buffer = input<ArrayBuffer>();
  /**
   * Preloaded RiveFile instance (from RiveFileService).
   * If provided, this takes precedence over src/buffer.
   */
  public readonly riveFile = input<RiveFile>();
  public readonly artboard = input<string>();
  public readonly animations = input<string | string[]>();
  public readonly stateMachines = input<string | string[]>();
  public readonly autoplay = input<boolean>(true);
  public readonly fit = input<Fit>(Fit.Contain);
  public readonly alignment = input<Alignment>(Alignment.Center);
  public readonly useOffscreenRenderer = input<boolean>(false);
  /**
   * Enable IntersectionObserver to automatically stop rendering when canvas is not visible.
   * This optimizes performance by pausing animations that are off-screen.
   */
  public readonly shouldUseIntersectionObserver = input<boolean>(true);
  /**
   * Disable Rive event listeners on the canvas (pointer events, touch events).
   * Useful for decorative animations without interactivity.
   */
  public readonly shouldDisableRiveListeners = input<boolean>(false);
  /**
   * Allow Rive to automatically handle Rive Events (e.g., OpenUrlEvent opens URLs).
   * Default is false for security - events must be handled manually via riveEvent output.
   */
  public readonly automaticallyHandleEvents = input<boolean>(false);

  /**
   * Enable debug mode for this specific instance.
   * Overrides global configuration if set.
   * - true: 'debug' level
   * - false/undefined: use global level
   */
  public readonly debugMode = input<boolean>();

  /**
   * Record of text run names to values for declarative text setting.
   * Keys present in this input are CONTROLLED — the input is the source of truth.
   * Keys absent from this input are UNCONTROLLED — managed imperatively.
   * Values are applied reactively when input changes.
   */
  public readonly textRuns = input<Record<string, string>>();

  /**
   * Name of the ViewModel to use for data binding.
   * If not provided, uses the default ViewModel for the artboard.
   * Only relevant if the .riv file contains ViewModels.
   */
  public readonly viewModelName = input<string>();

  /**
   * Record of ViewModel property paths to values for declarative data binding.
   * Keys present in this input are CONTROLLED — the input is the source of truth.
   * Keys absent from this input are UNCONTROLLED — managed imperatively.
   * Values are applied reactively when input changes.
   *
   * Supports multiple data types: number, string, boolean, RiveColor.
   * The component auto-detects the property type from the ViewModel.
   *
   * @example
   * [dataBindings]="{
   *   backgroundColor: '#FF5733',
   *   score: 42,
   *   playerName: 'Alice',
   *   isActive: true
   * }"
   */
  public readonly dataBindings = input<Record<string, DataBindingValue>>();

  // Outputs (Events)
  public readonly loaded = output<void>();
  public readonly loadError = output<Error>();
  /**
   * Emitted when state machine state changes.
   * Contains information about the state change event.
   */
  public readonly stateChange = output<RiveEvent>();
  /**
   * Emitted for Rive Events (custom events defined in the .riv file).
   * Use this to handle custom events like OpenUrlEvent, etc.
   */
  public readonly riveEvent = output<RiveEvent>();
  /**
   * Emitted when Rive instance is fully loaded and ready.
   * Provides direct access to the Rive instance for advanced use cases.
   * Note: This fires AFTER the animation is loaded, not just instantiated.
   */
  public readonly riveReady = output<Rive>();
  /**
   * Emitted when a ViewModel property changes from within the animation.
   * Enables two-way data binding between the animation and Angular application.
   * Only fires if the .riv file uses ViewModels with callbacks.
   */
  public readonly dataBindingChange = output<DataBindingChangeEvent>();

  /**
   * Emitted when animation starts playing.
   * Payload uses {@link EventType.Play}; the Rive constructor callback does not pass `data`.
   */
  public readonly animationPlay = output<RiveEvent>();
  /**
   * Emitted when animation is paused.
   * Payload uses {@link EventType.Pause}.
   */
  public readonly animationPause = output<RiveEvent>();
  /**
   * Emitted when animation stops (distinct from pause — typically resets to the start).
   * Payload uses {@link EventType.Stop}.
   */
  public readonly animationStop = output<RiveEvent>();
  /**
   * Emitted when an animation completes a loop iteration.
   * `event.data` contains loop details (see `LoopEvent` exported from this package).
   */
  public readonly animationLoop = output<RiveEvent>();
  /**
   * Emitted on every animation frame advance.
   * **Performance:** Fires very frequently (often 60+ times per second). Use only for advanced cases.
   * Emitted **outside** the Angular zone to avoid triggering change detection every frame; call `ChangeDetectorRef.markForCheck()` / `detectChanges()` in the handler if the view must update.
   */
  public readonly animationAdvance = output<RiveEvent>();

  // Private writable signals
  readonly #isPlaying = signal<boolean>(false);
  readonly #isPaused = signal<boolean>(false);
  readonly #isLoaded = signal<boolean>(false);
  readonly #riveInstance = signal<Rive | null>(null);

  // Public readonly signals
  public readonly isPlaying = this.#isPlaying.asReadonly();
  public readonly isPaused = this.#isPaused.asReadonly();
  public readonly isLoaded = this.#isLoaded.asReadonly();
  /**
   * Public signal providing access to the Rive instance.
   * Use this to access advanced Rive SDK features.
   */
  public readonly riveInstance = this.#riveInstance.asReadonly();
  /**
   * Public signal providing access to the ViewModel instance.
   * Use this to access advanced ViewModel features for data binding.
   * Returns null if the .riv file doesn't use ViewModels.
   */
  public readonly viewModelInstance: Signal<ViewModelInstance | null>;

  // Private state
  #rive: Rive | null = null;
  private readonly logger: RiveLogger;
  private isInitialized = false;
  readonly #dataBinding: RiveDataBindingController;
  #destroyed = false;
  #resize: CanvasResizeController | null = null;
  #visibility: CanvasVisibilityController | null = null;
  /**
   * Monotonic identity of the latest load attempt.
   *
   * Every load (`ngAfterViewInit` or a src/buffer/riveFile change) bumps this
   * and captures the value in its asynchronous callbacks. A callback whose id
   * no longer matches is a stale load (rapid switching) or belongs to a
   * destroyed component and must be ignored completely.
   */
  private loadRequestId = 0;

  constructor() {
    this.logger = new RiveLogger(this.#globalDebugConfig, this.debugMode());
    this.#dataBinding = new RiveDataBindingController({
      ngZone: this.#ngZone,
      logger: this.logger,
      getRive: () => this.#rive,
      isControlled: (path) => {
        const bindings = this.dataBindings();
        return !!bindings && path in bindings;
      },
      onError: (error) => this.handleBindingError(error),
      onChange: (event) => this.handleBindingChange(event),
    });
    this.viewModelInstance = this.#dataBinding.instance;

    // Effect to update logger level when debugMode changes
    effect(() => {
      this.logger.update(this.#globalDebugConfig, this.debugMode());
    });

    // Effect to reload animation when src, buffer, riveFile, or configuration changes
    effect(() => {
      const src = this.src();
      const buffer = this.buffer();
      const riveFile = this.riveFile();
      // Track configuration changes to trigger reload
      this.artboard();
      this.animations();
      this.stateMachines();
      untracked(() => {
        if (
          (src || buffer || riveFile) &&
          isPlatformBrowser(this.#platformId) &&
          this.isInitialized
        )
          this.loadAnimation();
      });
    });

    // Effect to update layout when fit or alignment changes
    effect(() => {
      const fit = this.fit();
      const alignment = this.alignment();
      untracked(() => {
        if (this.#rive && isPlatformBrowser(this.#platformId)) {
          const layoutParams: LayoutParameters = { fit, alignment };
          this.#rive.layout = new Layout(layoutParams);
        }
      });
    });

    // Effect to apply text runs when input changes or animation loads
    effect(() => {
      const runs = this.textRuns();
      const isLoaded = this.#isLoaded();
      untracked(() => {
        if (runs && isLoaded && this.#rive) {
          this.applyTextRuns(runs);
        }
      });
    });

    // Effect to apply data bindings when input changes or animation loads
    effect(() => {
      const bindings = this.dataBindings();
      const isLoaded = this.#isLoaded();
      const vmi = this.#dataBinding.instance();
      untracked(() => {
        if (bindings && isLoaded && vmi) {
          this.#dataBinding.applyDataBindings(bindings);
        }
      });
    });

    // Effect to reinitialize ViewModel when viewModelName changes after load
    effect(() => {
      const viewModelName = this.viewModelName();
      const isLoaded = this.#isLoaded();
      untracked(() => {
        // onLoad() already initializes the ViewModel; only react to name changes
        if (
          isLoaded &&
          this.#rive &&
          this.#dataBinding.needsInitialization(viewModelName)
        ) {
          this.#dataBinding.initialize(viewModelName);
        }
      });
    });

    // Effect to start/stop viewport-based rendering pause when the input changes
    effect(() => {
      const enabled = this.shouldUseIntersectionObserver();
      untracked(() => {
        if (!this.#visibility) return;
        if (enabled) this.#visibility.start();
        else this.#visibility.stop();
      });
    });

    // Auto cleanup on destroy
    this.#destroyRef.onDestroy(() => {
      // Mark destroyed and invalidate every in-flight load generation first,
      // so Rive callbacks that fire synchronously during cleanup() (e.g.
      // onStop) or arrive later (late onLoad / lazy runtime promise) are all
      // dropped before they can write signals or emit outputs. Emitting on an
      // already-destroyed OutputRef logs NG0953.
      this.#destroyed = true;
      this.loadRequestId++;
      this.cleanupRive();
      this.#resize?.stop();
      this.#visibility?.stop();
    });
  }

  public ngAfterViewInit(): void {
    if (isPlatformBrowser(this.#platformId)) {
      this.isInitialized = true;
      const canvas = this.canvas().nativeElement;
      this.#resize = new CanvasResizeController({
        canvas,
        getRive: () => this.#rive,
      });
      this.#visibility = new CanvasVisibilityController({
        canvas,
        elementObserver: this.#elementObserver,
        getRive: () => this.#rive,
      });
      this.#resize.start();
      if (this.shouldUseIntersectionObserver()) this.#visibility.start();
      this.loadAnimation();
    }
  }

  /**
   * Load animation from src or buffer
   */
  private loadAnimation(): void {
    // Run outside Angular zone for better performance
    this.#ngZone.runOutsideAngular(() => {
      const requestId = ++this.loadRequestId;
      try {
        // Clean up existing Rive instance only
        this.cleanupRive();

        const canvas = this.canvas().nativeElement;
        const src = this.src();
        const buffer = this.buffer();
        const riveFile = this.riveFile();

        if (!src && !buffer && !riveFile) {
          this.logger.warn(
            'No animation source provided (src, buffer, or riveFile)',
          );
          this.emitLoadError(
            requestId,
            new RiveLoadError({
              message: 'No animation source provided',
              code: RiveErrorCode.NoSource,
            }),
          );
          return;
        }

        this.logger.info(`Loading animation`, {
          src: src || (buffer ? 'buffer' : 'riveFile'),
          canvasWidth: canvas.width,
          canvasHeight: canvas.height,
          dpr: window.devicePixelRatio,
        });

        // Build layout configuration
        const layoutParams: LayoutParameters = {
          fit: this.fit(),
          alignment: this.alignment(),
        };

        // Build typed Rive configuration.
        // Every callback captures this load's requestId so completions from a
        // superseded load (or from after destruction) can be rejected.
        const baseConfig = {
          canvas,
          autoplay: this.autoplay(),
          layout: new Layout(layoutParams),
          useOffscreenRenderer: this.useOffscreenRenderer(),
          shouldDisableRiveListeners: this.shouldDisableRiveListeners(),
          automaticallyHandleEvents: this.automaticallyHandleEvents(),
          onLoad: () => this.onLoad(requestId),
          onLoadError: (error?: unknown) => this.onLoadError(requestId, error),
          onPlay: () => this.onPlay(requestId),
          onPause: () => this.onPause(requestId),
          onStop: () => this.onStop(requestId),
          onLoop: (event: RiveEvent) => this.onLoop(requestId, event),
          onAdvance: (event: RiveEvent) => this.onAdvance(requestId, event),
          onStateChange: (event: RiveEvent) =>
            this.onStateChange(requestId, event),
          onRiveEvent: (event: RiveEvent) => this.onRiveEvent(requestId, event),
        };

        // Add source (priority: riveFile > src > buffer)
        const sourceConfig = riveFile
          ? { riveFile }
          : src
            ? { src }
            : buffer
              ? { buffer }
              : {};

        // Add optional configuration
        const optionalConfig = {
          ...(this.artboard() ? { artboard: this.artboard() } : {}),
          ...(this.animations() ? { animations: this.animations() } : {}),
          ...(this.stateMachines()
            ? { stateMachines: this.stateMachines() }
            : {}),
        };

        // Combine all configurations
        const config = { ...baseConfig, ...sourceConfig, ...optionalConfig };

        const createRiveInstance = () => {
          // The runtime lazy-init promise may resolve long after a switch or
          // destruction: only the newest generation may construct the SDK.
          if (!this.isActiveLoad(requestId)) {
            return;
          }

          const rive = new Rive(config);

          // A switch (or destroy) can happen while the constructor runs.
          if (!this.isActiveLoad(requestId)) {
            try {
              rive.cleanup();
            } catch (cleanupError) {
              this.logger.warn(
                'Error during stale Rive cleanup:',
                cleanupError,
              );
            }
            return;
          }

          this.#rive = rive;

          // Update public signal (riveReady will be emitted in onLoad)
          this.#ngZone.run(() => {
            if (this.isActiveLoad(requestId)) {
              this.#riveInstance.set(this.#rive);
            }
          });
        };

        if (!this.#runtimeConfig) {
          createRiveInstance();
          return;
        }

        void ensureRiveRuntimeReady(this.#runtimeConfig)
          .then(() => {
            createRiveInstance();
          })
          .catch((error) => {
            if (!this.isActiveLoad(requestId)) {
              return;
            }
            this.logger.error('Failed to initialize Rive instance:', error);
            this.emitLoadError(
              requestId,
              new RiveLoadError({
                message: 'Failed to initialize Rive instance',
                code: RiveErrorCode.InvalidFormat,
                cause: error instanceof Error ? error : undefined,
              }),
            );
          });
      } catch (error) {
        this.logger.error('Failed to initialize Rive instance:', error);
        this.emitLoadError(
          requestId,
          new RiveLoadError({
            message: 'Failed to initialize Rive instance',
            code: RiveErrorCode.InvalidFormat,
            cause: error instanceof Error ? error : undefined,
          }),
        );
      }
    });
  }

  /**
   * Whether the load generation `requestId` is still the active one and the
   * component has not been destroyed.
   *
   * Each load captures its id in every Rive callback. Rapid src/buffer/
   * riveFile switching bumps the id and cleans up the previous instance, and
   * destruction bumps it too. Any callback carrying a stale id is a late
   * completion of an old load and must not touch state or emit outputs.
   */
  private isActiveLoad(requestId: number): boolean {
    return !this.#destroyed && requestId === this.loadRequestId;
  }

  /**
   * Emit a load error only when the given load generation is still current.
   */
  private emitLoadError(requestId: number, error: Error): void {
    if (!this.isActiveLoad(requestId)) return;
    this.emitError(error);
  }

  /**
   * Forward a ViewModel controller error to `loadError`.
   * The controller outlives individual loads but is cleaned up on switch and
   * destroy; this guard additionally guarantees silence after destruction.
   */
  private handleBindingError(error: Error): void {
    if (this.#destroyed) return;
    this.#ngZone.run(() => {
      if (!this.#destroyed) this.loadError.emit(error);
    });
  }

  /**
   * Forward a ViewModel property change to `dataBindingChange`.
   * Late subscription callbacks after cleanup/destroy are dropped.
   */
  private handleBindingChange(event: DataBindingChangeEvent): void {
    if (this.#destroyed) return;
    this.#ngZone.run(() => {
      if (!this.#destroyed) this.dataBindingChange.emit(event);
    });
  }

  // Event handlers (run inside Angular zone for change detection)
  private onLoad(requestId: number): void {
    // A late onLoad from a superseded load (rapid switching) or from after
    // destruction must never write isLoaded/riveInstance and must not emit
    // loaded or riveReady — only the newest load may publish its result.
    if (!this.isActiveLoad(requestId)) return;

    // Validate loaded configuration
    if (this.#rive) {
      const validationErrors = validateConfiguration(
        this.#rive,
        {
          artboard: this.artboard(),
          animations: this.animations(),
          stateMachines: this.stateMachines(),
        },
        this.logger,
      );

      // Emit validation errors via loadError output
      if (validationErrors.length > 0) {
        this.#ngZone.run(() => {
          if (!this.isActiveLoad(requestId)) return;
          validationErrors.forEach((err) => this.loadError.emit(err));
        });
      }

      // Log available assets in debug mode
      // Note: These properties exist at runtime but may not be in type definitions
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const riveWithMetadata = this.#rive as any;
      this.logger.debug('Animation loaded successfully. Available assets:', {
        artboards: riveWithMetadata.artboardNames,
        animations: riveWithMetadata.animationNames,
        stateMachines: riveWithMetadata.stateMachineNames,
      });

      // Initialize ViewModel if available
      this.#dataBinding.initialize(this.viewModelName());
    }

    this.#ngZone.run(() => {
      // Re-check inside the zone; the generation can only change synchronously
      // from another call on the same stack, but keep the boundary explicit.
      if (!this.isActiveLoad(requestId)) return;
      this.#isLoaded.set(true);
      this.loaded.emit();
      // Emit riveReady after animation is fully loaded
      if (this.#rive) {
        this.riveReady.emit(this.#rive);
      }
    });
  }

  private onLoadError(requestId: number, originalError?: unknown): void {
    if (!this.isActiveLoad(requestId)) return;

    this.#ngZone.run(() => {
      if (!this.isActiveLoad(requestId)) return;
      // Determine probable cause and code
      let code = RiveErrorCode.NetworkError;
      let message = 'Failed to load Rive animation';

      if (originalError instanceof Error) {
        if (originalError.message.includes('404')) {
          code = RiveErrorCode.FileNotFound;
          message = `File not found: ${this.src()}`;
        } else if (originalError.message.includes('format')) {
          code = RiveErrorCode.InvalidFormat;
          message = 'Invalid .riv file format';
        }
      }

      const error = new RiveLoadError({
        message,
        code,
        cause: originalError instanceof Error ? originalError : undefined,
      });

      this.logger.error('Rive load error:', error);
      this.loadError.emit(error);
    });
  }

  private onPlay(requestId: number): void {
    if (!this.isActiveLoad(requestId)) return;
    this.#ngZone.run(() => {
      this.#isPlaying.set(true);
      this.#isPaused.set(false);
      this.animationPlay.emit({ type: EventType.Play });
    });
  }

  private onPause(requestId: number): void {
    if (!this.isActiveLoad(requestId)) return;
    this.#ngZone.run(() => {
      this.#isPlaying.set(false);
      this.#isPaused.set(true);
      this.animationPause.emit({ type: EventType.Pause });
    });
  }

  private onStop(requestId: number): void {
    if (!this.isActiveLoad(requestId)) return;
    this.#ngZone.run(() => {
      this.#isPlaying.set(false);
      this.#isPaused.set(false);
      this.animationStop.emit({ type: EventType.Stop });
    });
  }

  private onLoop(requestId: number, event: RiveEvent): void {
    if (!this.isActiveLoad(requestId)) return;
    this.#ngZone.run(() => {
      this.animationLoop.emit(event);
    });
  }

  /**
   * Forwarded from Rive `onAdvance`; kept outside the Angular zone intentionally.
   */
  private onAdvance(requestId: number, event: RiveEvent): void {
    if (!this.isActiveLoad(requestId)) return;
    this.animationAdvance.emit(event);
  }

  private onStateChange(requestId: number, event: RiveEvent): void {
    if (!this.isActiveLoad(requestId)) return;
    this.#ngZone.run(() => this.stateChange.emit(event));
  }

  private onRiveEvent(requestId: number, event: RiveEvent): void {
    if (!this.isActiveLoad(requestId)) return;
    this.#ngZone.run(() => this.riveEvent.emit(event));
  }

  // Public API methods

  /**
   * Play animation(s)
   */
  public playAnimation(animations?: string | string[]): void {
    if (!this.#rive) return;

    this.#ngZone.runOutsideAngular(() => {
      if (animations) {
        this.#rive!.play(animations);
      } else {
        this.#rive!.play();
      }
    });
  }

  /**
   * Pause animation(s)
   */
  public pauseAnimation(animations?: string | string[]): void {
    if (!this.#rive) return;

    this.#ngZone.runOutsideAngular(() => {
      if (animations) {
        this.#rive!.pause(animations);
      } else {
        this.#rive!.pause();
      }
    });
  }

  /**
   * Stop animation(s)
   */
  public stopAnimation(animations?: string | string[]): void {
    if (!this.#rive) return;

    this.#ngZone.runOutsideAngular(() => {
      if (animations) {
        this.#rive!.stop(animations);
      } else {
        this.#rive!.stop();
      }
    });
  }

  /**
   * Reset the animation to the beginning
   */
  public reset(): void {
    if (!this.#rive) return;

    this.#ngZone.runOutsideAngular(() => {
      this.#rive!.reset();
    });
  }

  /**
   * Set a state machine input value
   */
  public setInput(
    stateMachineName: string,
    inputName: string,
    value: number | boolean,
  ): void {
    if (!this.#rive) return;

    this.#ngZone.runOutsideAngular(() => {
      // Validate input existence first
      const error = validateInput(this.#rive!, stateMachineName, inputName);
      if (error) {
        this.logger.warn(error.message);
        this.emitError(error);
        return;
      }

      const inputs = this.#rive!.stateMachineInputs(stateMachineName);
      const input = inputs.find((i: StateMachineInput) => i.name === inputName);

      if (input && 'value' in input) {
        input.value = value;
      }
    });
  }

  /**
   * Fire a state machine trigger
   */
  public fireTrigger(stateMachineName: string, triggerName: string): void {
    if (!this.#rive) return;

    this.#ngZone.runOutsideAngular(() => {
      // Validate trigger (input) existence first
      const error = validateInput(this.#rive!, stateMachineName, triggerName);
      if (error) {
        this.logger.warn(error.message);
        this.emitError(error);
        return;
      }

      const inputs = this.#rive!.stateMachineInputs(stateMachineName);
      const input = inputs.find(
        (i: StateMachineInput) => i.name === triggerName,
      );

      if (input && 'fire' in input && typeof input.fire === 'function') {
        input.fire();
      }
    });
  }

  /**
   * Get the current value of a text run.
   * Returns undefined if the text run doesn't exist or Rive instance is not loaded.
   */
  public getTextRunValue(textRunName: string): string | undefined {
    if (!this.#rive) return undefined;

    try {
      return this.#ngZone.runOutsideAngular(() => {
        return this.#rive!.getTextRunValue(textRunName);
      });
    } catch (error) {
      this.logger.warn(`Failed to get text run "${textRunName}":`, error);
      return undefined;
    }
  }

  /**
   * Set a text run value.
   * Warning: If the text run is controlled by textRuns input, this change will be overwritten
   * on the next input update.
   */
  public setTextRunValue(textRunName: string, textRunValue: string): void {
    if (!this.#rive) return;

    // Check if this key is controlled by textRuns input
    const controlledRuns = this.textRuns();
    if (controlledRuns && textRunName in controlledRuns) {
      this.logger.warn(
        `Text run "${textRunName}" is controlled by textRuns input. This change will be overwritten on next input update.`,
      );
    }

    this.#ngZone.runOutsideAngular(() => {
      try {
        this.#rive!.setTextRunValue(textRunName, textRunValue);
        this.logger.debug(`Text run "${textRunName}" set to "${textRunValue}"`);
      } catch (error) {
        this.logger.warn(`Failed to set text run "${textRunName}":`, error);
        this.emitValidationError(RiveErrorCode.TextRunNotFound, {
          name: textRunName,
        });
      }
    });
  }

  /**
   * Get the current value of a text run at a specific path (for nested artboards/components).
   * Returns undefined if the text run doesn't exist or Rive instance is not loaded.
   */
  public getTextRunValueAtPath(
    textRunName: string,
    path: string,
  ): string | undefined {
    if (!this.#rive) return undefined;

    try {
      return this.#ngZone.runOutsideAngular(() => {
        return this.#rive!.getTextRunValueAtPath(textRunName, path);
      });
    } catch (error) {
      this.logger.warn(
        `Failed to get text run "${textRunName}" at path "${path}":`,
        error,
      );
      return undefined;
    }
  }

  /**
   * Set a text run value at a specific path (for nested artboards/components).
   * Note: AtPath text runs are always uncontrolled (not managed by textRuns input).
   */
  public setTextRunValueAtPath(
    textRunName: string,
    textRunValue: string,
    path: string,
  ): void {
    if (!this.#rive) return;

    this.#ngZone.runOutsideAngular(() => {
      try {
        this.#rive!.setTextRunValueAtPath(textRunName, textRunValue, path);
        this.logger.debug(
          `Text run "${textRunName}" at path "${path}" set to "${textRunValue}"`,
        );
      } catch (error) {
        this.logger.warn(
          `Failed to set text run "${textRunName}" at path "${path}":`,
          error,
        );
        this.emitValidationError(RiveErrorCode.TextRunNotFound, {
          name: textRunName,
        });
      }
    });
  }

  // ========================================================================
  // Data Binding (ViewModel) Methods
  // ========================================================================

  /**
   * Set a data binding value in the ViewModel.
   * Auto-detects the property type and applies the value accordingly.
   * Warning: If the property is controlled by dataBindings input, this change
   * will be overwritten on the next input update.
   */
  public setDataBinding(path: string, value: DataBindingValue): void {
    this.#dataBinding.setDataBinding(path, value);
  }

  /**
   * Get a data binding value from the ViewModel.
   * Auto-detects the property type and returns the value accordingly.
   * Returns undefined if the property doesn't exist or ViewModel is not loaded.
   */
  public getDataBinding(path: string): DataBindingValue | undefined {
    return this.#dataBinding.getDataBinding(path);
  }

  /**
   * Fire a trigger property in the ViewModel.
   * Use this for ViewModel-based triggers (data binding).
   * For state machine triggers, use fireTrigger(stateMachineName, triggerName).
   */
  public fireViewModelTrigger(path: string): void {
    this.#dataBinding.fireViewModelTrigger(path);
  }

  /**
   * Set a color value in the ViewModel.
   * Accepts hex string ('#RRGGBB' or '#RRGGBBAA'), ARGB integer, or RiveColor object.
   * Warning: If the property is controlled by dataBindings input, this change
   * will be overwritten on the next input update.
   */
  public setColor(path: string, color: string | number | RiveColor): void {
    this.#dataBinding.setColor(path, color);
  }

  /**
   * Get a color value from the ViewModel.
   * Returns undefined if the property doesn't exist or ViewModel is not loaded.
   */
  public getColor(path: string): RiveColor | undefined {
    return this.#dataBinding.getColor(path);
  }

  /**
   * Set a color value using RGBA components (0-255).
   * Warning: If the property is controlled by dataBindings input, this change
   * will be overwritten on the next input update.
   */
  public setColorRgba(
    path: string,
    r: number,
    g: number,
    b: number,
    a = 255,
  ): void {
    this.setColor(path, { r, g, b, a });
  }

  /**
   * Set the opacity of a color (0.0-1.0) while preserving RGB values.
   * Warning: If the property is controlled by dataBindings input, this change
   * will be overwritten on the next input update.
   */
  public setColorOpacity(path: string, opacity: number): void {
    this.#dataBinding.setColorOpacity(path, opacity);
  }

  /**
   * Apply all text runs from input (controlled keys).
   * Called on every input change or load.
   */
  private applyTextRuns(runs: Record<string, string>): void {
    this.#ngZone.runOutsideAngular(() => {
      for (const [name, value] of Object.entries(runs)) {
        try {
          this.#rive!.setTextRunValue(name, value);
          this.logger.debug(`Text run "${name}" set to "${value}"`);
        } catch (error) {
          this.logger.warn(`Failed to set text run "${name}":`, error);
          this.emitValidationError(RiveErrorCode.TextRunNotFound, { name });
        }
      }
    });
  }

  /**
   * Emit an error through `loadError` inside the Angular zone.
   * Silently drops the error after the component is destroyed so late
   * imperative/controller errors cannot trigger NG0953.
   */
  private emitError(error: Error): void {
    if (this.#destroyed) return;
    this.#ngZone.run(() => {
      if (this.#destroyed) return;
      this.loadError.emit(error);
    });
  }

  /**
   * Build and emit a RiveValidationError through `loadError`.
   * Message is derived from the error code unless `options.message` is given.
   */
  private emitValidationError(
    code: RiveErrorCode,
    params: Record<string, string> = {},
    options?: { message?: string; availableOptions?: string[] },
  ): void {
    this.emitError(createValidationError(code, params, options));
  }

  /**
   * Clean up Rive instance only
   */
  private cleanupRive(): void {
    this.#dataBinding.cleanup();

    if (this.#rive) {
      try {
        this.#rive.cleanup();
      } catch (error) {
        this.logger.warn('Error during Rive cleanup:', error);
      }
      this.#rive = null;
    }

    // Reset signals
    this.#riveInstance.set(null);
    this.#isLoaded.set(false);
    this.#isPlaying.set(false);
    this.#isPaused.set(false);
  }
}
