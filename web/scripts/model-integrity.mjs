// Parakeet 1.1.0 verifies every model shard both at the storage boundary
// and as it enters the GPU buffer. Use the browser's native SHA-256 at
// both boundaries. Never buffer more than one bounded shard per reader.
export class ShardDigest {
  constructor(length) {
    this.bytes = new Uint8Array(length);
    this.offset = 0;
  }

  update(chunk) {
    this.bytes.set(chunk, this.offset);
    this.offset += chunk.byteLength;
  }

  async digestHex() {
    if (this.offset !== this.bytes.length) throw new Error("Incomplete model shard");
    const bytes = this.bytes;
    this.bytes = null;
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  }
}
