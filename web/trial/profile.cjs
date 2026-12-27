// The packaged T3 worker passes begin.options to Session.stream(). Supply
// transcribe-cpp's buffered Parakeet options for that one CPU stream. The
// release files, audio frames, offline passes and cleanup stay unchanged.
if (process.send && process.env.SVARA_MODEL === "handy-computer/parakeet-unified-en-0.6b-gguf") {
  let cpu = false;
  process.prependListener("message", (message) => {
    if (message?.kind === "load") cpu = message.acceleration === "cpu";
    if (cpu && message?.kind === "begin" && message.options && !message.options.family) {
      message.options.family = {
        kind: "parakeet_buffered",
        leftMs: 1520,
        chunkMs: 1120,
        rightMs: 480,
      };
    }
  });
}
