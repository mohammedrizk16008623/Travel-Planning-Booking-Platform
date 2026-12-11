// MapLibre runs its tile work in a Web Worker that it loads from a URL. Under
// a bundler that URL is wrong, so the worker is copied to public/vendor/ and
// the city view points MapLibre at it (setWorkerUrl). Runs before dev and build.
import { copyFile, mkdir } from "node:fs/promises";

await mkdir("public/vendor", { recursive: true });
await copyFile("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/vendor/maplibre-gl-worker.mjs");
