import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { beginCapture, testMicrophone } from '../app/record.js';

function fakeInput(t) {
  let constraints, stopped = false;
  const device = { kind:'audioinput',label:'Microfono prova',deviceId:'mic-prova' };
  const existing = Object.getOwnPropertyDescriptor(navigator,'mediaDevices');
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{
    async getUserMedia(options) {
      constraints = options;
      return { getTracks:() => [{stop(){ stopped = true; }}] };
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
