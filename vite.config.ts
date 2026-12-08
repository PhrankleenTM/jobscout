import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const authTarget = "https://ep-aged-mode-bdff80qn.neonauth.c-8.us-east-2.aws.neon.tech";
const authProxy = {
  "/neon-auth": {
    target: authTarget,
    changeOrigin: true,
    secure: true,
    rewrite: (path: string) => path.replace(/^\/neon-auth/, "/job_scout/auth"),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { proxy: authProxy },
  preview: { proxy: authProxy },
});
