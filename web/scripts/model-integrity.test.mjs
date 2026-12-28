import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ShardDigest } from "./model-integrity.mjs";

test("streamed model bytes retain the same SHA-256 across chunk boundaries", async () => {
  const bytes = new Uint8Array(16_999_168).fill(37);
  const expected = createHash("sha256").update(bytes).digest("hex");
  const digest = new ShardDigest(bytes.length);
  for (let offset = 0; offset < bytes.length; offset += 65537) {
    digest.update(bytes.subarray(offset, offset + 65537));
  }
  assert.equal(await digest.digestHex(), expected);
  bytes[13] = 9;
  const changed = new ShardDigest(bytes.length);
  changed.update(bytes);
  assert.notEqual(await changed.digestHex(), expected);
});

test("short and oversized shards cannot finish", async () => {
  const digest = new ShardDigest(3);
  digest.update(new Uint8Array(2));
  await assert.rejects(digest.digestHex(), /Incomplete/);
  assert.throws(() => digest.update(new Uint8Array(2)), RangeError);
});
