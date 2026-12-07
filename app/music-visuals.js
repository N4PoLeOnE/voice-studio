import { beatNames, positionAt, rhythmAt, tiles } from './musicogram.js';

export function drawSymbol(ctx,id,x,y,size) {
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(size / 100,size / 100);
  ctx.strokeStyle = '#21182e';
  ctx.fillStyle = tiles[id].color;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  function line(points, fill = false) {
    ctx.beginPath();
    for (const [index,[a,b]] of points.entries()) index ? ctx.lineTo(a,b) : ctx.moveTo(a,b);
    if (fill) { ctx.closePath(); ctx.fill(); }
    ctx.stroke();
  }
  function oval(x,y,rx,ry,fill = true) {
    ctx.beginPath();
    ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);
    if (fill) ctx.fill();
    ctx.stroke();
  }
  if (id === 'maracas') {
    function maraca(angle,x,y) {
      ctx.save(); ctx.translate(x,y); ctx.rotate(angle);
      line([[-4,53],[4,53],[4,21],[-4,21]],true);
      oval(0,12,14,20); line([[-12,14],[12,14]]);
      ctx.restore();
    }
    maraca(.65,32,28); maraca(-.55,68,31);
  } else if (id === 'triangle') {
    line([[71,76],[18,76],[51,19],[83,73]]);
    line([[63,85],[90,56]]);
    oval(90,55,2,2);
  } else if (id === 'sticks') {
    line([[18,75],[25,84],[81,37],[74,28]],true);
    line([[22,28],[16,37],[74,80],[80,72]],true);
    line([[38,16],[35,24]]); line([[57,13],[58,22]]);
  } else if (id === 'cymbals') {
    ctx.save(); ctx.translate(24,62); ctx.rotate(-.43);
    oval(0,0,25,11); oval(1,-5,9,4); ctx.restore();
    ctx.save(); ctx.translate(72,52); ctx.rotate(.40);
    oval(0,0,24,10); oval(0,-5,9,4); ctx.restore();
    line([[38,30],[34,19]]); line([[52,27],[54,15]]); line([[64,31],[72,23]]);
  } else if (id === 'jingles') {
    oval(50,50,33,33); oval(50,50,22,22,false);
    oval(50,17,7,5); oval(81,50,5,7); oval(50,82,7,5); oval(18,50,5,7);
    line([[39,55],[49,43],[60,55]]);
  } else {
    line([[21,44],[22,76],[39,84],[62,84],[78,76],[79,44]],true);
    oval(50,45,29,12);
    line([[24,59],[36,68],[48,59],[61,68],[74,59]]);
  }
  ctx.restore();
}

function box(ctx,x,y,width,height,radius,color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(x,y,width,height,radius); ctx.fill();
}
function text(ctx,value,x,y,px,color='#141736',maxWidth = 1100) {
  ctx.fillStyle = color;
  ctx.font = '750 '+px+'px system-ui, sans-serif';
  ctx.fillText(value,x,y,maxWidth);
}
function dot(ctx,x,y,radius,color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x,y,radius,0,2*Math.PI); ctx.fill();
}
export function drawMusicFrame(canvas,title,timing,library,changes,overrides,time) {
  const ctx = canvas.getContext('2d',{alpha:false});
  const position = positionAt(time,timing);
  const rhythm = rhythmAt(position.bar,library,changes,overrides);
  ctx.fillStyle = '#fff8e6'; ctx.fillRect(0,0,1280,720);
  ctx.textAlign = 'center';
  text(ctx,title || 'Il nostro musicogramma',640,81,56);
  text(ctx,timing.duration ? rhythm.name : 'Scegli una canzone',640,143,36);
  const entries = rhythm.instruments;
  if (entries.length) {
    box(ctx,54,170,1172,238,30,'#d71f43');
    const card = Math.min(244,Math.floor((1124 - (entries.length-1)*12)/entries.length));
    const total = entries.length * card + (entries.length - 1) * 12;
    entries.forEach((id,index) => {
      const left = 640 - total/2 + index * (card + 12);
      const center = left+card/2;
      box(ctx,left,190,card,196,22,'#fff8e6');
      const size = Math.min(132,card - 16);
      drawSymbol(ctx,id,center-size/2,200,size);
      if (id === 'jingles') {
        text(ctx,'Tamburelli',center,345,24,'#141736',card-12);
        text(ctx,'a sonagli',center,370,23,'#141736',card-12);
      } else text(ctx,tiles[id].label,center,361,31,'#141736',card-12);
    });
  } else {
    box(ctx,54,170,1172,238,30,'#f1e8fa');
    text(ctx,timing.duration ? 'Ascolta la musica' : 'Musicogramma',640,312,51);
  }
  for (let beat = 0; beat < 4; beat++) {
    const active = beat === position.beat && position.bar >= 0 && entries.length > 0;
    const left = 54 + beat * 298;
    const center = left + 139;
    text(ctx,beat+1,center,454,33);
    box(ctx,left,475,278,195,22,active ? '#bd6907' : '#171a37');
    box(ctx,left+(active ? 9 : 4),475+(active ? 9 : 4),278-(active ? 18 : 8),195-(active ? 18 : 8),17,
      active ? '#fff1b7' : '#ffffff');
    const hit = rhythm.beats[beat];
    if (hit === 0) text(ctx,'P',center,608,98);
    if (hit === 1) dot(ctx,center,571,43,'#15182d');
    if (hit === 2) {
      ctx.fillStyle = '#15182d'; ctx.fillRect(center - 48,566,96,10);
      dot(ctx,center-48,571,31,active && position.part < .5 ? '#a84e00' : '#15182d');
      dot(ctx,center+48,571,31,active && position.part >= .5 ? '#a84e00' : '#15182d');
    }
  }
  const clue = entries.length ? entries.map(id => tiles[id].label).join(', ') : 'Ascolta';
  const positionText = position.bar >= 0 && entries.length
    ? ', battito '+(position.beat+1)+': '+beatNames[rhythm.beats[position.beat]] : '';
  const label = clue + positionText;
  if (canvas.getAttribute('aria-label') !== label) canvas.setAttribute('aria-label',label);
}
