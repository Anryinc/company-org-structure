import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";
import { decryptJson, parseEnvelope } from "../../src/crypto/envelope.js";

const PASSPHRASE = "demo-finframe-org";
const TOKEN = "github_pat_e2e_token";

type MockState = {
  sha: string;
  files: Map<string, string>;
  commits: Array<{ message: string; deletions: string[]; orgJson: string }>;
  pending: Map<string, string> | null;
  rejectToken: boolean;
  conflictOnce: boolean;
};

async function installGithubMock(page: Page, state: MockState) {
  await page.route("https://api.github.com/**", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (state.rejectToken) {
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ message: "Bad credentials" }) });
      return;
    }
    if (url.pathname.endsWith("/git/ref/heads/main") && method === "GET") {
      await json(route, { object: { sha: state.sha } });
      return;
    }
    const contents = url.pathname.match(/\/contents\/(.+)$/);
    if (contents && method === "GET") {
      const path = decodeURIComponent(contents[1]!);
      const content = state.files.get(path);
      if (!content) {
        await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ message: "Not Found" }) });
        return;
      }
      await json(route, { content, encoding: "base64" });
      return;
    }
    if (url.pathname.includes("/git/commits/") && method === "GET") {
      await json(route, { tree: { sha: "tree-base" } });
      return;
    }
    if (url.pathname.endsWith("/git/blobs") && method === "POST") {
      const body = request.postDataJSON() as { content: string };
      const sha = `blob-${state.files.size}-${body.content.length}`;
      state.files.set(`blob:${sha}`, body.content);
      await json(route, { sha });
      return;
    }
    if (url.pathname.endsWith("/git/trees") && method === "POST") {
      const body = request.postDataJSON() as { tree: Array<{ path: string; sha: string | null }> };
      const next = new Map(state.files);
      const deletions: string[] = [];
      let orgJson = "";
      for (const item of body.tree) {
        if (item.sha === null) {
          next.delete(item.path);
          deletions.push(item.path);
          continue;
        }
        const content = state.files.get(`blob:${item.sha}`);
        if (content) next.set(item.path, content);
        if (item.path.endsWith("org.enc.json") && content) orgJson = Buffer.from(content, "base64").toString("utf8");
      }
      state.pending = next;
      state.commits.push({ message: "pending", deletions, orgJson });
      await json(route, { sha: "tree-next" });
      return;
    }
    if (url.pathname.endsWith("/git/commits") && method === "POST") {
      const body = request.postDataJSON() as { message: string };
      const last = state.commits.at(-1);
      if (last) last.message = body.message;
      await json(route, { sha: "commit-next" });
      return;
    }
    if (url.pathname.endsWith("/git/refs/heads/main") && method === "PATCH") {
      if (state.conflictOnce) {
        state.conflictOnce = false;
        await route.fulfill({
          status: 422,
          contentType: "application/json",
          body: JSON.stringify({ message: "Update is not a fast forward" }),
        });
        return;
      }
      if (state.pending) state.files = state.pending;
      state.pending = null;
      state.sha = "commit-next";
      await json(route, { object: { sha: state.sha } });
      return;
    }
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: `${method} ${url.pathname}` }) });
  });
}

async function json(route: Route, body: unknown) {
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

async function freshState(): Promise<MockState> {
  const raw = await readFile("dist/data/org.enc.json");
  return {
    sha: "base-sha",
    files: new Map([["public/data/org.enc.json", raw.toString("base64")]]),
    commits: [],
    pending: null,
    rejectToken: false,
    conflictOnce: false,
  };
}

async function unlockAdmin(page: Page, token = TOKEN) {
  await page.goto("admin");
  await page.getByTestId("unlock-passphrase").fill(PASSPHRASE);
  await page.getByTestId("unlock-submit").click();
  await page.getByTestId("admin-token").fill(token);
  await page.getByTestId("admin-token-submit").click();
  await expect(page.locator(".adminbar")).toBeVisible();
}

test("invalid token stays out of admin and shows a Russian error", async ({ page }) => {
  const state = await freshState();
  state.rejectToken = true;
  await installGithubMock(page, state);
  await page.goto("admin");
  await page.getByTestId("unlock-passphrase").fill(PASSPHRASE);
  await page.getByTestId("unlock-submit").click();
  await page.getByTestId("admin-token").fill("bad-token");
  await page.getByTestId("admin-token-submit").click();
  await expect(page.getByRole("alert")).toContainText("Токен GitHub отклонён");
  await expect(page.locator(".adminbar")).toHaveCount(0);
});

test("admin can delete, reparent, edit and save through the mocked GitHub API", async ({ page }) => {
  const state = await freshState();
  await installGithubMock(page, state);
  await unlockAdmin(page);

  await expect(page.getByTestId("structure-panel")).toBeVisible();
  const company = page.locator(".node[data-type='company']").first();
  const toolColor = await company.locator(".node-tools button").first().evaluate((el) => getComputedStyle(el).color);
  expect(toolColor).toBe("rgb(40, 40, 40)");

  const employeeRow = page.getByTestId("structure-employee-00000000-0000-4000-8000-000000000068");
  await expect(employeeRow).toContainText("Егоров Павел Андреевич");
  await page.getByTestId("structure-delete-employee-00000000-0000-4000-8000-000000000068").click();
  await page.getByTestId("confirm-accept").click();
  await expect(page.getByText("Есть несохранённые правки")).toBeVisible();
  await expect(employeeRow).toHaveCount(0);

  const department = page.locator("[data-testid^='structure-unit-']").filter({ hasText: "Департамент качества" });
  await expect(department).toHaveCount(0);
  const adminDept = page.getByTestId("structure-delete-00000000-0000-4000-8000-000000000002");
  await adminDept.click();
  await expect(page.getByTestId("delete-unit-dialog")).toBeVisible();
  await page.getByTestId("delete-unit-reparent").click();
  await expect(page.getByTestId("structure-unit-00000000-0000-4000-8000-000000000002")).toHaveCount(0);
  await expect(page.getByTestId("structure-unit-00000000-0000-4000-8000-000000000003")).toBeVisible();

  await page.getByTestId("structure-card-employee-00000000-0000-4000-8000-000000000069").click();
  await page.getByTestId("employee-skill-input").fill("маршрутизация");
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await page.locator(".drawer").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("employee-card")).toContainText("маршрутизация");
  await page.getByRole("button", { name: "Удалить навык маршрутизация" }).count();
  await page.getByTestId("employee-card").getByRole("button", { name: "Редактировать" }).click();
  await page.getByRole("button", { name: "Удалить навык маршрутизация" }).click();
  await page.locator(".drawer select").first().selectOption({ index: 1 });
  await page.getByTestId("employee-manager").selectOption("");
  await page.locator(".drawer").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("employee-card")).not.toContainText("маршрутизация");

  await page.getByTestId("admin-save-bar").click();
  await expect(page.locator(".toast")).toContainText("Сохранено");
  expect(state.commits).toHaveLength(1);
  expect(state.commits[0]?.orgJson).toContain("ciphertext");
  expect(state.commits[0]?.orgJson).not.toContain("Егоров");
  expect(state.commits[0]?.orgJson).not.toContain("Северный");
  const opened = await decryptJson<{ employees: Array<{ fullName: string }> }>(parseEnvelope(JSON.parse(state.commits[0]!.orgJson)), PASSPHRASE);
  expect(opened.value.employees.some((employee) => employee.fullName.includes("Егоров"))).toBe(false);
});

test("save reports a GitHub conflict and discard restores the draft", async ({ page }) => {
  const state = await freshState();
  state.conflictOnce = true;
  await installGithubMock(page, state);
  await unlockAdmin(page);

  await page.getByTestId("structure-delete-employee-00000000-0000-4000-8000-000000000068").click();
  await page.getByTestId("confirm-accept").click();
  await page.getByTestId("admin-save-bar").click();
  await expect(page.locator(".toast")).toContainText("Данные на GitHub изменились");

  await page.getByTestId("admin-discard-bar").click();
  await expect(page.getByTestId("structure-employee-00000000-0000-4000-8000-000000000068")).toBeVisible();
  await expect(page.getByText("Режим администратора")).toBeVisible();
});

test("export, import and passphrase rotation stay local until the mocked commit", async ({ page }) => {
  const state = await freshState();
  await installGithubMock(page, state);
  await unlockAdmin(page);
  await page.getByTestId("admin-tools-open").click();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать JSON" }).click();
  const download = await downloadPromise;
  const exported = await download.path();
  expect(exported).toBeTruthy();
  const jsonText = await readFile(exported!, "utf8");
  expect(jsonText).toContain("Егоров Павел Андреевич");
  await page.locator('[data-testid="admin-tools"] input[type="file"]').setInputFiles({
    name: "org.json",
    mimeType: "application/json",
    buffer: Buffer.from(jsonText),
  });
  await expect(page.locator(".toast")).toContainText("импортирована");
  await page.getByTestId("admin-discard").click();
  await expect(page.getByText("Режим администратора")).toBeVisible();
  await page.getByTestId("admin-tools-open").click();

  await page.getByTestId("admin-rotate-pass").fill("new-demo-passphrase");
  await page.getByTestId("admin-rotate").click();
  await expect(page.locator(".toast")).toContainText("Сохранено");
  expect(state.commits).toHaveLength(1);
  expect(state.commits[0]?.orgJson).not.toContain("Егоров");
  const rotated = parseEnvelope(JSON.parse(state.commits[0]!.orgJson));
  const opened = await decryptJson<{ employees: Array<{ fullName: string }> }>(rotated, "new-demo-passphrase");
  expect(opened.value.employees.some((employee) => employee.fullName.includes("Егоров"))).toBe(true);
  await expect(decryptJson(rotated, PASSPHRASE)).rejects.toThrow();
});

test("photo upload, replacement and removal stay in the encrypted commit", async ({ page }) => {
  const state = await freshState();
  await installGithubMock(page, state);
  await unlockAdmin(page);

  await page.getByTestId("structure-card-employee-00000000-0000-4000-8000-000000000068").click();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.locator('.drawer input[type="file"]').setInputFiles({ name: "face.png", mimeType: "image/png", buffer: png });
  await page.locator(".drawer").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("employee-card").locator("img.avatar")).toBeVisible();
  await page.getByTestId("admin-save-bar").click();
  await expect(page.locator(".toast")).toContainText("Сохранено");
  const photoPaths = [...state.files.keys()].filter((path) => path.includes("/photos/") && path.endsWith(".enc"));
  expect(photoPaths.length).toBe(1);
  const photoJson = Buffer.from(state.files.get(photoPaths[0]!)!, "base64").toString("utf8");
  expect(photoJson).toContain("ciphertext");
  expect(photoJson).not.toContain("Егоров");

  await page.getByTestId("structure-card-employee-00000000-0000-4000-8000-000000000068").click();
  await page.getByTestId("employee-remove-photo").click();
  await page.locator(".drawer").getByRole("button", { name: "Сохранить" }).click();
  await page.getByTestId("admin-save-bar").click();
  await expect(page.locator(".toast")).toContainText("Сохранено");
  expect(state.commits.at(-1)?.deletions.some((path) => path.endsWith(".enc"))).toBe(true);
});

test("admin creates a person block, nests a department under it and changes a level", async ({ page }) => {
  const state = await freshState();
  await installGithubMock(page, state);
  await unlockAdmin(page);

  await page.getByTestId("structure-add-company").click();
  await expect(page.getByTestId("block-kind-toggle")).toBeVisible();
  await page.getByTestId("block-kind-person").click();
  await page.getByTestId("person-create").click();
  await page.getByTestId("person-fullname").fill("Тестов Пётр Сергеевич");
  await page.getByLabel("Должность").fill("Директор направления");
  await page.getByLabel("Оформлен").fill("ООО «Северный Клиринг»");
  await page.getByTestId("block-parent").selectOption({ label: "ООО «Северный Клиринг»" });
  await page.locator(".drawer").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("structure-panel")).toContainText("Тестов Пётр Сергеевич");

  const personRow = page.locator("[data-testid^='structure-employee-']").filter({ hasText: "Тестов Пётр Сергеевич" });
  await personRow.getByRole("button", { name: "+ Блок" }).click();
  await page.getByTestId("block-kind-structure").click();
  await page.getByTestId("block-name").fill("Департамент под директором");
  await page.getByTestId("block-level").selectOption("department");
  await page.locator(".drawer").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("structure-panel")).toContainText("Департамент под директором");

  const department = page.locator("[data-testid^='structure-unit-']").filter({ hasText: "Департамент под директором" });
  await department.getByRole("button", { name: "Изменить" }).click();
  await page.getByTestId("block-level").selectOption("division");
  await page.locator(".drawer").getByRole("button", { name: "Сохранить" }).click();
  await expect(department).toContainText("Отдел");

  await page.getByTestId("depth-employees").click();
  await expect(page.locator(".node[data-type='person']").filter({ hasText: "Орлов Николай Сергеевич" })).toBeVisible();
  await expect(page.locator(".node[data-type='person'] .avatar").first()).toBeVisible();
});
