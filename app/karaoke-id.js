export function videoId(input) {
  const value = input.trim();
  const valid = id => /^[\w-]{11}$/.test(id || '') ? id : null;
  if (valid(value)) return value;
  try {
    const url = new URL(value.includes('://') ? value : 'https://' + value);
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password) return null;
    const [, action, id] = url.pathname.split('/');
    if (url.hostname === 'youtu.be') return valid(action);
    if (!['youtube.com','www.youtube.com','m.youtube.com','www.youtube-nocookie.com'].includes(url.hostname)) return null;
    if (action === 'watch') return valid(url.searchParams.get('v'));
    return ['embed','shorts','live'].includes(action) ? valid(id) : null;
  } catch { return null; }
}
