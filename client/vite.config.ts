import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "tailwindcss";
import autoprefixer from "autoprefixer";
import { fileURLToPath } from "node:url";
import theme from "./tailwind.config.js";

const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  root,
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        tailwind({
          ...theme,
          content: theme.content.map((glob) => root + glob),
        }),
        autoprefixer(),
      ],
    },
  },
  build: { outDir: "dist", target: "es2022" },
});
