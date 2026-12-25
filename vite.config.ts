import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  base: "/pdf-insight/",
  server: { port: 5188, strictPort: true },
  build: { chunkSizeWarningLimit: 750 },
});
