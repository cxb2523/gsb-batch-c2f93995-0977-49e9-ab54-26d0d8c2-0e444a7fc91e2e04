export default function createVectorFieldCalculator(drawContext, segmentedLines, field) {
  const WORKGROUP_SIZE = 8;
  const {
    POINT_DIMENSIONS, POINTS_PER_LINE, LINE_COUNT, SEGMENTS_PER_LINE, ATTRIBUTES_PER_LINE,
    lineCoordinates, lineLifeCycle
  } = segmentedLines;
  const { device } = drawContext;

  // WebGPU error scopes are a LIFO stack on the device. Concurrent compilations
  // would interleave their pushes/pops, so the short scope-protected sections
  // are serialized through this queue. Compilation itself still runs
  // concurrently: results may settle in any order, and ordering is enforced
  // later by the field switch.
  let validationQueue = Promise.resolve();

  function runInValidationScope(work) {
    const run = validationQueue.then(async () => {
      if (typeof device.pushErrorScope !== 'function') {
        return work();
      }

      device.pushErrorScope('validation');
      let thrown = null;
      let result;
      try {
        result = await work();
      } catch (err) {
        thrown = err;
      }

      const scopeError = await device.popErrorScope();
      if (thrown) throw thrown;
      if (scopeError) {
        throw toFieldError(scopeError, 'shader validation failed');
      }
      return result;
    });

    // Keep the queue alive even when a compilation fails.
    validationQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  /**
   * Creates a shader module inside a validation scope. WGSL errors are reported
   * through `getCompilationInfo`, but browsers may additionally raise them as
   * uncaptured device errors at creation time; the scope turns those into a
   * rejection for this caller instead.
   */
  function createScopedShaderModule(field) {
    return runInValidationScope(() => createShaderModule(field));
  }

  const computeBindGroupLayout = device.createBindGroupLayout({
    label: 'Flow simulation bind group layout',
    entries: [{
      binding: 0,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type: 'storage' }
    }, {
      binding: 1,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type: 'storage' }
    }]
  });

  const computePipelineLayout = device.createPipelineLayout({
    label: 'Flow simulation compute pipeline layout',
    bindGroupLayouts: [computeBindGroupLayout]
  });

  let simulationPipeline = createPipeline(field);
  const computeBindGroup = device.createBindGroup({
    label: 'Line render compute bind group A',
    layout: computeBindGroupLayout,
    entries: [{
      binding: 0,
      resource: { buffer: lineCoordinates, }
    }, {
      binding: 1,
      resource: { buffer: lineLifeCycle, }
    },
    ]
  });

  return {
    updatePositions,
    /**
     * Compiles `newField` into a compute pipeline without touching the pipeline
     * currently used for simulation. The returned promise resolves with the new
     * pipeline only when the shader compiled and the pipeline was created; it
     * rejects with a descriptive error otherwise.
     */
    compileField,
    /**
     * Atomically replaces the simulation pipeline. Callers should invoke this
     * only after `compileField()` has resolved successfully.
     */
    commitPipeline,
    getPipeline,
  };

  async function compileField(newField) {
    // Shader-module creation is scope-protected (see `createScopedShaderModule`);
    // the scope is popped before the asynchronous compile/pipeline steps so
    // multiple saves proceed concurrently. Pipeline creation is itself awaited
    // (async API) or validated, so invalid WGSL can never yield a usable pipeline.
    const simulationShaderModule = await createScopedShaderModule(newField);
    await assertShaderCompiled(simulationShaderModule);
    const pipelineDescriptor = createPipelineDescriptor(simulationShaderModule);

    if (typeof device.createComputePipelineAsync === 'function') {
      // `createComputePipelineAsync` guarantees that pipeline creation has
      // actually completed (and rejects on validation errors) by the time the
      // promise resolves. This is what makes the switch atomic.
      try {
        return await device.createComputePipelineAsync(pipelineDescriptor);
      } catch (err) {
        throw toFieldError(err, 'shader compiled but pipeline creation failed');
      }
    }

    return runInValidationScope(() => device.createComputePipeline(pipelineDescriptor));
  }

  function commitPipeline(newPipeline) {
    let previousPipeline = simulationPipeline;
    simulationPipeline = newPipeline;
    return previousPipeline;
  }

  function getPipeline() {
    return simulationPipeline;
  }

  function updatePositions(encoder) {
    const computePass = encoder.beginComputePass();
    computePass.setPipeline(simulationPipeline);
    computePass.setBindGroup(0, computeBindGroup);
    const workgroupCount = Math.ceil(LINE_COUNT / WORKGROUP_SIZE);
    computePass.dispatchWorkgroups(workgroupCount);
    computePass.end();
  }

  function createPipeline(field) {
    const simulationShaderModule = createShaderModule(field);
    return device.createComputePipeline(createPipelineDescriptor(simulationShaderModule));
  }

  function createPipelineDescriptor(simulationShaderModule) {
    return {
      label: 'Flow simulation pipeline',
      layout: computePipelineLayout,
      compute: {
        module: simulationShaderModule,
        entryPoint: 'computeMain',
      }
    };
  }

  function createShaderModule(field) {
    return device.createShaderModule({
      label: 'Flow simulation shader',
      code: `
        @group(0) @binding(0) var<storage, read_write> lineCoordinates: array<f32>;
        @group(0) @binding(1) var<storage, read_write> lineLifeCycle: array<u32>;

        ${field}

        fn rk4(pos: vec4f) -> vec4f {
            let k1 = getVelocityAtPoint(pos);
            let k2 = getVelocityAtPoint(pos + 0.5 * dt * k1);
            let k3 = getVelocityAtPoint(pos + 0.5 * dt * k2);
            let k4 = getVelocityAtPoint(pos + dt * k3);
            return pos + dt * (k1 + 2.0 * k2 + 2.0 * k3 + k4) / 6.0;
        }

        fn rand(co: vec4f) -> f32 {
            let t = dot(vec4f(12.9898, 78.233, 53.12, 4375.85453), co);
            let x = sin(t) * (4375.85453 + t);
            return fract(x);
        }

        @compute
        @workgroup_size(${WORKGROUP_SIZE})
        fn computeMain(@builtin(global_invocation_id) cell: vec3u) {
            let lineIndex = cell.x;
            if (lineIndex >= ${LINE_COUNT}) {
                return;
            }
            // first we get the last point in the line:
            var lineHead   = lineLifeCycle[lineIndex * ${ATTRIBUTES_PER_LINE} + 0];
            var lineLength = lineLifeCycle[lineIndex * ${ATTRIBUTES_PER_LINE} + 1];
            var lastPosIndex = lineIndex * ${POINTS_PER_LINE} + lineHead * ${POINT_DIMENSIONS};
            var lastPos = vec4f(
                lineCoordinates[lastPosIndex + 0], lineCoordinates[lastPosIndex + 1],
                lineCoordinates[lastPosIndex + 2], lineCoordinates[lastPosIndex + 3]
                );

            if (rand(lastPos * f32(lineIndex)) > 10) { // disabled temporary
                lastPos = vec4f(rand(lastPos), rand(lastPos - 1), rand(lastPos + 1), rand(lastPos + 2)) * 2.0 - 1.0;

                lastPosIndex = lineIndex * ${POINTS_PER_LINE} + (${SEGMENTS_PER_LINE} * ${POINT_DIMENSIONS});
                lineCoordinates[lastPosIndex + 0] = lastPos.x;
                lineCoordinates[lastPosIndex + 1] = lastPos.y;
                lineCoordinates[lastPosIndex + 2] = lastPos.z;
                lineCoordinates[lastPosIndex + 3] = lastPos.w;
                lineLength = 0;
                lineHead = ${SEGMENTS_PER_LINE};
            }

            // advance it:
            let newPos = rk4(lastPos);

            // Update the line:
            let newLength = clamp(1 + lineLength, 0, ${SEGMENTS_PER_LINE});
            let newPosIndex = lineIndex * ${POINTS_PER_LINE} + ((lineHead + 1) * ${POINT_DIMENSIONS}) % (${POINTS_PER_LINE});
            lineCoordinates[newPosIndex + 0] = newPos.x;
            lineCoordinates[newPosIndex + 1] = newPos.y;
            lineCoordinates[newPosIndex + 2] = newPos.z;
            lineCoordinates[newPosIndex + 3] = newPos.w;

            lineLifeCycle[lineIndex * ${ATTRIBUTES_PER_LINE} + 0] = (lineHead + 1) % (${SEGMENTS_PER_LINE + 1});
            lineLifeCycle[lineIndex * ${ATTRIBUTES_PER_LINE} + 1] = newLength;
        }
        `
    });
  }

  async function assertShaderCompiled(shaderModule) {
    // Compilation info gives us a useful, user-facing error message. Pipeline
    // creation is still awaited afterwards, so validation errors that only
    // surface at pipeline creation time are caught too.
    if (typeof shaderModule.getCompilationInfo !== 'function') return;

    const info = await shaderModule.getCompilationInfo();
    const errors = (info.messages || []).filter((message) => message.type === 'error');
    if (errors.length > 0) {
      throw toFieldError(errors[0].message, 'shader compilation failed', errors);
    }
  }

  function toFieldError(error, fallbackMessage, compilerMessages) {
    const hasMessage = error && typeof error.message === 'string' && error.message.length > 0;
    const message = hasMessage ? error.message : fallbackMessage;
    const wrapped = new Error(message);
    if (compilerMessages) wrapped.compilerMessages = compilerMessages;
    return wrapped;
  }
}
