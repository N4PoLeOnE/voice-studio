import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { beginCapture, testMicrophone } from '../app/record.js';
import { beginVoiceMonitor } from '../app/voice-monitor.js';
import { cleanMix } from '../app/mix.js';

function fakeInput(t) {
  let constraints, stopped = false;
  const track = {stop(){ stopped = true; },addEventListener(){},removeEventListener(){}};
  const device = { kind:'audioinput',label:'Microfono prova',deviceId:'mic-prova' };
  const existing = Object.getOwnPropertyDescriptor(navigator,'mediaDevices');
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{
    async getUserMedia(options) {
      constraints = options;
      return { getTracks:() => [track] };
    },
    async enumerateDevices() {
      return [device,{kind:'audioinput',deviceId:'default'},{kind:'videoinput',deviceId:'camera'}];
    },
  }});
  t.after(() => {
    if (existing) Object.defineProperty(navigator,'mediaDevices',existing);
    else delete navigator.mediaDevices;
  });
  return {device, stopped:() => stopped, constraints:() => constraints};
}

test('la prova usa il microfono scelto, misura il segnale e rilascia lo stream',async t => {
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const input = fakeInput(t);
  const levels = [];
  let connected, disconnected = false;
  const active = new Promise(resolve => { connected = resolve; });
  const context = {
    async resume() {},
    createMediaStreamSource() {
      return {connect(){ connected(); },disconnect(){ disconnected = true; }};
    },
    createAnalyser() { return {getFloatTimeDomainData(data){ data.fill(.125); }}; },
  };
  const testing = testMicrophone(context,'mic-prova',rms => levels.push(rms));
  await active;
  await setImmediate();
  t.mock.timers.tick(4000);
  const outcome = await testing;
  assert.equal(input.constraints().audio.deviceId.exact,'mic-prova');
  assert.equal(outcome.loudest,.125);
  assert.deepEqual(outcome.microphones,[input.device]);
  assert.ok(levels.length && levels.every(level => level === .125));
  assert.ok(input.stopped() && disconnected);
});

test('annullare il conto alla rovescia chiude il microfono prima della cattura',async t => {
  const input = fakeInput(t);
  const context = {async resume() {}};
  const cancel = async () => { throw new DOMException('Annullato','AbortError'); };
  await assert.rejects(beginCapture(context,()=>{},'mic-prova',cancel),{name:'AbortError'});
  assert.equal(input.constraints().audio.deviceId.exact,'mic-prova');
  assert.ok(input.stopped());
});

test('la prova in cuffia aggiorna e disattiva gli effetti e chiude l’ingresso',async t => {
  const mic = fakeInput(t);
  const nodes = [], gains = [];
  const param = () => ({value:0,setTargetAtTime(value){ this.value = value; }});
  function node() {
    const item = {connect(){},disconnect(){ this.disconnected = true; }};
    nodes.push(item);
    return item;
  }
  const context = {
    sampleRate:44100, currentTime:1, destination:{}, async resume() {},
    createMediaStreamSource:node,
    createAnalyser:() => Object.assign(node(),{getFloatTimeDomainData(){}}),
    createBiquadFilter:() => Object.assign(node(),{frequency:param(),Q:param(),gain:param()}),
    createConvolver:node,
    createDelay:() => Object.assign(node(),{delayTime:param()}),
    createGain() { const gain = Object.assign(node(),{gain:param()}); gains.push(gain); return gain; },
    createDynamicsCompressor:() => Object.assign(node(),{
      threshold:param(),knee:param(),ratio:param(),attack:param(),release:param(),
    }),
    createBuffer(channels,length) {
      const audio = Array.from({length:channels},() => new Float32Array(length));
      return {getChannelData:index => audio[index]};
    },
  };
  const monitor = await beginVoiceMonitor(context,'mic-prova',()=>{});
  t.after(() => monitor.close());
  monitor.update(cleanMix({space:20,echo:20}),false,100);
  assert.equal(gains[1].gain.value,.15);
  assert.equal(gains[2].gain.value,.4);
  assert.ok(Math.abs(gains[4].gain.value-.13) < 1e-6);
  monitor.update(cleanMix({space:20}),true,0);
  assert.equal(gains[1].gain.value,0);
  assert.equal(gains[2].gain.value,0);
  assert.deepEqual([...monitor.meters.keys()],['voice','master']);
  monitor.close();
  assert.ok(mic.stopped());
  assert.ok(nodes.every(item => item.disconnected));
});
