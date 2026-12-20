import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rolldownOptions: {
      input: ["index.html", "privacy.html", "terms.html"],
    },
  },
});
