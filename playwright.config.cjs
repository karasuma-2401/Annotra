module.exports = {
  workers: 1,
  testDir: "./tests/e2e",
  testIgnore: ["**/private/**","**/node_modules/**","**/design/**"],
  use: {
    channel: "msedge",
    baseURL: "http://127.0.0.1:18761",
    viewport: { width: 1366, height: 768 },
  },
  webServer: {
    command: ".venv\\Scripts\\python.exe -m uvicorn backend.server:app --port 18761",
    env: {
      STUDIO_MODE: "local",
      STUDIO_DB: "sqlite:///private/test-" + Date.now() + ".sqlite",
      STUDIO_MANIFEST: "private/fixture/manifest.json",
    },
    port: 18761,
  },
};
