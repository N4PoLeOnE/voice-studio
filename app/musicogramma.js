import {
  barCount, barStart, beatNames, cleanRhythm, defaultTempo, listen, nearestBar, placeChange, positionAt,
  rhythmAt, starters, symbols, tempoFromTaps, tiles, timeLabel,
} from './musicogram.js';
import { drawMusicFrame, drawSymbol } from './music-visuals.js';
import { exportMp4, mp4Type } from './music-export.js';

const $ = id => document.getElementById(id);
const audio = $('song'), canvas = $('music-canvas'), editor = $('rhythm-editor');
const libraryKey = 'voice-studio:musicogramma:ritmi-v1:' + new URL('./',document.baseURI).pathname;
const timing = {duration:0,bpm:defaultTempo,start:0};
const overrides = new Map(), tileButtons = new Map(), beatButtons = [];
let library = loadLibrary(), changes = [], taps = [], draft, editedBar;
let song, songUrl, loading = false, exporting, animation, wasFullscreen = false;
let activeSegment, activeBar;

function loadLibrary() {
  try {
    const data = JSON.parse(localStorage.getItem(libraryKey) || 'null');
    if (Array.isArray(data) && data.length) return data
      .filter(item => typeof item?.id === 'string' && item.id !== listen.id && typeof item.name === 'string')
      .map(cleanRhythm);
  } catch { /* Il repertorio iniziale resta disponibile. */ }
  return starters.map(cleanRhythm);
}
function status(message,error = false) {
  $('music-status').textContent = message;
  $('music-status').classList.toggle('error',error);
}
const title = () => $('music-title').value.trim() || 'Il nostro musicogramma';
const draw = (time = audio.currentTime) => drawMusicFrame(canvas,title(),timing,library,changes,overrides,time);
const labelFor = id => library.find(item => item.id === id)?.name || listen.name;
const clamp = (value,min,max) => Math.min(max,Math.max(min,value));

function actions() {
  const locked = loading || !!exporting;
  for (const id of ['pick-song','music-title','music-tempo','new-rhythm']) $(id).disabled = locked;
  for (const id of ['export-music','tap-tempo','music-start','set-music-start','insert-listen','custom-bar']) $(id).disabled = locked || !song;
  $('custom-bar').disabled ||= positionAt(audio.currentTime,timing).bar < 0;
  $('music-fullscreen').disabled = locked || !song || typeof canvas.requestFullscreen !== 'function';
  $('music-export-progress').hidden = !exporting;
  audio.inert = locked;
  $('rhythm-library').inert = $('music-segments').inert = $('music-refine').inert = locked;
  $('tempo-label').textContent = timing.bpm+' battiti/min';
}
function thumbnail(id) {
  const image = document.createElement('canvas');
  image.width = image.height = 96;
  image.setAttribute('aria-hidden','true');
  drawSymbol(image.getContext('2d'),id,0,0,96);
  return image;
}
function button(label,action,title = '') {
  const node = document.createElement('button');
  node.type = 'button'; node.textContent = label;
  if (title) node.setAttribute('aria-label',title);
  node.onclick = action;
  return node;
}
function showLibrary() {
  $('rhythm-library').replaceChildren(...library.map(rhythm => {
    const card = document.createElement('article');
    card.className = 'rhythm-card';
    const name = document.createElement('h3');
    name.textContent = rhythm.name;
    const icons = document.createElement('div');
    icons.className = 'rhythm-icons';
    for (const id of rhythm.instruments) {
      const icon = thumbnail(id);
      icon.title = tiles[id].label;
      icon.removeAttribute('aria-hidden');
      icon.setAttribute('role','img');
      icon.setAttribute('aria-label',tiles[id].label);
      icons.append(icon);
    }
    const beats = document.createElement('div');
    beats.className = 'rhythm-symbols';
    beats.setAttribute('aria-label',rhythm.beats.map(beat => beatNames[beat]).join(', '));
    for (const hit of rhythm.beats) {
      const symbol = document.createElement('span');
      symbol.textContent = symbols[hit];
      beats.append(symbol);
    }
    const group = document.createElement('div');
    group.className = 'music-actions';
    const use = button('Usa da qui',() => useRhythm(rhythm.id),'Usa '+rhythm.name+' da qui');
    use.disabled = !song;
    group.append(use,button('Modifica',() => openRhythm(rhythm),'Modifica '+rhythm.name));
    card.append(name,icons,beats,group);
    return card;
  }));
}
function seek(time) {
  audio.currentTime = clamp(time,0,timing.duration);
  updatePreview();
}
function useRhythm(id) {
  if (!song || exporting) return;
  const bar = nearestBar(audio.currentTime,timing);
  changes = placeChange(changes,bar,id);
  if (audio.paused) seek(barStart(bar,timing));
  showSequence();
  status(labelFor(id)+' da '+timeLabel(barStart(bar,timing),true)+'. Si ripete fino al cambio successivo.');
}
function showSequence() {
  const segments = $('music-segments'), list = $('music-changes');
  segments.replaceChildren(); list.replaceChildren();
  $('empty-sequence').hidden = !!song;
  activeSegment = activeBar = undefined;
  if (!song) return;
  const bars = barCount(timing);
  const markers = changes.filter(item => item.bar < bars);
  const sections = markers.map(item => ({at:barStart(item.bar,timing),id:item.rhythmId}));
  if (!sections.length || sections[0].at > 0) sections.unshift({at:0,id:'listen'});
  for (const [index, section] of sections.entries()) {
    const end = sections[index+1]?.at ?? timing.duration;
    const node = button(labelFor(section.id),() => seek(section.at));
    node.title = timeLabel(section.at,true)+' – '+timeLabel(end,true);
    node.dataset.at = section.at;
    node.style.setProperty('--segment',String(Math.max(.01,(end-section.at)/timing.duration)));
    segments.append(node);
  }
  for (const marker of markers) {
    const row = document.createElement('div');
    row.className = 'music-change';
    const note = document.createElement('span');
    note.textContent = timeLabel(barStart(marker.bar,timing),true)+' · '+labelFor(marker.rhythmId);
    function move(delta) {
      changes = placeChange(changes.filter(item => item !== marker),marker.bar+delta,marker.rhythmId);
      seek(barStart(marker.bar+delta,timing)); showSequence();
    }
    const earlier = button('← Una quartina',() => move(-1),'Anticipa '+note.textContent+' di una quartina');
    const later = button('Una quartina →',() => move(1),'Posticipa '+note.textContent+' di una quartina');
    earlier.disabled = marker.bar === 0 || markers.some(other => other.bar === marker.bar-1);
    later.disabled = marker.bar === bars-1 || markers.some(other => other.bar === marker.bar+1);
    row.append(note,earlier,later,button('Togli',() => {
      changes = changes.filter(item => item !== marker);
      showSequence();
    },'Togli il cambio '+note.textContent));
    list.append(row);
  }
  updatePreview();
}
function updatePreview() {
  if (exporting) return;
  draw();
  const bar = positionAt(audio.currentTime,timing).bar;
  if (bar !== activeBar) {
    activeBar = bar;
    $('custom-bar').textContent = bar >= 0 ? 'Personalizza quartina '+(bar+1) : 'Personalizza questa quartina';
    $('custom-bar').disabled = loading || !!exporting || bar < 0;
    $('clear-bar').hidden = !overrides.has(bar);
    let highlighted;
    for (const segment of $('music-segments').children) {
      if (Number(segment.dataset.at) <= audio.currentTime + 1e-6) highlighted = segment;
      else break;
    }
    if (highlighted !== activeSegment) {
      activeSegment?.removeAttribute('aria-current');
      highlighted?.setAttribute('aria-current','true');
      activeSegment = highlighted;
    }
  }
}
function animate() {
  updatePreview();
  if (!audio.paused && !exporting) animation = requestAnimationFrame(animate);
}
audio.addEventListener('play',() => {
  cancelAnimationFrame(animation);
  animate();
});
for (const event of ['pause','seeked','ended']) audio.addEventListener(event,updatePreview);
$('music-title').oninput = () => { if (!exporting) draw(); };
$('insert-listen').onclick = () => useRhythm(listen.id);

function updateEditor() {
  for (const [id,node] of tileButtons) node.setAttribute('aria-pressed',String(draft.instruments.includes(id)));
  for (const [index,node] of beatButtons.entries()) {
    node.lastElementChild.textContent = symbols[draft.beats[index]];
    node.setAttribute('aria-label','Battito '+(index+1)+', '+beatNames[draft.beats[index]]);
  }
}
for (const [id,{label}] of Object.entries(tiles)) {
  const node = button('',() => {
    draft.instruments = draft.instruments.includes(id) ? draft.instruments.filter(tile => tile !== id) : [...draft.instruments,id];
    updateEditor();
  });
  const image = thumbnail(id);
  image.setAttribute('aria-hidden','true');
  node.append(image,document.createTextNode(label));
  tileButtons.set(id,node);
  $('tile-picker').append(node);
}
for (let index = 0; index < 4; index++) {
  const node = button('',() => {
    draft.beats[index] = (draft.beats[index]+1) % 3;
    updateEditor();
  });
  const number = document.createElement('small');
  number.textContent = index+1;
  node.append(number,document.createElement('span'));
  beatButtons.push(node);
  $('beat-picker').append(node);
}
function openRhythm(rhythm,bar) {
  draft = rhythm ? cleanRhythm(rhythm) : {id:crypto.randomUUID(),name:'',instruments:[],beats:[1,1,1,1]};
  editedBar = bar;
  $('rhythm-editor-title').textContent = bar !== undefined ? 'Quartina '+(bar+1) : rhythm ? 'Modifica ritmo' : 'Nuovo ritmo';
  $('rhythm-name').value = draft.name;
  updateEditor();
  editor.showModal();
  $('rhythm-name').focus();
}
$('new-rhythm').onclick = () => openRhythm();
$('cancel-rhythm').onclick = () => editor.close();
$('custom-bar').onclick = () => {
  const {bar} = positionAt(audio.currentTime,timing);
  if (bar < 0) return;
  audio.pause();
  openRhythm(rhythmAt(bar,library,changes,overrides),bar);
};
$('clear-bar').onclick = () => {
  overrides.delete(positionAt(audio.currentTime,timing).bar);
  showSequence();
  status('Quartina riportata al ritmo della sezione.');
};
$('rhythm-form').onsubmit = event => {
  event.preventDefault();
  draft.name = $('rhythm-name').value.trim();
  if (!draft.name) { $('rhythm-name').focus(); return; }
  const rhythm = cleanRhythm(draft);
  if (editedBar !== undefined) {
    overrides.set(editedBar,rhythm);
    status('Modificata solo la quartina '+(editedBar+1)+'.');
  } else {
    const next = library.some(item => item.id === rhythm.id)
      ? library.map(item => item.id === rhythm.id ? rhythm : item) : [...library,rhythm];
    try {
      localStorage.setItem(libraryKey,JSON.stringify(next));
    } catch { status('Impossibile salvare il ritmo in questo browser.',true); editor.close(); return; }
    library = next;
    showLibrary();
    status('Ritmo salvato. Puoi riusarlo anche con un’altra canzone.');
  }
  editor.close();
  showSequence();
};

function updateTiming() {
  $('music-tempo').value = timing.bpm;
  $('music-start').value = Number(timing.start.toFixed(2));
  showSequence(); actions();
}
$('music-tempo').onchange = () => {
  timing.bpm = clamp(Math.round($('music-tempo').valueAsNumber || timing.bpm),30,240);
  updateTiming();
};
$('music-start').onchange = () => {
  timing.start = clamp($('music-start').valueAsNumber || 0,0,Math.max(0,timing.duration-.05));
  updateTiming();
};
$('set-music-start').onclick = () => {
  timing.start = clamp(audio.currentTime,0,Math.max(0,timing.duration-.05));
  updateTiming();
  status('Primo battito impostato a '+timeLabel(timing.start,true)+'.');
};
$('tap-tempo').onclick = () => {
  if (audio.paused || audio.ended) {
    status('Avvia la canzone, poi premi quattro volte seguendo il battito.');
    return;
  }
  const at = audio.currentTime;
  const previous = taps.at(-1);
  if (previous !== undefined && (at - previous > 2.2 || at < previous)) taps = [];
  if (taps.length && at - taps.at(-1) < .20) return;
  taps.push(at);
  if (taps.length < 4) {
    $('tap-hint').textContent = taps.length+' / 4 battiti';
    return;
  }
  const bpm = tempoFromTaps(taps);
  taps = [];
  $('tap-hint').textContent = bpm
    ? 'Tempo impostato. Il primo battito si regola in Sincronizzazione.'
    : 'Non ho trovato un tempo valido. Prova di nuovo.';
  if (bpm) { timing.bpm = bpm; updateTiming(); }
};

function inspectSong(url) {
  return new Promise((resolve,reject) => {
    const probe = new Audio();
    const timer = setTimeout(() => finish(Error('Tempo scaduto durante l’apertura del file.')),15000);
    function finish(error) {
      clearTimeout(timer);
      const seconds = probe.duration;
      probe.onloadedmetadata = probe.onerror = null;
      probe.removeAttribute('src'); probe.load();
      if (error || !Number.isFinite(seconds) || seconds <= 0) reject(error || Error('Il file audio è illeggibile o vuoto.'));
      else resolve(seconds);
    }
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => finish();
    probe.onerror = () => finish(Error('Il browser non riesce a leggere questo MP3.'));
    probe.src = url;
  });
}
$('pick-song').onclick = () => $('song-file').click();
$('song-file').onchange = async () => {
  const file = $('song-file').files[0];
  $('song-file').value = '';
  if (!file || loading || exporting) return;
  if (!/\.mp3$/i.test(file.name) && file.type !== 'audio/mpeg') { status('Scegli un file MP3.',true); return; }
  if ((changes.length || overrides.size) && !confirm('Sostituire la canzone e la sua sequenza?')) return;
  loading = true;
  audio.pause();
  actions();
  const url = URL.createObjectURL(file);
  try {
    const duration = await inspectSong(url);
    if (songUrl) URL.revokeObjectURL(songUrl);
    songUrl = url; song = file;
    audio.src = url; audio.hidden = false;
    Object.assign(timing,{duration,bpm:defaultTempo,start:0});
    changes = []; taps = []; overrides.clear();
    $('music-title').value = file.name.replace(/\.mp3$/i,'').slice(0,60);
    showLibrary(); updateTiming(); draw(0);
    status('Canzone caricata. Ascoltala e applica un ritmo con “Usa da qui”.');
  } catch (error) {
    URL.revokeObjectURL(url);
    status(error.message,true);
  } finally { loading = false; actions(); }
};
$('music-fullscreen').onclick = async () => {
  try {
    const screen = canvas.requestFullscreen();
    const playing = audio.play();
    await Promise.all([screen,playing]);
  } catch { status('Impossibile avviare la proiezione a schermo intero.',true); }
};
document.addEventListener('fullscreenchange',() => {
  if (wasFullscreen && document.fullscreenElement !== canvas) audio.pause();
  wasFullscreen = document.fullscreenElement === canvas;
});
document.addEventListener('keydown',event => {
  if (document.fullscreenElement !== canvas || event.code !== 'Space') return;
  event.preventDefault();
  if (audio.paused) void audio.play().catch(() => {});
  else audio.pause();
});
$('export-music').onclick = async () => {
  if (!song || exporting) return;
  if (!mp4Type() || typeof canvas.captureStream !== 'function') {
    status('La codifica MP4 non è disponibile in questo browser. Prova con Chrome o Edge aggiornati.',true);
    return;
  }
  audio.pause();
  const controller = new AbortController();
  exporting = controller;
  const signal = controller.signal;
  $('music-progress-bar').value = 0;
  actions();
  status('L’esportazione dura circa quanto la canzone. Tieni aperta questa scheda.');
  let context;
  try {
    context = new AudioContext();
    await context.resume();
    const buffer = await context.decodeAudioData(await song.arrayBuffer());
    if (document.hidden) controller.abort(Error('Mantieni visibile la scheda durante l’esportazione.'));
    const output = await exportMp4({canvas,context,buffer,draw,signal,progress:value => { $('music-progress-bar').value = value; }});
    const filename = title().replace(/[<>:"/\\|?*\p{Cc}]/gu,'_').replace(/[. ]+$/,'') || 'Musicogramma';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(output);
    link.download = filename + '.mp4';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),60000);
    status('MP4 pronto. Controlla i download del browser.');
  } catch (error) {
    const message = signal.aborted ? signal.reason.message : error.name === 'EncodingError'
      ? 'Impossibile decodificare la canzone.' : error.message;
    status(message || 'Esportazione non riuscita.',!signal.aborted || signal.reason.name !== 'AbortError');
  } finally {
    await context?.close().catch(() => {});
    exporting = undefined;
    actions(); updatePreview();
  }
};
$('cancel-music').onclick = () => exporting?.abort(new DOMException('Esportazione annullata.','AbortError'));
document.addEventListener('visibilitychange',() => {
  if (document.hidden) exporting?.abort(Error('Esportazione interrotta. Mantieni visibile la scheda e riprova.'));
});
window.addEventListener('beforeunload',event => {
  if (exporting || changes.length || overrides.size) event.preventDefault();
});
navigator.serviceWorker?.register('./sw.js').catch(() => {});
showLibrary(); actions(); draw(0);
