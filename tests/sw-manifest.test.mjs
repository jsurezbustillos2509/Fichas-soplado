import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CSS_FILES = [
  "css/tokens.css",
  "css/base.css",
  "css/components.css",
  "css/views.css",
  "css/print.css"
];

function extractPrecacheAssets(swSource) {
  const match = swSource.match(/const\s+PRECACHE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(match, "No se encontró el arreglo PRECACHE_ASSETS en sw.js");
  return [...match[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
}

function checkBalancedBraces(cssSource) {
  let depth = 0;
  let minDepth = 0;
  let inComment = false;
  let quote = null;

  for (let i = 0; i < cssSource.length; i++) {
    const ch = cssSource[i];
    const next = cssSource[i + 1];

    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        i++;
      }
      continue;
    }

    if (quote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === "/" && next === "*") {
      inComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth < minDepth) minDepth = depth;
    }
  }

  return { depth, minDepth, inComment, unclosedQuote: Boolean(quote) };
}

test("PRECACHE_ASSETS de sw.js existen en disco", () => {
  const swPath = path.join(ROOT, "sw.js");
  const swSource = fs.readFileSync(swPath, "utf8");
  const assets = extractPrecacheAssets(swSource);
  assert.ok(assets.length > 0, "PRECACHE_ASSETS no puede estar vacío");

  const missing = [];
  for (const raw of assets) {
    const clean = raw.replace(/^\.\//, "");
    const target = clean === "" ? "index.html" : clean;
    if (!fs.existsSync(path.join(ROOT, target))) {
      missing.push(raw);
    }
  }
  assert.deepEqual(missing, [], `Assets faltantes en PRECACHE_ASSETS: ${missing.join(", ")}`);
});

test("Iconos de manifest.json e img/icons/*.png existen y tienen firma mágica PNG real", () => {
  const manifestPath = path.join(ROOT, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  const iconPaths = new Set();
  for (const icon of manifest.icons || []) {
    if (icon.src) iconPaths.add(icon.src);
  }
  for (const sc of manifest.shortcuts || []) {
    for (const icon of sc.icons || []) {
      if (icon.src) iconPaths.add(icon.src);
    }
  }

  assert.ok(iconPaths.size > 0, "manifest.json debe declarar iconos");

  for (const rel of iconPaths) {
    const full = path.join(ROOT, rel.replace(/^\.\//, ""));
    assert.ok(fs.existsSync(full), `Icono faltante en disco: ${rel}`);
    if (rel.toLowerCase().endsWith(".png")) {
      const buf = fs.readFileSync(full);
      assert.ok(buf.length >= 8, `PNG truncado: ${rel}`);
      assert.deepEqual(
        buf.subarray(0, 8),
        PNG_MAGIC,
        `Firma mágica PNG inválida en ${rel}`
      );
    }
  }

  const iconsDir = path.join(ROOT, "img", "icons");
  if (fs.existsSync(iconsDir)) {
    for (const file of fs.readdirSync(iconsDir)) {
      if (!file.toLowerCase().endsWith(".png")) continue;
      const buf = fs.readFileSync(path.join(iconsDir, file));
      assert.deepEqual(
        buf.subarray(0, 8),
        PNG_MAGIC,
        `Firma mágica PNG inválida en img/icons/${file}`
      );
    }
  }
});

test("Los 5 archivos CSS existen con llaves balanceadas y styles.css fue eliminado", () => {
  assert.equal(
    fs.existsSync(path.join(ROOT, "css", "styles.css")),
    false,
    "css/styles.css debe haber sido eliminado tras la modularización"
  );

  for (const rel of CSS_FILES) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Falta archivo CSS modular: ${rel}`);
    const content = fs.readFileSync(full, "utf8");
    const balance = checkBalancedBraces(content);
    assert.equal(balance.depth, 0, `${rel}: llaves desbalanceadas (depth=${balance.depth})`);
    assert.equal(balance.minDepth, 0, `${rel}: llave de cierre extra (minDepth=${balance.minDepth})`);
    assert.equal(balance.inComment, false, `${rel}: comentario CSS sin cerrar`);
    assert.equal(balance.unclosedQuote, false, `${rel}: comilla sin cerrar`);
  }
});
