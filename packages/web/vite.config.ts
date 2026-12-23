import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    // "pnpm dev" runs the server next to this one.
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:4317" },
  },
});
