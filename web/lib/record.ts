import release from "@/trial/release.json";

// LiveBackend accepts 100 ms of mono Float32 at 16 kHz on each feed.
// Keep those samples intact. The packaged Python session owns the PCM16
// conversion, silence filtering and all corrections, including the last word.
const captureURL = "data:text/javascript," + encodeURIComponent(`
class Capture extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super();
    this.left = processorOptions.seconds * 16000;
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
        if (--this.left === 0) {
          this.finish();
          return false;
        }
      }
      this.previous = current;
    }
    return true;
  }
}
registerProcessor("svara-capture", Capture);
`);

export function trialEndpoint() {
  if (!window.isSecureContext || window.origin === "null" || !navigator.mediaDevices?.getUserMedia ||
      !window.AudioWorkletNode || !window.AudioContext || !window.WebSocket) return;
  const origin = process.env.NEXT_PUBLIC_TRIAL_ORIGIN;
  if (origin?.startsWith("https://")) return origin.replace(/^https:/, "wss:") + "/dictate/" + release.tag;
  if (location.protocol === "https:") {
    // Vercel routes this path to the container within the same deployment.
    // The static GitHub Pages mirror uses the canonical deployment.
    const host = location.hostname === "vasu-devs.github.io" ? "svara.siddhvasudev.com" : location.host;
    return "wss://" + host + "/dictate/" + release.tag;
  }
  if (location.hostname === "127.0.0.1" && location.protocol === "http:") {
    return "ws://" + location.host + "/dictate/" + release.tag;
  }
}

type Events = {
  waiting: () => void;
  permission: () => void;
  started: (stop: () => void, analyser: AnalyserNode, seconds: number) => void;
  update: (text: string, committed: string) => void;
  finishing: () => void;
};

export async function record(endpoint: string, signal: AbortSignal, events: Events) {
  let audio = new AudioContext({ sampleRate: 16000 });
  let stream: MediaStream | undefined;
  let socket: WebSocket | undefined;
  let timeout: number | undefined;
  let closing: Promise<void> | undefined;
  function closeAudio() {
    return closing ??= audio.close();
  }
  function releaseMic() {
    stream?.getTracks().forEach((track) => track.stop());
    void closeAudio();
  }
  function close() {
    clearTimeout(timeout);
    releaseMic();
    socket?.close();
  }
  // Ask for a microphone only after the service has loaded the matching release.
  // A cold service can take longer than an entire short dictation to start.
  async function microphone(ws: WebSocket) {
    events.permission();
    const granted = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, sampleRate: 16000, noiseSuppression: false, autoGainControl: false, echoCancellation: false },
    });
    // Permission may resolve after cancellation, a disconnect or a tab change.
    if (signal.aborted || ws.readyState !== WebSocket.OPEN) {
      granted.getTracks().forEach((t) => t.stop());
      throw new Error("unavailable");
    }
    stream = granted;
    let source: MediaStreamAudioSourceNode;
    try {
      source = audio.createMediaStreamSource(stream);
    } catch {
      // Firefox can require the microphone clock. Low-pass at the hardware
      // rate before the worklet interpolates down to the desktop rate.
      await closeAudio();
      signal.throwIfAborted();
      audio = new AudioContext();
      closing = undefined;
      source = audio.createMediaStreamSource(stream);
    }
    await audio.resume();
    signal.throwIfAborted();
    await audio.audioWorklet.addModule(captureURL);
    signal.throwIfAborted();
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
    return { track: stream.getAudioTracks()[0], input, meter };
  }

  signal.addEventListener("abort", close, { once: true });
  try {
    // Unlock the context inside the user gesture, including on mobile Safari.
    await audio.resume();
    signal.throwIfAborted();
    return await new Promise<string>((resolve, reject) => {
      const ws = socket = new WebSocket(endpoint);
      let verified = false, started = false, stopping = false, finished = false;
      function deadline(ms: number) {
        clearTimeout(timeout);
        timeout = window.setTimeout(() => reject(new Error("timeout")), ms);
      }
      deadline(45000);
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      ws.onclose = (event) => reject(new Error(event.code === 1013 ? "busy" : "unavailable"));
      ws.onmessage = async ({ data }) => {
        if (signal.aborted) return;
        try {
          const msg = JSON.parse(data);
          if (!verified && msg.waiting === true) return events.waiting();
          if (started && typeof msg.update === "string") {
            const committed = msg.committed ?? msg.update;
            if (typeof committed !== "string" || !msg.update.startsWith(committed)) throw new Error("version");
            return events.update(msg.update, committed);
          }
          if (finished && typeof msg.final === "string") return resolve(msg.final);
          if (verified || msg.ready !== release.sha256) throw new Error("version");
          const seconds = msg.seconds;
          if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 3600) throw new Error("version");
          verified = true;
          clearTimeout(timeout);
          const { track, input, meter } = await microphone(ws);
          signal.throwIfAborted();
          if (ws.readyState !== WebSocket.OPEN) throw new Error("unavailable");
          if (track.readyState !== "live") throw new Error("capture");
          started = true;
          const capture = new AudioWorkletNode(audio, "svara-capture", {
            channelCount: 1, channelCountMode: "explicit", processorOptions: { seconds },
          });
          function stop() {
            if (stopping || finished) return;
            stopping = true;
            track.stop();
            capture.port.postMessage("stop");
            deadline(1800);
          }
          capture.onprocessorerror = () => reject(new Error("capture"));
          capture.port.onmessage = ({ data: frame }) => {
            if (signal.aborted || finished || ws.readyState !== WebSocket.OPEN) return;
            if (frame) return ws.send(frame);
            finished = true;
            releaseMic();
            events.finishing();
            deadline((seconds + 30) * 1000);
            ws.send("stop");
          };
          track.onended = stop;
          input.connect(meter).connect(capture).connect(audio.destination);
          events.started(stop, meter, seconds);
          clearTimeout(timeout);
          timeout = window.setTimeout(stop, seconds * 1000);
        } catch (error) {
          reject(error);
        }
      };
    });
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
}
