const dbName = 'voice-studio:' + new URL('./', import.meta.url).pathname.replace(/assets\/$/, '');
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects',{keyPath:'id'});
      db.createObjectStore('mix-presets',{keyPath:'id'});
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opening = undefined; };
      resolve(request.result);
    };
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
  return opening;
}
async function transact(mode, operation, collection = 'projects') {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(collection, mode);
    const request = operation(transaction.objectStore(collection));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error || request.error || Error('Scrittura interrotta.'));
  });
}
export const listProjects = () => transact('readonly', store => store.getAll());
export const saveProject = project => transact('readwrite', store => store.put(project));
export const deleteProject = id => transact('readwrite', store => store.delete(id));
export const listMixPresets = () => transact('readonly',store => store.getAll(),'mix-presets');
export const saveMixPreset = preset => transact('readwrite',store => store.put(preset),'mix-presets');
