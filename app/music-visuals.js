import { slotAt, slotSeconds, tiles } from './musicogram.js';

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
  if (id === 'clap') {
    line([[15,83],[12,64],[19,49],[19,33],[25,30],[31,55],[39,47],[42,37],[47,40],[43,61],[39,81]],true);
    ctx.save(); ctx.translate(100,0); ctx.scale(-1,1);
    line([[15,83],[12,64],[19,49],[19,33],[25,30],[31,55],[39,47],[42,37],[47,40],[43,61],[39,81]],true);
    ctx.restore();
    line([[49,18],[49,8]]); line([[35,23],[29,14]]); line([[63,23],[70,14]]);
  } else if (id === 'drum') {
    line([[21,44],[22,78],[35,87],[65,87],[78,78],[79,44]],true);
    line([[25,60],[37,78],[50,60],[63,78],[75,60]]);
    oval(50,45,29,12);
    line([[18,16],[49,35]]); line([[82,13],[60,34]]);
  } else if (id === 'maracas') {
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
  } else if (id === 'tambourine') {
    oval(50,50,33,33); oval(50,50,22,22,false);
    oval(50,17,7,5); oval(81,50,5,7); oval(50,82,7,5); oval(18,50,5,7);
    line([[39,55],[49,43],[60,55]]);
  } else {
    ctx.beginPath(); ctx.roundRect(31,29,13,43,4); ctx.roundRect(57,29,13,43,4); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}
export function drawMusicFrame(canvas,title,sequence,duration,time) {
  const ctx = canvas.getContext('2d',{alpha:false});
  const index = slotAt(time,duration);
  const items = sequence[index] || [];
  const background = ctx.createLinearGradient(0,0,1280,720);
  background.addColorStop(0,'#2b2350');
  background.addColorStop(1,'#151c38');
  ctx.fillStyle = background;
  ctx.fillRect(0,0,1280,720);
  ctx.fillStyle = '#fff2dd';
  ctx.font = '700 51px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title || 'Il nostro musicogramma',640,104,1120);
  if (!items.length) {
    ctx.fillStyle = '#d1bfdc';
    ctx.font = '600 45px system-ui, sans-serif';
    ctx.fillText(duration ? 'Ascolta' : 'Scegli una canzone',640,371);
  } else {
    const cols = items.length <= 2 ? items.length : 3;
    const rows = Math.ceil(items.length / cols);
    const width = cols === 1 ? 430 : cols === 2 ? 365 : 305;
    const height = rows === 1 ? 330 : 206;
    items.forEach((id,i) => {
      const row = Math.floor(i / cols), col = i % cols;
      const rowCount = Math.min(cols,items.length - row * cols);
      const left = 640 - (rowCount * width + (rowCount - 1) * 24)/2 + col * (width + 24);
      const top = rows === 1 ? 172 : 145 + row * (height + 14);
      ctx.fillStyle = tiles[id].color;
      ctx.beginPath(); ctx.roundRect(left,top,width,height,26); ctx.fill();
      const size = rows === 1 ? 202 : 130;
      drawSymbol(ctx,id,left+(width-size)/2,top+14,size);
      ctx.fillStyle = '#21182e';
      ctx.font = '700 '+(rows === 1 ? 39 : 30)+'px system-ui, sans-serif';
      ctx.fillText(tiles[id].label,left+width/2,top+height-(rows === 1 ? 46 : 25),width-24);
    });
  }
  if (!duration) return;
  ctx.fillStyle = '#fff2dd';
  ctx.font = '600 28px system-ui, sans-serif';
  ctx.fillText((index+1)+' / '+sequence.length,640,620);
  ctx.fillStyle = '#55496c'; ctx.fillRect(140,650,1000,10);
  const length = Math.min(slotSeconds,duration - index * slotSeconds);
  const fraction = Math.max(0,Math.min(1,(time - index * slotSeconds)/length));
  ctx.fillStyle = '#f9d782'; ctx.fillRect(140,650,1000*fraction,10);
}
