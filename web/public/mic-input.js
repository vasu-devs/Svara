// This module loads before the pinned parakeet.wgsl worker. Its WAV reader
// accepts a byte source with read(offset, length). Use it for our short PCM
// windows: Chromium's streaming BYOB reader can hang after many live updates.
// Add the method here because structured cloning drops methods on the Blob.
self.addEventListener("message", ({ data }) => {
  if (data?.type !== "transcribe" || !(data.audio instanceof Blob)) return;
  const audio = data.audio;
  audio.read = (offset, length) => audio.slice(offset, offset + length).arrayBuffer();
});
