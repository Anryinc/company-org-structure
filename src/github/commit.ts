import { bytesToBase64 } from "../crypto/bytes.js";
import { envelopeContainsPlaintext } from "../crypto/envelope.js";
import type { EncryptedEnvelope } from "../shared/types.js";

export const DATA_PATH = "public/data/org.enc.json";
export const PHOTO_DIR = "public/data/photos";

export type RepoFile = {
  path: string;
  contentBase64: string;
};

export type CommitPlan = {
  message: string;
  baseSha: string;
  files: RepoFile[];
  deletions: string[];
};

export class ConflictError extends Error {
  constructor(message = "Данные на GitHub изменились. Перезагрузите структуру и повторите сохранение.") {
    super(message);
    this.name = "ConflictError";
  }
}

export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

export type GitHubConfig = {
  owner: string;
  repo: string;
  branch: string;
};

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function photoPath(photoId: string): string {
  return `${PHOTO_DIR}/${photoId}.enc`;
}

export function buildCommitPlan(opts: {
  message: string;
  baseSha: string;
  orgEnvelope: EncryptedEnvelope;
  photos: Array<{ id: string; envelope: EncryptedEnvelope }>;
  deletedPhotoIds: string[];
  plaintextNeedles: string[];
}): CommitPlan {
  const orgJson = `${JSON.stringify(opts.orgEnvelope, null, 2)}\n`;
  if (envelopeContainsPlaintext(orgJson, opts.plaintextNeedles)) {
    throw new Error("В зашифрованный файл попали открытые данные");
  }
  const files: RepoFile[] = [
    { path: DATA_PATH, contentBase64: bytesToBase64(new TextEncoder().encode(orgJson)) },
  ];
  for (const photo of opts.photos) {
    const json = `${JSON.stringify(photo.envelope)}\n`;
    if (envelopeContainsPlaintext(json, opts.plaintextNeedles)) {
      throw new Error("В зашифрованное фото попали открытые данные");
    }
    files.push({ path: photoPath(photo.id), contentBase64: bytesToBase64(new TextEncoder().encode(json)) });
  }
  return {
    message: opts.message,
    baseSha: opts.baseSha,
    files,
    deletions: opts.deletedPhotoIds.map(photoPath),
  };
}

export async function readBranchSha(config: GitHubConfig, token: string, fetchImpl: FetchLike = fetch): Promise<string> {
  const data = await githubJson<{ object: { sha: string } }>(
    config,
    token,
    `/repos/${config.owner}/${config.repo}/git/ref/heads/${config.branch}`,
    { method: "GET" },
    fetchImpl,
  );
  return data.object.sha;
}

export async function readRepoFile(
  config: GitHubConfig,
  token: string,
  path: string,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const data = await githubJson<{ content: string; encoding: string }>(
    config,
    token,
    `/repos/${config.owner}/${config.repo}/contents/${path}?ref=${encodeURIComponent(config.branch)}`,
    { method: "GET" },
    fetchImpl,
  );
  if (data.encoding !== "base64") throw new GitHubError(500, "GitHub вернул файл в неожиданной кодировке");
  return decodeBase64(data.content.replaceAll("\n", ""));
}

export async function commitPlan(
  config: GitHubConfig,
  token: string,
  plan: CommitPlan,
  fetchImpl: FetchLike = fetch,
): Promise<{ sha: string }> {
  const current = await readBranchSha(config, token, fetchImpl);
  if (current !== plan.baseSha) throw new ConflictError();

  const head = await githubJson<{ tree: { sha: string } }>(
    config,
    token,
    `/repos/${config.owner}/${config.repo}/git/commits/${plan.baseSha}`,
    { method: "GET" },
    fetchImpl,
  );

  const treeItems: Array<{ path: string; mode: "100644"; type: "blob"; sha: string | null }> = [];
  for (const file of plan.files) {
    const blob = await githubJson<{ sha: string }>(
      config,
      token,
      `/repos/${config.owner}/${config.repo}/git/blobs`,
      {
        method: "POST",
        body: JSON.stringify({ content: file.contentBase64, encoding: "base64" }),
      },
      fetchImpl,
    );
    treeItems.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
  }
  for (const path of plan.deletions) {
    treeItems.push({ path, mode: "100644", type: "blob", sha: null });
  }

  const tree = await githubJson<{ sha: string }>(
    config,
    token,
    `/repos/${config.owner}/${config.repo}/git/trees`,
    {
      method: "POST",
      body: JSON.stringify({ base_tree: head.tree.sha, tree: treeItems }),
    },
    fetchImpl,
  );

  const commit = await githubJson<{ sha: string }>(
    config,
    token,
    `/repos/${config.owner}/${config.repo}/git/commits`,
    {
      method: "POST",
      body: JSON.stringify({
        message: plan.message,
        tree: tree.sha,
        parents: [plan.baseSha],
      }),
    },
    fetchImpl,
  );

  try {
    await githubJson(
      config,
      token,
      `/repos/${config.owner}/${config.repo}/git/refs/heads/${config.branch}`,
      {
        method: "PATCH",
        body: JSON.stringify({ sha: commit.sha, force: false }),
      },
      fetchImpl,
    );
  } catch (err) {
    if (err instanceof GitHubError && (err.status === 409 || err.status === 422)) throw new ConflictError();
    throw err;
  }
  return { sha: commit.sha };
}

async function githubJson<T>(
  config: GitHubConfig,
  token: string,
  path: string,
  init: RequestInit,
  fetchImpl: FetchLike,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/vnd.github+json");
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("X-GitHub-Api-Version", "2022-11-28");
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetchImpl(`https://api.github.com${path}`, { ...init, headers });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    throw new GitHubError(response.status, githubErrorMessage(response.status, data));
  }
  return data as T;
}

function githubErrorMessage(status: number, data: unknown): string {
  if (status === 401) return "Токен GitHub отклонён. Проверьте fine-grained token и право Contents: Read and write.";
  if (status === 403) return "У токена недостаточно прав для этого репозитория.";
  if (status === 404) return "Репозиторий или ветка не найдены. Проверьте доступ токена.";
  if (data && typeof data === "object" && "message" in data && typeof data.message === "string") {
    return `GitHub ответил ${status}: ${data.message}`;
  }
  return `GitHub ответил ${status}`;
}

function decodeBase64(value: string): string {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function githubConfigFromEnv(): GitHubConfig {
  return {
    owner: import.meta.env.VITE_GITHUB_OWNER || "Anryinc",
    repo: import.meta.env.VITE_GITHUB_REPO || "company-org-structure",
    branch: import.meta.env.VITE_GITHUB_BRANCH || "main",
  };
}
