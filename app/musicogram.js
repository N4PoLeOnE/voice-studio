export const slotSeconds = 5;
export const tiles = {
  clap: {label:'Battito di mani',color:'#f9ba8b'},
  drum: {label:'Tamburo',color:'#f5a3b8'},
  maracas: {label:'Maracas',color:'#f9d782'},
  triangle: {label:'Triangolo',color:'#b8b2f6'},
  sticks: {label:'Legnetti',color:'#e4ae92'},
  tambourine: {label:'Tamburello',color:'#91d6c3'},
  rest: {label:'Pausa',color:'#afc8eb'},
};
export const slotCount = duration => Number.isFinite(duration) && duration > 0 ? Math.ceil(duration / slotSeconds) : 0;
export function slotAt(time,duration) {
  return Math.max(0,Math.min(slotCount(duration) - 1,Math.floor(time / slotSeconds)));
}
export function editSlot(sequence,index,tile) {
  if (!sequence[index] || !Object.hasOwn(tiles,tile)) return;
  const slot = sequence[index];
  if (tile === 'rest') sequence[index] = slot.includes('rest') ? [] : ['rest'];
  else if (slot.includes(tile)) sequence[index] = slot.filter(id => id !== tile);
  else sequence[index] = [...slot.filter(id => id !== 'rest'),tile];
}
export function timeLabel(seconds) {
  const at = Math.max(0,Math.floor(seconds));
  return Math.floor(at / 60) + ':' + String(at % 60).padStart(2,'0');
}
