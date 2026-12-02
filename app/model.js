export const settings = { gain: 1, pan: 0, offset: 0, trimStart: 0, trimEnd: null,
  low: 0, mid: 0, high: 0, echo: 0, verb: 0, comp: 0, mute: false, solo: false };
export const bounds = { gain:[0,2], pan:[-1,1], offset:[-Infinity,Infinity], trimStart:[0,Infinity],
  trimEnd:[0,Infinity], low:[-18,18], mid:[-18,18], high:[-18,18], echo:[0,1], verb:[0,1], comp:[0,1] };
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const pitchDefaults = { transpose: 0, tuneAmount: 0, tuneRoot: 0, tuneScale: 'chromatic' };
export const pitchFields = Object.keys(pitchDefaults);
export function pitchSettings(track) {
  const integer = (key, min, max) => Number.isFinite(track[key])
    ? clamp(Math.round(track[key]), min, max) : pitchDefaults[key];
  return {
    transpose: integer('transpose', -12, 12),
    tuneAmount: integer('tuneAmount', 0, 100),
    tuneRoot: integer('tuneRoot', 0, 11),
    tuneScale: ['major','minor'].includes(track.tuneScale) ? track.tuneScale : 'chromatic',
  };
}
export const makeProject = (name = 'Nuovo progetto') => ({ id: crypto.randomUUID(), name, updated: Date.now(), tracks: [] });
export const makeTrack = (name, kind, audio, offset = 0) => ({
  ...settings, ...pitchDefaults, id: crypto.randomUUID(), name, kind, audio, offset,
});
export function clip(track, duration, from = 0) {
  const start = clamp(track.trimStart, 0, duration);
  const end = clamp(track.trimEnd ?? duration, start, duration);
  const at = Math.max(from, track.offset);
  const input = start + at - track.offset;
  return { at, input, length: Math.max(0, end - input), end: track.offset + end - start };
}
export function audible(tracks, voiceOnly = false) {
  const candidates = tracks.filter(track => !track.mute && (!voiceOnly || track.kind === 'voice'));
  return candidates.some(track => track.solo) ? candidates.filter(track => track.solo) : candidates;
}
export function cleanTrack(raw, audio) {
  if (!raw || typeof raw.name !== 'string' || !['base', 'voice'].includes(raw.kind)) throw Error('Traccia non valida.');
  const track = makeTrack(raw.name.slice(0,100), raw.kind, audio);
  for (const [key, range] of Object.entries(bounds)) {
    if (Number.isFinite(raw[key])) track[key] = clamp(raw[key], ...range);
  }
  track.mute = raw.mute === true;
  track.solo = raw.solo === true;
  Object.assign(track,pitchSettings(raw));
  return track;
}
export const clock = seconds => {
  const tenths = Math.floor(Math.max(0, seconds) * 10);
  return String(Math.floor(tenths / 600)).padStart(2,'0') + ':' +
    String(Math.floor(tenths / 10) % 60).padStart(2,'0') + '.' + tenths % 10;
};
