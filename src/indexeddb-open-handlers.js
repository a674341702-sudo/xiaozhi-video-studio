export function createIndexedDbOpenHandlers(resolve, reject) {
  let settled = false;
  let blocked = false;

  return {
    success(database) {
      // An onblocked event rejects the caller, but IndexedDB may still later
      // deliver onsuccess after the other tab closes. Close that late handle.
      if (blocked || settled) {
        try { database?.close?.(); } catch (_) {}
        return;
      }
      settled = true;
      resolve(database);
    },
    error(error) {
      if (settled) return;
      settled = true;
      reject(error);
    },
    blocked() {
      if (settled) return;
      blocked = true;
      settled = true;
      reject(new Error('本机存储正在被其他页面占用，请关闭重复打开的工作台后重试'));
    }
  };
}
