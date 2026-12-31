import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const REQUIRED_MACHINE_FIELDS = [
  "layout",
  "maquina",
  "categoria",
  "hmiDefault",
  "csvUrl",
  "capabilities",
  "sections"
];

const REQUIRED_CAP_FIELDS = [
  "processType",
  "processLabel",
  "hasMolinero",
  "hasCiclo",
  "hasCronometro",
  "calcMode",
  "packUnit",
  "shiftHours",
  "cycleTolerance",
  "requiredFields",
  "stations"
];

function walkJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full === path.join(ROOT, "js", "vendor")) continue;
      walkJsFiles(full, out);
    } else if (/\.(js|mjs)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function loadHojasHmiFromCodeGs() {
  const gsPath = path.join(ROOT, "apps-script", "Code.gs");
  const code = fs.readFileSync(gsPath, "utf8");
  const sandbox = {};
  vm.runInNewContext(`${code}\n;globalThis.__HOJAS_HMI__ = CONFIG.HOJAS_HMI;`, sandbox, {
    filename: gsPath
  });
  return sandbox.__HOJAS_HMI__;
}

test("js/machines/*.js declare valid schemas, capabilities, unique keys, and match Code.gs HOJAS_HMI", async () => {
  const registryPath = path.join(ROOT, "js", "machines", "registry.js");
  const registry = await import(pathToFileURL(registryPath).href);

  const machinesDir = path.join(ROOT, "js", "machines");
  const machineFiles = fs
    .readdirSync(machinesDir)
    .filter((name) => name.endsWith(".js") && name !== "registry.js")
    .sort();

  assert.ok(machineFiles.length > 0, "Debe existir al menos un esquema en js/machines/");

  const fileLayouts = [];
  for (const file of machineFiles) {
    const mod = await import(pathToFileURL(path.join(machinesDir, file)).href);
    const machine = mod.default;
    assert.ok(machine && typeof machine === "object", `${file} debe exportar un objeto default`);

    for (const field of REQUIRED_MACHINE_FIELDS) {
      assert.ok(field in machine && machine[field] !== undefined && machine[field] !== null, `${file}: falta campo obligatorio "${field}"`);
    }

    assert.equal(typeof machine.layout, "string", `${file}: layout debe ser string`);
    assert.ok(machine.layout.trim().length > 0, `${file}: layout no puede estar vacío`);
    assert.match(machine.csvUrl, /^https:\/\/docs\.google\.com\/spreadsheets\//, `${file}: csvUrl debe apuntar a Google Sheets`);
    assert.ok(Array.isArray(machine.sections) && machine.sections.length > 0, `${file}: sections debe ser un arreglo no vacío`);

    const caps = machine.capabilities;
    assert.ok(caps && typeof caps === "object", `${file}: capabilities debe ser un objeto`);
    for (const capKey of REQUIRED_CAP_FIELDS) {
      assert.ok(capKey in caps && caps[capKey] !== undefined, `${file}: falta capabilities.${capKey}`);
    }
    assert.ok(Array.isArray(caps.requiredFields), `${file}: capabilities.requiredFields debe ser arreglo`);
    assert.equal(typeof caps.stations, "number", `${file}: capabilities.stations debe ser numérico`);
    assert.ok(caps.stations >= 1, `${file}: capabilities.stations debe ser >= 1`);

    const formSections = registry.getMachineFormSections(machine.layout);
    const seenKeys = new Set();
    for (const sec of formSections) {
      assert.ok(Array.isArray(sec.fields), `${file}/${sec.id}: fields debe ser arreglo`);
      for (const f of sec.fields) {
        assert.ok(f.key && typeof f.key === "string", `${file}/${sec.id}: campo sin key válida`);
        assert.equal(
          /(_actual|_pv)$/i.test(f.key),
          false,
          `${file}/${sec.id}: getMachineFormSections no debe emitir campos _actual/_pv ("${f.key}")`
        );
        assert.equal(
          seenKeys.has(f.key),
          false,
          `${file}: key duplicada "${f.key}" en sección "${sec.id}"`
        );
        seenKeys.add(f.key);
      }
    }

    const capsFromRegistry = registry.getMachineCapabilities(machine.layout);
    assert.equal(capsFromRegistry.processType, caps.processType, `${file}: getMachineCapabilities debe devolver processType`);

    fileLayouts.push(machine.layout);
  }

  const hojasHmi = loadHojasHmiFromCodeGs();
  assert.ok(hojasHmi && typeof hojasHmi === "object", "No se pudo leer CONFIG.HOJAS_HMI de Code.gs");

  assert.deepEqual(
    [...fileLayouts].sort(),
    Object.keys(hojasHmi).sort(),
    "Los layouts de js/machines/*.js deben coincidir 1:1 con CONFIG.HOJAS_HMI en apps-script/Code.gs"
  );
  assert.deepEqual(
    registry.MACHINES.map((m) => m.layout).sort(),
    [...fileLayouts].sort(),
    "MACHINES en registry.js debe registrar todos los archivos de js/machines/"
  );
});

test("No existen ocurrencias de PIN_ADMIN ni de la variable legacy esPet en js/", () => {
  const jsFiles = walkJsFiles(path.join(ROOT, "js"));
  assert.ok(jsFiles.length > 0, "Debe haber archivos JS en js/");

  for (const file of jsFiles) {
    const rel = path.relative(ROOT, file);
    const content = fs.readFileSync(file, "utf8");
    assert.equal(
      content.includes("PIN_ADMIN"),
      false,
      `${rel} no debe contener PIN_ADMIN`
    );
    assert.equal(
      /\besPet\b/.test(content),
      false,
      `${rel} no debe contener referencias a esPet (usar getMachineCapabilities)`
    );
  }
});

test("getMachinesByCategoria, máquinas previstas por proceso y capacidades de extrusora", async () => {
  const registryPath = path.join(ROOT, "js", "machines", "registry.js");
  const registry = await import(pathToFileURL(registryPath).href);

  const sopladoraAll = registry.getMachinesByCategoria("sopladora");
  const sopladoraImpl = registry.getMachinesByCategoria("sopladora", { includePlanned: false });
  assert.deepEqual(
    sopladoraImpl.map((m) => m.layout),
    ["qcm-75-1", "qcm-75", "bekum"]
  );
  assert.deepEqual(
    sopladoraAll.map((m) => m.layout),
    ["qcm-75-1", "qcm-75", "bekum", "qcm-55", "rogeflex-2", "rogeflex-3", "qcm-45"]
  );
  assert.equal(sopladoraAll.filter((m) => m.implemented).length, 3);
  assert.equal(sopladoraAll.filter((m) => !m.implemented).length, 4);

  const petAll = registry.getMachinesByCategoria("pet");
  const petImpl = registry.getMachinesByCategoria("pet", { includePlanned: false });
  assert.deepEqual(petImpl.map((m) => m.layout), ["pet-1"]);
  assert.deepEqual(petAll.map((m) => m.layout), ["pet-1", "pet-2", "pet-3", "pet-4", "pet-5"]);

  assert.deepEqual(registry.getMachinesByCategoria("inyeccion"), []);
  assert.deepEqual(registry.getMachinesByCategoria("extrusora"), []);

  const extCaps = registry.getCategoriaCapabilities("extrusora");
  assert.equal(extCaps.hasMolinero, false);
  assert.equal(extCaps.requiredFields.includes("mp1"), false);
  assert.deepEqual(extCaps.requiredFields, ["maquina", "desc", "pesoG", "foto"]);
});
