export interface MediaStorage {
  get: (id: number) => Promise<Blob | undefined>;
  put: (id: number, data: Blob) => Promise<void>;
  remove: (id: number) => Promise<void>;
}

export function inMemoryMedia(): MediaStorage {
  const files = new Map<number, Blob>();
  return {
    get: async (id) => files.get(id),
    put: async (id, data) => { files.set(id, data); },
    remove: async (id) => { files.delete(id); },
  };
}

export function browserMedia(scope: string): MediaStorage {
  let database: Promise<IDBDatabase> | undefined;
  const open = () => {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("perfectly_mock_media", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("files");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return database;
  };

  const access = async <T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("files", mode);
      const request = operation(transaction.objectStore("files"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error("文件存储已中断"));
    });
  };

  return {
    get: (id) => access<Blob | undefined>("readonly", (store) => store.get([scope, id])),
    put: async (id, data) => { await access("readwrite", (store) => store.put(data, [scope, id])); },
    remove: async (id) => { await access("readwrite", (store) => store.delete([scope, id])); },
  };
}
