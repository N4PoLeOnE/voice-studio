import { editSlot, slotAt, slotCount, slotSeconds, tiles, timeLabel } from './musicogram.js';
import { drawMusicFrame, drawSymbol } from './music-visuals.js';
import { exportMp4, mp4Type } from './music-export.js';

const $ = id => document.getElementById(id);
const audio = $('song');
const canvas = $('music-canvas');
const tileButtons = new Map(), slotButtons = [];
let song, songUrl, duration = 0, selection = 0, sequence = [];
let loading = false, exporting, animation, playingIndex = -1;

function status(message,error = false) {
  $('music-status').textContent = message;
  $('music-status').classList.toggle('error',error);
}
const title = () => $('music-title').value.trim() || 'Il nostro musicogramma';
const draw = (time = audio.currentTime) => drawMusicFrame(canvas,title(),sequence,duration,time);

function actions() {
  const locked = loading || !!exporting;
  $('pick-song').disabled = $('music-title').disabled = locked;
  $('export-music').disabled = locked || !song;
  $('clear-slot').disabled = locked || !sequence[selection]?.length;
  $('music-export-progress').hidden = !exporting;
  audio.inert = locked;
  for (const [id,button] of tileButtons) {
    button.disabled = locked || !song;
    button.setAttribute('aria-pressed',String(sequence[selection]?.includes(id) ?? false));
  }
  for (const [index,button] of slotButtons.entries()) {
    button.disabled = locked;
    if (index === selection) button.setAttribute('aria-current','true');
    else button.removeAttribute('aria-current');
  }
  $('slot-label').textContent = song
    ? 'Blocco '+(selection+1)+' · '+timeLabel(selection*slotSeconds)+'–'+timeLabel(Math.min(Math.ceil(duration),(selection+1)*slotSeconds))
    : 'Carica un MP3 per iniziare.';
}
function drawSlot(index) {
  slotButtons[index].lastElementChild.textContent = sequence[index].map(id => tiles[id].label).join(', ') || 'Aggiungi tessere';
}
for (const [id,{label}] of Object.entries(tiles)) {
  const button = document.createElement('button');
  button.type = 'button';
  const thumbnail = document.createElement('canvas');
  thumbnail.width = thumbnail.height = 96;
  thumbnail.setAttribute('aria-hidden','true');
  drawSymbol(thumbnail.getContext('2d'),id,0,0,96);
  button.append(thumbnail,document.createTextNode(label));
  button.onclick = () => {
    editSlot(sequence,selection,id);
    drawSlot(selection); actions(); draw();
  };
  tileButtons.set(id,button);
  $('tile-picker').append(button);
}
function showSequence() {
  slotButtons.length = 0;
  $('music-slots').replaceChildren();
  $('empty-sequence').hidden = !!sequence.length;
  for (const [index] of sequence.entries()) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'music-slot';
    const timing = document.createElement('small');
    timing.textContent = timeLabel(index*slotSeconds)+'–'+timeLabel(Math.min(Math.ceil(duration),(index+1)*slotSeconds));
    button.append(timing,document.createElement('span'));
    button.onclick = () => {
      selection = index;
      audio.currentTime = index * slotSeconds;
      actions(); draw(audio.currentTime);
    };
    slotButtons.push(button);
    drawSlot(index);
  }
  $('music-slots').append(...slotButtons);
}
function updatePreview() {
  if (exporting) return;
  draw();
  const index = slotAt(audio.currentTime,duration);
  if (index !== playingIndex) {
    slotButtons[playingIndex]?.classList.remove('is-playing');
    slotButtons[index]?.classList.add('is-playing');
    playingIndex = index;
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
$('clear-slot').onclick = () => {
  sequence[selection] = [];
  drawSlot(selection); actions(); draw();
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
      if (error || !slotCount(seconds)) reject(error || Error('Il file audio è illeggibile o vuoto.'));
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
  if (!/\.mp3$/i.test(file.name) && file.type !== 'audio/mpeg') {
    status('Scegli un file MP3.',true); return;
  }
  if (sequence.some(slot => slot.length) && !confirm('Sostituire la canzone e la sequenza di tessere?')) return;
  loading = true;
  audio.pause();
  actions();
  const url = URL.createObjectURL(file);
  try {
    duration = await inspectSong(url);
    if (songUrl) URL.revokeObjectURL(songUrl);
    songUrl = url;
    song = file;
    audio.src = url; audio.hidden = false;
    selection = 0; playingIndex = -1;
    sequence = Array.from({length:slotCount(duration)},() => []);
    $('music-title').value = file.name.replace(/\.mp3$/i,'').slice(0,60);
    showSequence(); draw(0);
    status('Canzone caricata. Seleziona un blocco e aggiungi le tessere.');
  } catch (error) {
    URL.revokeObjectURL(url);
    status(error.message,true);
  } finally { loading = false; actions(); }
};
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
  if (exporting || sequence.some(slot => slot.length)) event.preventDefault();
});
navigator.serviceWorker?.register('./sw.js').catch(() => {});
actions(); draw(0);
