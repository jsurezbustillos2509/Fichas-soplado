// Wrapper ligero sobre IndexedDB con fallback silencioso a memoria / localStorage

const DB_NAME = "fp-soplado-db";
const DB_VERSION = 1;
const STORE_NAME = "kv";

const memoryFallback = new Map();
let dbPromise = null;

function hasIndexedDB() {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

function openDb() {
  if (!hasIndexedDB()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch (e) {}
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch (e) {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function fallbackGet(key) {
  if (memoryFallback.has(key)) return memoryFallback.get(key);
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return undefined;
    const parsed = JSON.parse(raw);
    memoryFallback.set(key, parsed);
    return parsed;
  } catch (e) {
    return undefined;
  }
}

function fallbackSet(key, val) {
  memoryFallback.set(key, val);
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {}
}

function fallbackDelete(key) {
  memoryFallback.delete(key);
  try {
    localStorage.removeItem(key);
  } catch (e) {}
}

export async function idbGet(key) {
  const db = await openDb();
  if (!db) return fallbackGet(key);

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        if (req.result === undefined) {
          resolve(memoryFallback.has(key) ? memoryFallback.get(key) : undefined);
        } else {
          resolve(req.result);
        }
      };
      req.onerror = () => resolve(fallbackGet(key));
    } catch (e) {
      resolve(fallbackGet(key));
    }
  });
}

export async function idbSet(key, val) {
  memoryFallback.set(key, val);
  const db = await openDb();
  if (!db) {
    fallbackSet(key, val);
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(val, key);
      req.onsuccess = () => resolve();
      req.onerror = () => {
        fallbackSet(key, val);
        resolve();
      };
    } catch (e) {
      fallbackSet(key, val);
      resolve();
    }
  });
}

export async function idbDelete(key) {
  memoryFallback.delete(key);
  const db = await openDb();
  if (!db) {
    fallbackDelete(key);
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => {
        fallbackDelete(key);
        resolve();
      };
    } catch (e) {
      fallbackDelete(key);
      resolve();
    }
  });
}
