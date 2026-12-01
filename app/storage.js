const dbName = 'voice-studio:' + new URL('./', import.meta.url).pathname.replace(/assets\/$/, '');
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects', { keyPath: 'id' });
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opening = undefined; };
      resolve(request.result);
    };
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
  return opening;
}
async function transact(mode, operation) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('projects', mode);
    const request = operation(transaction.objectStore('projects'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error || request.error || Error('Scrittura interrotta.'));
  });
}
export const listProjects = () => transact('readonly', store => store.getAll());
export const saveProject = project => transact('readwrite', store => store.put(project));
export const deleteProject = id => transact('readwrite', store => store.delete(id));
