import { resolve } from "node:path";
export default {
  devIndicators: false,
  outputFileTracingRoot: resolve(import.meta.dirname, "../.."),
  env: { CONTRIBTRACE_ROOT: resolve(import.meta.dirname, "../..") },
};
