import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The FastAPI service serves the production build from src/fraud_graph/webui.
// During development, run `fraud-graph demo` (port 8080) and `npm run dev` side by side.
const backend = process.env.TRACEGRAPH_API ?? "http://127.0.0.1:8080";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../src/fraud_graph/webui",
    emptyOutDir: true,
    chunkSizeWarningLimit: 700,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": backend,
      "/static": backend,
      "/health": backend,
    },
  },
});
