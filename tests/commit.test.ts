import { describe, expect, it } from "vitest";
import { encryptJson } from "../src/crypto/envelope.js";
import { demoDocument } from "../src/data/demo.js";
import { buildCommitPlan, commitPlan, ConflictError, DATA_PATH, type FetchLike } from "../src/github/commit.js";

describe("commit payload and GitHub concurrency", () => {
  it("builds ciphertext files without plaintext names", async () => {
    const document = demoDocument();
    const { envelope } = await encryptJson(document, "demo-finframe-org", { iterations: 1_000 });
    const plan = buildCommitPlan({
      message: "Обновить оргструктуру",
      baseSha: "abc",
      orgEnvelope: envelope,
      photos: [],
      deletedPhotoIds: [],
      plaintextNeedles: document.employees.map((employee) => employee.fullName),
    });
    expect(plan.files[0]?.path).toBe(DATA_PATH);
    const decoded = Buffer.from(plan.files[0]!.contentBase64, "base64").toString("utf8");
    expect(decoded).not.toContain("Орлов");
    expect(decoded).toContain("ciphertext");
  });

  it("stops when the branch SHA moved", async () => {
    const fetchImpl: FetchLike = async (input) => {
      if (String(input).includes("/git/ref/heads/main")) {
        return jsonResponse({ object: { sha: "new-sha" } });
      }
      return jsonResponse({ message: "unexpected" }, 500);
    };
    await expect(
      commitPlan(
        { owner: "Anryinc", repo: "company-org-structure", branch: "main" },
        "token",
        { message: "x", baseSha: "old-sha", files: [], deletions: [] },
        fetchImpl,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("maps a rejected ref update to a conflict", async () => {
    const fetchImpl: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.includes("/git/ref/heads/main") && (!init?.method || init.method === "GET")) {
        return jsonResponse({ object: { sha: "base" } });
      }
      if (url.includes("/git/commits/base")) return jsonResponse({ tree: { sha: "tree" } });
      if (url.endsWith("/git/blobs")) return jsonResponse({ sha: "blob" });
      if (url.endsWith("/git/trees")) return jsonResponse({ sha: "new-tree" });
      if (url.endsWith("/git/commits") && init?.method === "POST") return jsonResponse({ sha: "commit" });
      if (url.includes("/git/refs/heads/main") && init?.method === "PATCH") {
        return jsonResponse({ message: "Update is not a fast forward" }, 422);
      }
      return jsonResponse({ message: url }, 500);
    };
    await expect(
      commitPlan(
        { owner: "Anryinc", repo: "company-org-structure", branch: "main" },
        "token",
        {
          message: "x",
          baseSha: "base",
          files: [{ path: DATA_PATH, contentBase64: Buffer.from("{}").toString("base64") }],
          deletions: [],
        },
        fetchImpl,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
