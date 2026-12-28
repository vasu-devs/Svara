import type { ParakeetTranscriber } from "parakeet.wgsl";
import { recognize } from "./speech";

// Resample on the audio thread. Each message stays inside this tab.
const captureURL = "data:text/javascript," + encodeURIComponent(`
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(1600);
    this.used = 0;
    this.phase = 0;
    this.previous = 0;
    this.port.onmessage = () => this.finish();
  }

  finish() {
    if (!this.frame) return;
    if (this.used) this.port.postMessage(this.frame.slice(0, this.used));
    this.frame = null;
    this.port.postMessage(null);
  }

  process(inputs) {
    if (!this.frame) return false;
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (let i = 0; i < input.length; ++i) {
      const current = input[i];
      this.phase += 16000;
      while (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        this.frame[this.used++] = current + (this.previous - current) * this.phase / 16000;
        if (this.used === 1600) {
          this.port.postMessage(this.frame, [this.frame.buffer]);
          this.frame = new Float32Array(1600);
          this.used = 0;
        }
      }
      this.previous = current;
    }
    return true;
  }
}
registerProcessor("svara-capture", Capture);
`);

type Events = {
  started: (stop: () => void, analyser: AnalyserNode) => void;
  update: (text: string) => void;
  finishing: () => void;
};

export async function record(model: ParakeetTranscriber, signal: AbortSignal, events: Events) {
  if (!model.initialized) throw new Error("model");
  signal.throwIfAborted();
  let audio = new AudioContext({ sampleRate: 16000 });
  let stream: MediaStream | undefined;
  let timeout: number | undefined;
  function release() {
    stream?.getTracks().forEach(track => track.stop());
    if (audio.state !== "closed") void audio.close();
    clearTimeout(timeout);
  }
  signal.addEventListener("abort", release, { once: true });
  try {
    await audio.resume();
    signal.throwIfAborted();
    // Register capture before opening the mic. On a busy laptop the first
    // syllable can otherwise pass while the audio thread loads the module.
    await audio.audioWorklet.addModule(captureURL);
    signal.throwIfAborted();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, sampleRate: 16000, noiseSuppression: false, autoGainControl: false, echoCancellation: false },
    });
    // A permission prompt can outlive the dialog. Finally releases late grants.
    signal.throwIfAborted();
    let source: MediaStreamAudioSourceNode;
    try {
      source = audio.createMediaStreamSource(stream);
    } catch {
      // Some browsers require using the microphone clock.
      await audio.close();
      signal.throwIfAborted();
      audio = new AudioContext();
      source = audio.createMediaStreamSource(stream);
      await audio.audioWorklet.addModule(captureURL);
      signal.throwIfAborted();
    }
    if (audio.state !== "running") await audio.resume();
    signal.throwIfAborted();
    const track = stream.getAudioTracks()[0];
    if (track.readyState !== "live") throw new Error("capture");
    const meter = audio.createAnalyser();
    meter.fftSize = 1024;
    let input: AudioNode = source;
    if (audio.sampleRate > 16000) {
      for (const q of [-5.33, -3, 5.72]) {
        const filter = audio.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 7000;
        filter.Q.value = q;
        input = input.connect(filter);
      }
    }

    const capture = new AudioWorkletNode(audio, "svara-capture", {
      channelCount: 1, channelCountMode: "explicit",
    });
    return await new Promise<string>((resolve, reject) => {
      let stopping = false;
      const feed = recognize(model, signal, events.update, resolve, reject);
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      function stop() {
        if (stopping || signal.aborted) return;
        stopping = true;
        track.stop();
        events.finishing();
        capture.port.postMessage("stop");
        timeout = window.setTimeout(() => reject(new Error("capture")), 1800);
      }
      capture.onprocessorerror = () => reject(new Error("capture"));
      capture.port.onmessage = ({ data }: MessageEvent<Float32Array | null>) => {
        if (signal.aborted) return;
        if (data === null) release();
        feed(data);
      };
      track.onended = stop;
      input.connect(meter).connect(capture).connect(audio.destination);
      events.started(stop, meter);
    });
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
}
