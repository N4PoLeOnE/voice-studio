class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(4096);
    this.used = 0;
    this.active = true;
    this.port.onmessage = event => {
      if (event.data === 'flush') {
        this.active = false;
        this.send();
        this.port.postMessage({done:true});
      }
    };
  }
  send() {
    if (!this.used) return;
    const chunk = this.buffer.slice(0,this.used);
    this.port.postMessage({chunk},[chunk.buffer]);
    this.used = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (this.active && channel) {
      for (const sample of channel) {
        this.buffer[this.used++] = sample;
        if (this.used === this.buffer.length) this.send();
      }
    }
    return true;
  }
}
registerProcessor('voice-capture', VoiceCapture);
