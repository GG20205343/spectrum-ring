/**
 * 播放列表持久化：把音频文件本身存进 IndexedDB。
 *
 * 为什么不用 localStorage：只有 5MB，且只能存字符串，两首歌就爆了。
 * 为什么不用 File System Access 的 handle：那东西每次打开都要重新授权，等于没记住。
 * IndexedDB 能直接存 Blob，file:// 下也能用（Chrome / Edge / 壁纸引擎都行）。
 *
 * 所有函数都不会抛到调用方：存不了就当没这功能，绝不能影响播放本身。
 */

const DB_NAME = 'spectrum-ring';
const STORE = 'tracks';
const DB_VERSION = 1;
const MAX_TRACKS = 60;
const MAX_BYTES = 600 * 1024 * 1024;

let dbPromise = null;

function available() {
  return typeof indexedDB !== 'undefined';
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('idb open failed'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

export async function listTracks() {
  if (!available()) return [];
  const db = await openDb();
  const rows = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  rows.sort((a, b) => (a.seq || 0) - (b.seq || 0) || a.id - b.id);
  return rows;
}

function putOne(db, rec) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const req = tx.objectStore(STORE).add(rec);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** 追加文件，返回与 files 一一对应的 id */
export async function addFiles(files) {
  if (!available() || !files || !files.length) return [];
  const db = await openDb();
  const rows = await listTracks();
  let seq = rows.reduce((m, r) => Math.max(m, r.seq || 0), 0);
  const ids = [];
  for (const file of files) {
    seq += 1;
    const id = await putOne(db, {
      name: file.name,
      type: file.type,
      size: file.size,
      lastModified: file.lastModified || Date.now(),
      blob: file,
      seq,
    });
    ids.push(id);
  }
  await prune();
  return ids;
}

/** 超过条数/体积上限时，从最早的开始扔，避免把用户的硬盘吃满 */
async function prune() {
  const rows = await listTracks();
  let total = rows.reduce((s, r) => s + (r.size || 0), 0);
  let extra = rows.length - MAX_TRACKS;
  for (const r of rows) {
    if (extra <= 0 && total <= MAX_BYTES) break;
    await removeTrack(r.id);
    total -= r.size || 0;
    extra -= 1;
  }
}

export async function removeTrack(id) {
  if (!available() || id === undefined || id === null) return;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) { /* noop */ }
}

export async function clearTracks() {
  if (!available()) return;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) { /* noop */ }
}

/** 按给定 id 顺序重写 seq（拖动排序后调用） */
export async function setOrder(ids) {
  if (!available()) return;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      ids.forEach((id, i) => {
        if (id === undefined || id === null) return;
        const get = store.get(id);
        get.onsuccess = () => {
          const rec = get.result;
          if (!rec) return;
          rec.seq = i + 1;
          store.put(rec);
        };
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) { /* noop */ }
}
