import { spawnSync } from "node:child_process";

process.env.VITE_STATIC_DEMO = process.env.VITE_STATIC_DEMO || "true";
if (!process.env.VITE_BASE_PATH) {
  const repo = process.env.GITHUB_REPOSITORY?.split("/")[1];
  process.env.VITE_BASE_PATH = repo ? `/${repo}/` : "/company-org-structure/";
}

const result = spawnSync("npx", ["vite", "build", "--outDir", "dist/pages", "--emptyOutDir"], {
  stdio: "inherit",
  env: process.env,
  shell: process.platform === "win32",
});

process.exit(result.status ?? 1);
