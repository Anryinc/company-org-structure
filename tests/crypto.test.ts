import { describe, expect, it } from "vitest";
import { decryptJson, encryptJson } from "../src/crypto/envelope.js";
import { demoDocument } from "../src/data/demo.js";

describe("client-side encryption", () => {
  it("round-trips JSON with PBKDF2 and AES-GCM", async () => {
    const document = demoDocument();
    const { envelope } = await encryptJson(document, "correct-horse", { iterations: 2_000 });
    expect(envelope.alg).toBe("AES-256-GCM");
    expect(envelope.kdf).toBe("PBKDF2-SHA256");
    expect(JSON.stringify(envelope)).not.toContain("Орлов");
    const decrypted = await decryptJson<typeof document>(envelope, "correct-horse");
    expect(decrypted.value.employees[0]?.fullName).toBe(document.employees[0]?.fullName);
  });

  it("fails with the wrong passphrase", async () => {
    const { envelope } = await encryptJson({ hello: "мир" }, "right-phrase", { iterations: 2_000 });
    await expect(decryptJson(envelope, "wrong-phrase")).rejects.toThrow(/парольная фраза|повреждён/i);
  });
});
