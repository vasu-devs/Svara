export const seconds = 20;

// Inline this tiny module so recording also works in a portable HTML copy.
const captureURL = "data:text/javascript," + encodeURIComponent(`
// Gather mono PCM on the audio thread. No microphone signal is ever passed
// through to the output. Transfer the bounded buffer once, even on a short take.
class Capture extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.samples = new Float32Array(sampleRate * processorOptions.seconds);
    this.length = 0;
    this.port.onmessage = () => this.finish();
  }

  finish() {
    if (!this.samples) return;
    this.port.postMessage(this.samples.subarray(0, this.length), [this.samples.buffer]);
    this.samples = null;
  }

  process(inputs) {
    if (!this.samples) return false;
    const mono = inputs[0]?.[0];
    if (mono) {
      const left = this.samples.length - this.length;
      this.samples.set(mono.length > left ? mono.subarray(0, left) : mono, this.length);
      this.length += Math.min(left, mono.length);
      if (this.length === this.samples.length) this.finish();
    }
    return !!this.samples;
  }
}

registerProcessor("svara-capture", Capture);
`);

export async function record(signal: AbortSignal, started: (stop: () => void, meter: AnalyserNode) => void) {
  const audio = new AudioContext();
  let stream: MediaStream | undefined;
  let timer: number | undefined;
  const release = () => {
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    if (audio.state !== "closed") void audio.close();
  };
  signal.addEventListener("abort", release, { once: true });
  let pcm: Float32Array;
  try {
    await audio.audioWorklet.addModule(captureURL);
    signal.throwIfAborted();
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    signal.throwIfAborted();
    await audio.resume();
    signal.throwIfAborted();
    const meter = audio.createAnalyser();
    meter.fftSize = 1024;
    const capture = new AudioWorkletNode(audio, "svara-capture", {
      channelCount: 1,
      channelCountMode: "explicit",
      processorOptions: { seconds },
    });
    const input = audio.createMediaStreamSource(stream);
    const track = stream.getAudioTracks()[0];
    pcm = await new Promise<Float32Array>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      capture.onprocessorerror = () => reject(new Error("Capture failed"));
      capture.port.onmessage = ({ data }) => resolve(data);
      // Stop the device immediately. The worklet returns the final partial block.
      function stop() {
        track.stop();
        capture.port.postMessage("finish");
        clearTimeout(timer);
        timer = window.setTimeout(() => reject(new Error("Capture timed out")), 1500);
      }
      track.onended = stop;
      timer = window.setTimeout(stop, seconds * 1000);
      input.connect(meter).connect(capture).connect(audio.destination);
      started(stop, meter);
    });
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
  signal.throwIfAborted();
  if (!pcm.length) return null;
  // Match the speech model after releasing the microphone. Let Web Audio
  // resample from the hardware rate without an intermediate lossy codec.
  const rate = 16000;
  const decoder = new OfflineAudioContext(1, Math.ceil(pcm.length * rate / audio.sampleRate), rate);
  const source = decoder.createBufferSource();
  // Firefox snapshots the samples when the buffer is assigned to a source.
  const buffer = decoder.createBuffer(1, pcm.length, audio.sampleRate);
  buffer.getChannelData(0).set(pcm);
  source.buffer = buffer;
  source.connect(decoder.destination);
  source.start();
  const mono = (await decoder.startRendering()).getChannelData(0);
  let voiced = 0;
  let peak = 0;
  for (const sample of mono) {
    const level = Math.abs(sample);
    if (level > 0.008) voiced++;
    peak = Math.max(peak, level);
  }
  if (voiced < 300) return null;

  // Align the start of speech across devices. Preserve a lead-in for soft
  // consonants, a longer tail for word endings and every pause in between.
  const audible = (sample: number) => Math.abs(sample) > peak * 0.1;
  const start = mono.findIndex(audible) - rate * 0.2;
  const end = mono.findLastIndex(audible) + rate * 0.3;
  const take = mono.subarray(Math.max(0, start), end);
  if (start >= 0) return take;
  const padded = new Float32Array(take.length - start);
  padded.set(take, -start);
  return padded;
}
