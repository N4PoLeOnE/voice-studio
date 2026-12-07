export const defaultTempo = 48;
export const tiles = {
  tambourine:{label:'Tamburelli',color:'#f5ab9d'},
  maracas:{label:'Maracas',color:'#f9d782'},
  sticks:{label:'Legnetti',color:'#e4ae92'},
  cymbals:{label:'Piatti',color:'#ffd56e'},
  jingles:{label:'Tamburelli a sonagli',color:'#91d6c3'},
  triangle:{label:'Triangolo',color:'#b8b2f6'},
};
export const symbols = ['P','●','●–●'];
export const beatNames = ['pausa','un colpo','due colpi'];
export const listen = {id:'listen',name:'Ascolta',instruments:[],beats:[0,0,0,0]};
export const starters = [
  {id:'verse',name:'Strofa',instruments:['maracas','sticks'],beats:[1,2,0,1]},
  {id:'chorus',name:'Ritornello',instruments:['cymbals','triangle'],beats:[2,1,0,2]},
];

export function cleanRhythm(value) {
  return {
    id:value.id,
    name:value.name.trim().slice(0,40),
    instruments:Object.keys(tiles).filter(id => value.instruments?.includes(id)),
    beats:Array.from({length:4},(_,i) => [0,1,2].includes(value.beats?.[i]) ? value.beats[i] : 0),
  };
}
export const beatSeconds = bpm => 60 / bpm;
export const barSeconds = bpm => 4 * beatSeconds(bpm);
export const barStart = (bar,timing) => timing.start + bar * barSeconds(timing.bpm);
export const barCount = timing => Math.max(0,Math.ceil((timing.duration - timing.start) / barSeconds(timing.bpm) - 1e-8));
export function positionAt(time,timing) {
  if (time < timing.start || !barCount(timing)) return {bar:-1,beat:0,part:0};
  const elapsed = Math.max(0,Math.min(time - timing.start,timing.duration-timing.start-1e-7));
  const position = elapsed / beatSeconds(timing.bpm);
  const beat = Math.floor(position + 1e-9);
  return {bar:Math.floor(beat/4),beat:beat % 4,part:position - beat};
}
export function nearestBar(time,timing) {
  return Math.max(0,Math.min(barCount(timing)-1,Math.round((time-timing.start)/barSeconds(timing.bpm))));
}
export function placeChange(changes, bar, rhythmId) {
  return [...changes.filter(item => item.bar !== bar),{bar,rhythmId}].sort((a,b) => a.bar-b.bar);
}
export function rhythmAt(bar,library,changes,overrides) {
  const change = changes.findLast(item => item.bar <= bar);
  return overrides.get(bar) || library.find(item => item.id === change?.rhythmId) || listen;
}
export function tempoFromTaps(taps) {
  if (taps.length < 4) return null;
  const gaps = taps.slice(1).map((tap,i) => tap-taps[i]).sort((a,b) => a-b);
  const middle = gaps[Math.floor(gaps.length / 2)];
  const bpm = Math.round(60 / middle);
  return bpm >= 30 && bpm <= 240 ? bpm : null;
}
export function timeLabel(seconds,tenths = false) {
  const at = Math.max(0,Math.floor(seconds + 1e-6));
  const label = Math.floor(at / 60) + ':' + String(at % 60).padStart(2,'0');
  return tenths ? label+'.'+Math.floor((seconds + 1e-6) * 10) % 10 : label;
}
