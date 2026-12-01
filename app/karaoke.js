const video = location.hash.slice(1);
const message = document.getElementById('message');
let player;
const notify = (state, time = 0) => parent.postMessage({voiceStudioKaraoke:true,state,time},location.origin);
const failed = () => {
  message.hidden = false;
  message.textContent = 'Video non riproducibile nel player. Verifica la connessione o scegli un altro video.';
  notify('error');
};
if (/^[\w-]{11}$/.test(video)) {
  const iframe = document.createElement('iframe');
  iframe.title = 'Video karaoke YouTube';
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.allowFullscreen = true;
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.src = 'https://www.youtube-nocookie.com/embed/' + video + '?enablejsapi=1&playsinline=1';
  document.body.append(iframe);
  const timeout = setTimeout(failed,15000);
  window.onYouTubeIframeAPIReady = () => {
    player = new window.YT.Player(iframe,{
      events:{
        onReady:() => { clearTimeout(timeout); message.hidden = true; notify('ready'); },
        onError:() => { clearTimeout(timeout); failed(); },
      },
    });
  };
  const loader = document.createElement('script');
  loader.src = 'https://www.youtube.com/iframe_api';
  loader.onerror = () => { clearTimeout(timeout); failed(); };
  document.head.append(loader);
  setInterval(() => {
    const state = player?.getPlayerState?.();
    const time = player?.getCurrentTime?.();
    if (Number.isFinite(time)) notify(state === 1 ? 'playing' : 'paused',time);
  },100);
  window.addEventListener('message', event => {
    if (event.source === parent && event.origin === location.origin && event.data === 'PAUSE') player?.pauseVideo?.();
  });
} else failed();
