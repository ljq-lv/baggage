import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outputDir = path.join(root, "www");

const runtimeFiles = ["index.html", "app.js", "styles.css"];
const runtimeDataFiles = [
  "device-info.json",
  "points-manifest.json",
  "reference-points.json",
  "responsibility-zones.json",
  "search-index.json"
];

function includeFloorAsset(source) {
  const base = path.basename(source);
  if (base.startsWith("._")) return false;
  if (source.includes(`${path.sep}png-backup`) || source.includes(`${path.sep}mobile`)) return false;
  if (source === path.join(root, "assets", "floors")) return true;
  const ext = path.extname(base).toLowerCase();
  return ext === ".jpg" || ext === ".jpeg" || ext === ".webp" || base === "manifest.json";
}

function includeRuntimeData(source) {
  return !path.basename(source).startsWith("._");
}

await rm(outputDir, { recursive: true, force: true });
await mkdir(path.join(outputDir, "data"), { recursive: true });
await mkdir(path.join(outputDir, "assets", "floors"), { recursive: true });

for (const file of runtimeFiles) {
  await cp(path.join(root, file), path.join(outputDir, file));
}

await cp(path.join(root, "assets", "floors"), path.join(outputDir, "assets", "floors"), {
  recursive: true,
  filter: includeFloorAsset
});

for (const file of runtimeDataFiles) {
  await cp(path.join(root, "data", file), path.join(outputDir, "data", file));
}

await cp(path.join(root, "data", "drawings"), path.join(outputDir, "data", "drawings"), {
  recursive: true,
  filter: includeRuntimeData
});

const indexPath = path.join(outputDir, "index.html");
const indexHtml = await readFile(indexPath, "utf8");
if (!indexHtml.includes('name="theme-color"')) {
  await writeFile(
    indexPath,
    indexHtml.replace(
      "</head>",
      '    <meta name="theme-color" content="#0f766e">\n  </head>'
    ),
    "utf8"
  );
}

async function directorySize(directory) {
  let total = 0;
  const entries = await import("node:fs/promises").then((fs) =>
    fs.readdir(directory, { withFileTypes: true })
  );
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) total += await directorySize(fullPath);
    else total += (await stat(fullPath)).size;
  }
  return total;
}

const size = await directorySize(outputDir);
console.log(`Android web assets: ${(size / 1024 / 1024).toFixed(1)} MB`);
