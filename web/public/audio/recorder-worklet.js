// AudioWorklet: نمونه‌های صوتی میکروفون را در بسته‌های ۱۰۲۴تایی به صفحه می‌فرستد
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(1024);
    this.offset = 0;
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (input) {
      let i = 0;
      while (i < input.length) {
        const n = Math.min(input.length - i, this.buffer.length - this.offset);
        this.buffer.set(input.subarray(i, i + n), this.offset);
        this.offset += n;
        i += n;
        if (this.offset === this.buffer.length) {
          this.port.postMessage(this.buffer.slice(0));
          this.offset = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("recorder-processor", RecorderProcessor);
