// Gelen sesi 16 kHz, tek kanallı, 512 örneklik (32 ms) parçalara böler. Konuşma algılayıcı bu boyutu ister.
const SIZE = 512;

class PcmWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(SIZE);
    this.n = 0;
  }

  process(inputs) {
    const ch = inputs[0][0]; // sekme sessizken kanal gelmeyebilir: sessizlik sayılır
    const len = ch ? ch.length : 128;
    for (let i = 0; i < len; i++) {
      this.frame[this.n++] = ch ? ch[i] : 0;
      if (this.n === SIZE) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Float32Array(SIZE);
        this.n = 0;
      }
    }
    return true;
  }
}

registerProcessor('pcm', PcmWorklet);
