const DB_NAME = "org-structure-keys";
const STORE = "keys";
const KEY_ID = "data-key";

export async function saveRememberedKey(key: CryptoKey): Promise<void> {
  const db = await openDb();
  await txDone(db, "readwrite", (store) => store.put(key, KEY_ID));
}

export async function loadRememberedKey(): Promise<CryptoKey | null> {
  try {
    const db = await openDb();
    const value = await txRequest<CryptoKey | undefined>(db, "readonly", (store) => store.get(KEY_ID));
    return value ?? null;
  } catch {
    return null;
  }
}

export async function clearRememberedKey(): Promise<void> {
  try {
    const db = await openDb();
    await txDone(db, "readwrite", (store) => store.delete(KEY_ID));
  } catch {
    // Ignore private-mode failures.
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexedDB"));
  });
}

function txDone(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("indexedDB"));
  });
}

function txRequest<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = run(tx.objectStore(STORE));
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error ?? new Error("indexedDB"));
  });
}
