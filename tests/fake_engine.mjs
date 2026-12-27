// Speaks the engine's protocol without a model, so the app path is testable anywhere.
// Each audio frame moves one step through a dictation that changes its mind.
const steps = [
  ["", "Send the report"], ["Send the report ", "to Alice"], ["Send the report to Alice ", "sorry to"],
  ["Send the report to ", "Bob"], ["Send the report to Bob ", "before lunch"],
];
const say = (event) => process.stdout.write(JSON.stringify(event) + "\n");
let buffer = Buffer.alloc(0), heard = 0, recorded = false;
for await (const chunk of process.stdin) {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 5 && buffer.length >= 5 + buffer.readUInt32LE(1)) {
    const size = buffer.readUInt32LE(1), kind = String.fromCharCode(buffer[0]);
    const body = buffer.subarray(5, 5 + size);
    buffer = buffer.subarray(5 + size);
    if (kind === "A") {
      const [committed, tentative] = steps[Math.min(Math.floor(heard++ / 3), steps.length - 1)];
      if (!recorded) say({ type: "update", committed, tentative });
      continue;
    }
    const { type, recorded: whole } = JSON.parse(body);
    if (type === "start") [heard, recorded] = [0, Boolean(whole)];
    if (type === "start" && process.env.FAKE_ENGINE_FAILS) say({ type: "error", message: "no microphone frames" });
    else if (type === "finish") say({ type: "final", text: heard ? "Send the report to Bob before lunch." : "" });
    else say({ type: { prepare: "prepared", start: "ready", cancel: "cancelled" }[type] });
  }
}
