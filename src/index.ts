/**
 * Cloudflare Worker — onnxruntime-web WASM inference example
 *
 * Works around two workerd limitations:
 *   1. WebAssembly.compile() is blocked by embedder → use pre-compiled CompiledWasm module
 *   2. import.meta.url is empty → bypass locateFile / wasmPaths with instantiateWasm callback
 *
 * See build.mjs for the esbuild + patch pipeline.
 */

// These imports are resolved by wrangler module rules at deploy time.
// The build script injects them as static imports in the bundle preamble.
//   [[rules]] type = "CompiledWasm" → import gives WebAssembly.Module
//   [[rules]] type = "Data"         → import gives ArrayBuffer
// Access them at runtime via globalThis (set in the bundle preamble by build.mjs):
//   globalThis.__ORT_WASM__         = <WebAssembly.Module>
//   globalThis.__MODEL_BYTES__      = <ArrayBuffer>

import * as ort from "onnxruntime-web";

declare const __ORT_WASM__: WebAssembly.Module;     // injected by build.mjs preamble
declare const __MODEL_BYTES__: ArrayBuffer;          // injected by build.mjs preamble

let session: ort.InferenceSession | null = null;

async function getSession(): Promise<ort.InferenceSession> {
  if (session) return session;

  // 1. Tell ORT not to try resolving wasm by URL (import.meta.url is empty in workerd)
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm: "dummy.wasm" };

  // 2. The build script injects an `instantiateWasm` callback on the Emscripten config
  //    right before the factory call. This gives ORT a pre-compiled WebAssembly.Module
  //    instead of calling the blocked WebAssembly.compile(). No further config needed here.

  session = await ort.InferenceSession.create(new Uint8Array(__MODEL_BYTES__), {
    executionProviders: ["wasm"],
  });
  return session;
}

export default {
  async fetch(req: Request): Promise<Response> {
    const sess = await getSession();

    // Example: run a dummy float32 input through the model
    // Replace with your actual model's input shape
    const dummyInput = new ort.Tensor("float32", new Float32Array(1 * 512).fill(0), [1, 512]);
    const results = await sess.run({ input: dummyInput });
    const output = results["output"]?.data?.[0];

    return Response.json({ output });
  },
};
