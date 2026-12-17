import {
  env,
  InterruptableStoppingCriteria,
  StoppingCriteriaList,
  TextStreamer,
  pipeline,
  type ProgressInfo,
  type TextGenerationPipeline,
} from '@huggingface/transformers';

export type LocalTutorModelSize = 'fast' | 'balanced';

const MODEL_MAP: Record<LocalTutorModelSize, string> = {
  fast: 'HuggingFaceTB/SmolLM2-135M-Instruct',
  balanced: 'HuggingFaceTB/SmolLM2-360M-Instruct',
};

env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
}

type WorkerInbound =
  | { type: 'warmup'; modelSize?: LocalTutorModelSize }
  | {
      type: 'generate';
      requestId: string;
      modelSize?: LocalTutorModelSize;
      maxNewTokens?: number;
      temperature?: number;
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    }
  | { type: 'abort' };

type WorkerOutbound =
  | {
      type: 'status';
      status: 'loading' | 'ready';
      message?: string;
      progress?: number;
      device?: 'webgpu' | 'wasm';
      modelSize?: LocalTutorModelSize;
    }
  | { type: 'delta'; requestId: string; delta: string }
  | { type: 'done'; requestId: string }
  | { type: 'error'; requestId?: string; error: string };

let generatorPromise: Promise<TextGenerationPipeline> | null = null;
let loadedGenerator: TextGenerationPipeline | null = null;
let loadedModelSize: LocalTutorModelSize | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let activeStoppingCriteria: InterruptableStoppingCriteria | null = null;

function post(msg: WorkerOutbound): void {
  self.postMessage(msg);
}

self.addEventListener('error', (event) => {
  post({
    type: 'error',
    error: event.message || 'On-device AI encountered an unexpected runtime error.',
  });
});

self.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  post({
    type: 'error',
    error:
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'On-device AI stopped unexpectedly (not enough browser memory).',
  });
});

async function detectDeviceAndDtype(): Promise<{
  device: 'webgpu' | 'wasm';
  hasF16: boolean;
}> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: {
        requestAdapter?: () => Promise<{
          limits?: { maxBufferSize?: number };
          features?: { has?: (feature: string) => boolean };
        } | null>;
      };
    };
    if (nav.gpu?.requestAdapter) {
      const adapter = await nav.gpu.requestAdapter();
      const maxBuf = adapter?.limits?.maxBufferSize ?? 0;
      if (adapter && (maxBuf === 0 || maxBuf >= 256 * 1024 * 1024)) {
        const hasF16 = Boolean(adapter.features?.has?.('shader-f16'));
        return { device: 'webgpu', hasF16 };
      }
    }
  } catch {
    // Ignore WebGPU probe issues and use WASM
  }
  return { device: 'wasm', hasF16: false };
}

async function loadGenerator(modelSize: LocalTutorModelSize): Promise<TextGenerationPipeline> {
  if (loadedGenerator && loadedModelSize === modelSize) {
    return loadedGenerator;
  }
  if (generatorPromise && loadedModelSize === modelSize) {
    return generatorPromise;
  }

  if (loadedGenerator && loadedModelSize !== modelSize) {
    try {
      await loadedGenerator.dispose();
    } catch {
      // Ignore disposal errors
    }
    loadedGenerator = null;
    generatorPromise = null;
  }

  loadedModelSize = modelSize;
  const modelId = MODEL_MAP[modelSize];

  generatorPromise = (async () => {
    const { device: detectedDevice, hasF16 } = await detectDeviceAndDtype();
    const fileTotals = new Map<string, { loaded: number; total: number }>();

    const onProgress = (info: ProgressInfo) => {
      if (info.status === 'progress' && typeof info.file === 'string') {
        const loaded = typeof info.loaded === 'number' ? info.loaded : 0;
        const total = typeof info.total === 'number' ? info.total : 0;
        if (total > 0) {
          fileTotals.set(info.file, { loaded, total });
          let sumLoaded = 0;
          let sumTotal = 0;
          for (const entry of fileTotals.values()) {
            sumLoaded += entry.loaded;
            sumTotal += entry.total;
          }
          const pct = sumTotal > 0 ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100)) : 0;
          post({
            type: 'status',
            status: 'loading',
            progress: pct,
            modelSize,
            message:
              pct >= 99
                ? 'Starting AI engine...'
                : `Downloading free on-device AI (${pct}%)...`,
          });
        }
      } else if (info.status === 'done' && typeof info.file === 'string' && info.file.endsWith('.onnx')) {
        post({
          type: 'status',
          status: 'loading',
          progress: 99,
          modelSize,
          message: 'Initializing AI engine in memory...',
        });
      } else if (info.status === 'initiate') {
        post({
          type: 'status',
          status: 'loading',
          modelSize,
          message: 'Preparing free on-device AI...',
        });
      }
    };

    const attempts: Array<{ device: 'webgpu' | 'wasm'; dtype: 'q4f16' | 'q4' | 'q8' }> =
      detectedDevice === 'webgpu'
        ? [
            { device: 'webgpu', dtype: hasF16 ? 'q4f16' : 'q4' },
            { device: 'wasm', dtype: 'q8' },
          ]
        : [{ device: 'wasm', dtype: 'q8' }];

    let lastErr: unknown;
    for (let idx = 0; idx < attempts.length; idx += 1) {
      const { device, dtype } = attempts[idx];
      try {
        post({
          type: 'status',
          status: 'loading',
          progress: 0,
          modelSize,
          message:
            device === 'webgpu'
              ? 'Loading free on-device AI (WebGPU)...'
              : 'Loading free on-device AI (WASM)...',
        });

        const pipe = await pipeline('text-generation', modelId, {
          dtype,
          device,
          progress_callback: onProgress,
        });

        activeDevice = device;
        loadedGenerator = pipe;
        post({
          type: 'status',
          status: 'ready',
          progress: 100,
          device: activeDevice,
          modelSize,
          message: `On-device AI ready (${device.toUpperCase()})`,
        });
        return pipe;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (/out of memory|oom|allocation failed/i.test(msg)) {
          break;
        }
      }
    }

    generatorPromise = null;
    loadedModelSize = null;
    throw lastErr instanceof Error
      ? lastErr
      : new Error('Could not initialize the free on-device AI model.');
  })();

  return generatorPromise;
}

self.addEventListener('message', async (event: MessageEvent<WorkerInbound>) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'abort') {
    activeStoppingCriteria?.interrupt();
    return;
  }

  if (data.type === 'warmup') {
    try {
      await loadGenerator(data.modelSize ?? 'fast');
    } catch (err) {
      post({
        type: 'error',
        error: err instanceof Error ? err.message : 'Unable to load on-device AI model.',
      });
    }
    return;
  }

  if (data.type === 'generate') {
    const { requestId, messages } = data;
    const modelSize = data.modelSize ?? 'fast';
    try {
      const generator = await loadGenerator(modelSize);
      const stopper = new InterruptableStoppingCriteria();
      activeStoppingCriteria = stopper;
      const stoppingList = new StoppingCriteriaList();
      stoppingList.push(stopper);

      const streamer = new TextStreamer(generator.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (chunk: string) => {
          if (chunk) {
            post({ type: 'delta', requestId, delta: chunk });
          }
        },
      });

      const maxNewTokens =
        typeof data.maxNewTokens === 'number' && Number.isFinite(data.maxNewTokens)
          ? Math.max(64, Math.min(512, Math.round(data.maxNewTokens)))
          : 320;
      const temperature =
        typeof data.temperature === 'number' && Number.isFinite(data.temperature)
          ? Math.max(0.1, Math.min(1.0, data.temperature))
          : 0.55;

      await generator(messages, {
        max_new_tokens: maxNewTokens,
        do_sample: true,
        temperature,
        top_p: 0.9,
        repetition_penalty: 1.1,
        streamer,
        stopping_criteria: stoppingList,
      });

      activeStoppingCriteria = null;
      post({ type: 'done', requestId });
    } catch (err) {
      activeStoppingCriteria = null;
      post({
        type: 'error',
        requestId,
        error: err instanceof Error ? err.message : 'Failed to generate a response.',
      });
    }
  }
});
