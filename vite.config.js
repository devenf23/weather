// Pre-bundling breaks the reader's relative path to its .wasm file.
export default {
  optimizeDeps: {
    exclude: ["@openmeteo/file-reader", "@openmeteo/file-format-wasm"],
  },
};
