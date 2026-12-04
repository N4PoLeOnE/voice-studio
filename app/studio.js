import { bounds, clamp, clip, clock, makeProject, makeTrack, pitchFields, pitchSettings } from './model.js';
import { deleteProject, listProjects, saveProject } from './storage.js';
import { duration, peaks, renderMix, schedule } from './audio.js';
import { beginCapture, listMicrophones, testMicrophone } from './record.js';
import { processPitch } from './pitch-client.js';
import { backup, restore } from './zip.js';
import { videoId } from './karaoke-id.js';
import { setupMixer } from './mix-ui.js';
import { cleanMix } from './mix.js';
import { beginVoiceMonitor } from './voice-monitor.js';

const $ = id => document.getElementById(id);
const buffers = new Map();
const pitched = new Map();
const waveforms = new Map();
const rows = new Map();
let projects = [], current, context, position = 0, playback, recording, busy = true;
let player, karaokeTime = 0, karaokePlaying = false, pendingUpdate;
let writes = Promise.resolve();
let unsaved = false;
let countdown, monitoring;
const mixer = setupMixer({project:() => current,run,save:() => persist(),refresh:refreshMix,status,
  monitoring:() => !!monitoring,preview:updateMonitoring});

function status(message, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error',error);
}
function report(error) {
  if (error?.name === 'OverconstrainedError' && error.constraint === 'deviceId') {
    status('Il microfono selezionato non è disponibile. Scegline un altro.',true);
    return;
  }
  const readable = ['QuotaExceededError','NotAllowedError','NotFoundError','NotReadableError','EncodingError','NotSupportedError'];
  const messages = ['Spazio di archiviazione insufficiente.','Permesso per il microfono negato.',
    'Microfono non disponibile.','Microfono occupato o non accessibile.',
    'Il browser non riesce a decodificare questo audio.','Funzione o formato non supportato dal browser.'];
  const index = readable.indexOf(error?.name);
  status(index >= 0 ? messages[index] : error?.name === 'Error' ? error.message : 'Operazione non riuscita.',true);
}
function actions() {
  const locked = !current || busy || !!recording;
  for (const id of ['new','backup','restore','remove','import','play','export','title','seek','update']) $(id).disabled = locked;
  for (const id of ['microphone','microphone-test','count-in']) $(id).disabled = locked;
  for (const id of ['play','export','import','microphone','microphone-test','count-in']) $(id).disabled ||= !!monitoring;
  $('new').disabled = $('restore').disabled = busy || !!recording;
  $('stop').disabled = !playback && !recording && !countdown && !monitoring && position === 0;
  $('play').disabled ||= !current?.tracks.length;
  $('export').disabled ||= !current?.tracks.length;
  $('record').disabled = busy || !current || !!monitoring;
  $('record').textContent = recording ? '■ Termina registrazione' : '● Registra voce';
  for (const button of $('projects').querySelectorAll('button')) button.disabled = busy || !!recording;
  $('tracks').inert = busy || !!recording;
  mixer.sync(locked);
}
function persist(project = current) {
  project.updated = Date.now();
  const snapshot = structuredClone(project);
  writes = writes.catch(() => {}).then(async () => {
    try {
      await saveProject(snapshot);
      if (current?.id === snapshot.id && current.updated === snapshot.updated) unsaved = false;
    } catch (error) {
      unsaved = true;
      throw error;
    }
  });
  return writes;
}
async function run(operation, options = {}) {
  if (busy || (recording && !options.recording)) return;
  busy = true;
  actions();
  try { await operation(); } catch (error) { report(error); }
  finally { busy = false; actions(); }
}
function getContext() { return context ||= new AudioContext(); }
function updateMonitoring(config = cleanMix(current?.mix), before = mixer.before()) {
  monitoring?.update(config,before,$('mix-monitor-volume').valueAsNumber);
}
function stopMonitoring(message) {
  if (!monitoring) return;
  monitoring.close();
  monitoring = undefined;
  mixer.setMeters();
  mixer.resetComparison();
  mixer.tick(false);
  actions();
  if (message) status(message);
}
function showMicrophones(devices) {
  const select = $('microphone');
  const selected = select.value;
  const options = devices.map((device,index) => new Option(device.label || 'Microfono '+(index+1),device.deviceId));
  if (selected && !options.some(option => option.value === selected)) {
    options.push(new Option('Microfono non disponibile',selected));
  }
  select.replaceChildren(new Option('Predefinito del sistema',''),...options);
  select.value = selected;
}
function refreshMicrophones() { return listMicrophones().then(showMicrophones,() => {}); }
function waitSecond(signal) {
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort',cancel); resolve(); },1000);
    function cancel() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort',cancel,{once:true});
  });
}
async function countIn() {
  const controller = new AbortController();
  countdown = controller;
  actions();
  try {
    for (let second = 3; second > 0; second--) {
      controller.signal.throwIfAborted();
      status('Registrazione tra '+second+'…');
      await waitSecond(controller.signal);
    }
  } finally { countdown = undefined; actions(); }
}
function activePitch(track) {
  const settings = pitchSettings(track);
  if (track.kind === 'base') return settings.transpose ? {transpose:settings.transpose} : null;
  const { tuneAmount, tuneRoot, tuneScale } = settings;
  return tuneAmount ? {tuneAmount,tuneRoot,tuneScale} : null;
}
async function preparePitch(track) {
  const original = buffers.get(track.id);
  const options = activePitch(track);
  if (!original || !options) { pitched.delete(track.id); return; }
  const key = JSON.stringify(options);
  if (pitched.get(track.id)?.key === key) return;
  const buffer = await processPitch(getContext(),original,options);
  pitched.set(track.id,{key,buffer});
}
async function prepareMixPitch() {
  for (const track of current.tracks) await preparePitch(track);
}
function mixBuffers() {
  const mix = new Map(buffers);
  for (const [id,{buffer}] of pitched) mix.set(id,buffer);
  return mix;
}
async function decode(blob) {
  try { return await getContext().decodeAudioData(await blob.arrayBuffer()); }
  catch { throw Error('Audio illeggibile o formato non supportato dal browser.'); }
}
function showProjects() {
  $('projects').replaceChildren(...projects.slice().sort((a,b) => b.updated-a.updated).map(project => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = project.name;
    if (project.id === current?.id) button.setAttribute('aria-current','true');
    button.onclick = () => run(() => openProject(project));
    return button;
  }));
}
function endPlayback(reset = false) {
  if (playback) {
    position = getPosition();
    playback.dispose();
    playback = undefined;
    mixer.setMeters();
  }
  if (reset) position = 0;
  tick();
}
function getPosition() {
  if (!playback) return position;
  const elapsed = Math.max(0, context.currentTime - playback.when);
  return playback.from + elapsed;
}
function startAt(from) {
  const end = duration(current.tracks,buffers,current.mix);
  if (!end || from >= end) return;
  const scheduled = schedule(context,current.tracks,mixBuffers(),from,context.currentTime,false,
    {mix:current.mix,before:mixer.before(),meters:mixer.setMeters});
  playback = { from,...scheduled };
}
function tick() {
  if (!current) return;
  const end = duration(current.tracks,buffers,current.mix);
  const positionNow = getPosition();
  if (playback && positionNow >= end) {
    const active = playback;
    playback = undefined;
    position = recording ? end : 0;
    active.dispose();
    mixer.setMeters();
    actions();
  }
  const time = recording ? recording.at + Math.max(0, context.currentTime - recording.started) : getPosition();
  mixer.tick(!!playback || !!monitoring);
  $('clock').textContent = clock(time);
  $('seek').max = end;
  $('seek').value = Math.min(end,time);
  for (const row of rows.values()) {
    const canvas = row.querySelector('canvas');
    const playhead = row.querySelector('.playhead');
    playhead.hidden = !end;
    playhead.style.left = (end ? 100 * Math.min(end,time)/end : 0) + '%';
  }
}
setInterval(tick,55);

function wave(track, canvas) {
  const painter = canvas.getContext('2d');
  const {width,height} = canvas;
  painter.clearRect(0,0,width,height);
  painter.fillStyle = '#303342';
  for (let x = 0; x < width; x += width / 10) painter.fillRect(x,0,1,height);
  painter.fillRect(0,height/2,width,1);
  const buffer = buffers.get(track.id);
  if (!buffer) return;
  const end = duration(current.tracks,buffers,current.mix);
  if (!end) return;
  const amplitudes = waveforms.get(track.id);
  const {input, length, at} = clip(track,buffer.duration);
  if (!length) return;
  const begin = Math.floor(width * at / end);
  const finish = Math.min(width, Math.ceil(width * (at+length) / end));
  painter.fillStyle = track.kind === 'voice' ? '#b49cff' : '#6dd5b7';
  painter.globalAlpha = track.mute ? 0.28 : 1;
  for (let x = begin; x < finish; x += 3) {
    const sourceTime = input + Math.max(0,x / width * end - at);
    const amplitude = amplitudes[Math.min(amplitudes.length-1,Math.floor(sourceTime / buffer.duration * amplitudes.length))];
    const y = Math.max(1,amplitude * height * 0.45);
    painter.fillRect(x,height/2-y,2,y*2);
  }
  painter.globalAlpha = 1;
}
function redraw() {
  for (const track of current.tracks) wave(track,rows.get(track.id).querySelector('canvas'));
  tick();
}
function saveChange() {
  persist().then(() => status('Modifiche salvate su questo dispositivo.'),report);
}
function refreshMix() {
  if (playback) {
    const from = getPosition();
    endPlayback();
    startAt(from);
  }
  redraw();
  actions();
}
function addRow(track) {
  const row = $('track-template').content.firstElementChild.cloneNode(true);
  rows.set(track.id,row);
  const buffer = buffers.get(track.id);
  row.querySelector('.track-length').textContent = buffer ? clock(buffer.duration) : 'Audio illeggibile';
  const canvas = row.querySelector('canvas');
  const lane = document.createElement('div');
  lane.className = 'wave-container';
  canvas.replaceWith(lane);
  const playhead = document.createElement('span');
  playhead.className = 'playhead';
  lane.append(canvas,playhead);
  function showPitch() {
    const label = row.querySelector('.track-kind');
    label.textContent = track.kind === 'voice' ? 'VOCE' : 'BASE';
    label.dataset.kind = track.kind;
    for (const group of row.querySelectorAll('[data-pitch-kind]')) group.hidden = group.dataset.pitchKind !== track.kind;
    row.querySelector('[data-tune-root]').hidden = track.tuneScale === 'chromatic';
    for (const key of [...pitchFields,'kind']) {
      const field = row.querySelector('[data-field='+key+']');
      field.value = track[key];
      if (field.type === 'range') field.nextElementSibling.value = track[key];
    }
  }
  Object.assign(track,pitchSettings(track));
  showPitch();
  function changePitch(key,value) {
    return run(async () => {
      const next = {...track,[key]:value};
      Object.assign(next,pitchSettings(next));
      try {
        if (JSON.stringify(activePitch(next)) !== JSON.stringify(activePitch(track))) {
          status('Elaborazione intonazione in corso…');
          await preparePitch(next);
        }
        track[key] = next[key];
        refreshMix();
        await persist();
        status('Modifiche salvate su questo dispositivo.');
      } finally { showPitch(); }
    });
  }
  row.querySelector('[data-action=octave]').onclick = () => changePitch('transpose',-12);
  for (const field of row.querySelectorAll('[data-field]')) {
    const key = field.dataset.field;
    field.value = track[key] ?? '';
    if (key === 'name') field.setAttribute('aria-label','Nome traccia');
    if (key === 'trimEnd') field.placeholder = buffer?.duration.toFixed(2) ?? '';
    const output = field.type === 'range' ? field.nextElementSibling : null;
    if (output) output.value = track[key];
    field.oninput = () => { if (output) output.value = field.value; };
    field.onchange = () => {
      if (key === 'kind' || pitchFields.includes(key)) {
        const value = ['kind','tuneScale'].includes(key) ? field.value : Number(field.value);
        void changePitch(key,value);
        return;
      }
      if (key === 'name') track.name = field.value.trim() || 'Traccia';
      else if (key === 'trimEnd' && field.value === '') track[key] = null;
      else if (Number.isFinite(field.valueAsNumber)) track[key] = clamp(field.valueAsNumber,...bounds[key]);
      field.value = track[key] ?? '';
      if (output) output.value = track[key];
      refreshMix();
      saveChange();
    };
  }
  for (const action of ['mute','solo','delete']) {
    const button = row.querySelector('[data-action=' + action + ']');
    if (action !== 'delete') button.setAttribute('aria-pressed',String(track[action]));
    button.onclick = () => {
      if (action === 'delete') {
        if (!confirm('Rimuovere questa traccia dal progetto?')) return;
        current.tracks = current.tracks.filter(item => item.id !== track.id);
        buffers.delete(track.id); pitched.delete(track.id); waveforms.delete(track.id); rows.delete(track.id); row.remove();
        showEmpty();
      } else {
        track[action] = !track[action];
        button.setAttribute('aria-pressed',String(track[action]));
      }
      refreshMix(); saveChange();
    };
  }
  $('tracks').append(row);
}
function showEmpty() {
  if (current.tracks.length) { $('empty')?.remove(); return; }
  if ($('empty')) return;
  const empty = document.createElement('p');
  empty.id = 'empty';
  empty.textContent = 'Importa una base o registra la prima traccia vocale.';
  $('tracks').append(empty);
}
async function openProject(project) {
  stopMonitoring();
  endPlayback(true);
  current = project;
  mixer.reset();
  $('title').value = current.name;
  buffers.clear(); pitched.clear(); waveforms.clear(); rows.clear();
  $('tracks').replaceChildren();
  showProjects();
  let unreadable = 0;
  for (const track of project.tracks) {
    try {
      const buffer = await decode(track.audio);
      buffers.set(track.id,buffer);
      waveforms.set(track.id,peaks(buffer));
    } catch { unreadable++; }
    addRow(track);
  }
  showEmpty(); redraw();
  status(unreadable ? 'Alcune tracce del progetto non sono decodificabili.' : 'Progetto aperto sul dispositivo.',!!unreadable);
}
async function appendTracks(items) {
  current.tracks.push(...items.map(([track]) => track));
  try { await persist(); }
  catch (error) { current.tracks.splice(-items.length); unsaved = false; throw error; }
  for (const [track,buffer] of items) {
    buffers.set(track.id,buffer);
    waveforms.set(track.id,peaks(buffer));
    addRow(track);
  }
  showEmpty(); refreshMix();
}
function download(blob, extension) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (current.name.replace(/[<>:"/\\|?*\p{Cc}]/gu,'_').replace(/[. ]+$/,'').slice(0,80) || 'voice-studio') + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),60000);
}
function closeVideo() {
  player?.remove(); player = undefined;
  karaokePlaying = false; karaokeTime = 0;
  $('youtube-close').hidden = true;
  $('youtube-input').value = '';
}
$('new').onclick = () => run(async () => {
  const project = makeProject();
  await persist(project); projects.push(project); await openProject(project); $('title').focus(); $('title').select();
});
$('remove').onclick = () => {
  if (!confirm('Eliminare questo progetto dal browser?')) return;
  void run(async () => {
    await writes.catch(() => {});
    await deleteProject(current.id);
    projects = projects.filter(project => project !== current);
    unsaved = false;
    if (!projects.length) { const project = makeProject(); await persist(project); projects.push(project); }
    await openProject(projects[0]);
  });
};
$('title').onchange = () => {
  current.name = $('title').value.trim() || 'Nuovo progetto';
  $('title').value = current.name;
  saveChange(); showProjects(); actions();
};
$('import').onclick = () => $('audio').click();
$('audio').onchange = () => {
  const files = Array.from($('audio').files); $('audio').value = '';
  if (!files.length) return;
  void run(async () => {
    const items = [];
    let failed = 0;
    for (const file of files) {
      try { items.push([makeTrack(file.name.slice(0,100),'base',file),await decode(file)]); }
      catch { failed++; }
    }
    if (items.length) await appendTracks(items);
    status(failed ? 'Tracce importate: ' + items.length + '. File illeggibili: ' + failed + '.' : 'Audio importato sul dispositivo.',!!failed);
  });
};
$('backup').onclick = () => run(async () => {
  download(await backup(current),'zip');
  status('Backup ZIP scaricato.');
});
$('restore').onclick = () => $('zip').click();
$('zip').onchange = () => {
  const file = $('zip').files[0]; $('zip').value = '';
  if (!file) return;
  void run(async () => {
    const project = await restore(file);
    for (const track of project.tracks) await decode(track.audio);
    await persist(project); projects.push(project);
    await openProject(project); status('Backup importato come nuovo progetto.');
  });
};
$('play').onclick = () => run(async () => {
  const ctx = getContext();
  await ctx.resume();
  await prepareMixPitch();
  endPlayback();
  if (position >= duration(current.tracks,buffers,current.mix)) position = 0;
  startAt(position);
});
$('stop').onclick = () => {
  if (monitoring) stopMonitoring('Ascolto del microfono terminato.');
  else if (countdown) countdown.abort();
  else if (recording) void finishRecording();
  else { endPlayback(true); actions(); }
};
$('seek').oninput = () => {
  const target = Number($('seek').value);
  const wasPlaying = !!playback;
  endPlayback();
  position = target;
  if (wasPlaying) startAt(position);
  tick(); actions();
};
async function finishRecording() {
  await run(async () => {
    const take = recording;
    recording = undefined;
    endPlayback();
    if (player && karaokePlaying) player.contentWindow.postMessage('PAUSE','*');
    status('Salvataggio della registrazione…');
    const blob = await take.finish();
    if (!blob) throw Error('Nessun segnale audio registrato.');
    const track = makeTrack('Voce ' + (current.tracks.filter(item => item.kind === 'voice').length+1),'voice',blob,take.at);
    await appendTracks([[track,await decode(blob)]]);
    position = take.at;
    status('Registrazione salvata sul dispositivo.');
  },{recording:true});
}
$('record').onclick = () => recording ? finishRecording() : run(async () => {
  const ctx = getContext();
  await ctx.resume();
  await prepareMixPitch();
  status('In attesa del microfono…');
  let finish;
  try {
    finish = await beginCapture(ctx,finishRecording,$('microphone').value,$('count-in').checked ? countIn : undefined);
  } catch (error) {
    if (error?.name !== 'AbortError') throw error;
    status('Registrazione annullata.');
    return;
  }
  const from = karaokePlaying ? karaokeTime : getPosition();
  endPlayback();
  position = from;
  recording = {finish, at:from, started:ctx.currentTime};
  if (!karaokePlaying) startAt(from);
  status('Registrazione in corso.');
  void refreshMicrophones();
});
$('microphone-test').onclick = () => run(async () => {
  const meter = $('microphone-level');
  meter.value = 0;
  meter.hidden = false;
  status('Parla per verificare il segnale del microfono.');
  const level = rms => Math.max(0,1 + 20 * Math.log10(rms) / 60);
  try {
    const {loudest,microphones} = await testMicrophone(getContext(),$('microphone').value,rms => { meter.value = level(rms); });
    if (microphones) showMicrophones(microphones);
    meter.value = level(loudest);
    const heard = loudest >= .008;
    status(heard ? 'Segnale del microfono rilevato.' : 'Nessun segnale rilevato. Controlla il microfono selezionato.',!heard);
  } catch (error) {
    meter.hidden = true;
    throw error;
  }
});
void refreshMicrophones();
navigator.mediaDevices?.addEventListener('devicechange',refreshMicrophones);
$('mix-monitor-toggle').onclick = () => {
  if (monitoring) { stopMonitoring('Ascolto del microfono terminato.'); return; }
  void run(async () => {
    const ctx = getContext();
    await ctx.resume();
    endPlayback();
    if (player && karaokePlaying) player.contentWindow.postMessage('PAUSE','*');
    status('In attesa del microfono…');
    const monitor = await beginVoiceMonitor(ctx,$('microphone').value,() => stopMonitoring('Microfono scollegato.'));
    if (document.hidden) { monitor.close(); status('Prova del microfono interrotta.'); return; }
    monitoring = monitor;
    mixer.resetComparison();
    mixer.setMeters(monitor.meters);
    updateMonitoring();
    document.querySelector('.mix-advanced').open = true;
    status('Prova in cuffia attiva. Regola gli effetti in Avanzate.');
    void refreshMicrophones();
  });
};
$('mix-monitor-volume').oninput = () => updateMonitoring();
$('mix-monitor').ontoggle = () => {
  if (!$('mix-monitor').open) stopMonitoring('Ascolto del microfono terminato.');
};
document.addEventListener('visibilitychange',() => {
  if (document.hidden) stopMonitoring('Prova del microfono interrotta.');
});
window.addEventListener('pagehide',() => stopMonitoring());
$('export').onclick = () => run(async () => {
  const format = $('format').value;
  status('Rendering e codifica in corso…');
  await prepareMixPitch();
  const buffer = await renderMix(current.tracks,mixBuffers(),$('scope').value === 'voice',current.mix);
  const channels = Array.from({length:buffer.numberOfChannels},(_,index) => buffer.getChannelData(index).slice());
  const worker = format === 'mp3' ? new Worker('./mp3-worker.js') : new Worker('./encode.js',{type:'module'});
  try {
    const blob = await new Promise((resolve,reject) => {
      worker.onmessage = ({ data }) => data.error ? reject(Error(data.error)) : resolve(data.blob);
      worker.onerror = () => reject(Error('Il codificatore locale non è disponibile.'));
      worker.onmessageerror = () => reject(Error('Risposta non valida dal codificatore.'));
      worker.postMessage({channels,sampleRate:buffer.sampleRate,format},channels.map(channel => channel.buffer));
    });
    download(blob,format);
    status('Audio esportato sul dispositivo.');
  } finally { worker.terminate(); }
});
$('youtube-form').onsubmit = event => {
  event.preventDefault();
  const id = videoId($('youtube-input').value);
  if (!id) { status('Inserisci un link o un ID YouTube valido.',true); return; }
  closeVideo();
  player = document.createElement('iframe');
  player.title = 'Karaoke YouTube';
  player.setAttribute('sandbox','allow-scripts allow-presentation');
  player.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
  player.allowFullscreen = true;
  player.src = './karaoke.html#' + id;
  $('player').append(player);
  $('youtube-close').hidden = false;
};
$('youtube-close').onclick = closeVideo;
window.addEventListener('message', event => {
  if (!player || event.source !== player.contentWindow || event.origin !== 'null' || !event.data?.voiceStudioKaraoke) return;
  const {state,time} = event.data;
  if (state === 'playing' || state === 'paused') {
    karaokePlaying = state === 'playing';
    karaokeTime = Number.isFinite(time) ? Math.max(0,time) : 0;
  }
  if (state === 'error') status('YouTube non disponibile per questo video.',true);
});
window.addEventListener('beforeunload',event => {
  if (recording || busy || unsaved) event.preventDefault();
});
async function pwa() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    const check = () => {
      if (registration.waiting && navigator.serviceWorker.controller) {
        pendingUpdate = registration.waiting;
        $('update').hidden = false;
        actions();
      }
    };
    registration.addEventListener('updatefound',() => registration.installing?.addEventListener('statechange',check));
    check();
    let updating = false;
    $('update').onclick = async () => {
      try {
        await writes;
        updating = true;
        pendingUpdate?.postMessage('ACTIVATE_UPDATE');
      } catch (error) { report(error); }
    };
    navigator.serviceWorker.addEventListener('controllerchange',() => { if (updating) location.reload(); });
    await navigator.serviceWorker.ready;
    $('offline-state').textContent = 'Disponibile offline';
  } catch { $('offline-state').textContent = 'Offline non disponibile'; }
}
(async () => {
  actions();
  try {
    projects = await listProjects();
    if (!projects.length) {
      const project = makeProject('Prima sessione');
      await persist(project); projects.push(project);
    }
    projects.sort((a,b) => b.updated - a.updated);
    await openProject(projects[0]);
  } catch (error) { report(error); }
  finally { busy = false; actions(); }
  void mixer.loadPresets().catch(report);
  void pwa();
  try {
    const response = await fetch('./capabilities.json');
    if ((await response.json()).mp3) {
      $('format').prepend(new Option('MP3 · 192 kb/s','mp3'));
      $('format').value = 'mp3';
    } else $('export-info').textContent = 'Questa build include l’esportazione WAV.';
  } catch { /* Il formato WAV resta utilizzabile. */ }
})();
