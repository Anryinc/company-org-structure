import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authHeaders, createEmployee, createTestApp, createUnit, destroy, login, type TestApp } from "./helpers.js";

const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("photo uploads", () => {
  let ctx: TestApp;
  let cookie = "";
  let csrf = "";
  let employeeId = "";

  beforeAll(async () => {
    ctx = await createTestApp();
    const session = await login(ctx.app);
    cookie = session.cookie;
    csrf = session.csrf;
    const company = await createUnit(ctx.app, cookie, csrf, "company", "Альфа", null);
    const department = await createUnit(ctx.app, cookie, csrf, "department", "Департамент", company.id);
    const division = await createUnit(ctx.app, cookie, csrf, "division", "Отдел", department.id);
    const team = await createUnit(ctx.app, cookie, csrf, "team", "Команда", division.id);
    const employee = await createEmployee(ctx.app, cookie, csrf, {
      fullName: "Морозова Алина Сергеевна",
      position: "Инженер",
      legalEntity: "ООО «Альфа»",
      unitId: team.id,
    });
    employeeId = employee.id;
  });

  afterAll(async () => {
    await destroy(ctx);
  });

  it("accepts a real PNG, re-encodes it, and rejects everything else", async () => {
    const unauth = await ctx.app.inject({
      method: "POST",
      url: `/api/admin/employees/${employeeId}/photo`,
      ...multipart("note.txt", "text/plain", Buffer.from("hello")),
    });
    expect(unauth.statusCode).toBe(401);

    const text = await upload(Buffer.from("hello"), "note.txt", "text/plain");
    expect(text.statusCode).toBe(400);
    expect(text.json().error).toBe("UNSUPPORTED_TYPE");

    const gif = await upload(Buffer.from("GIF89a"), "pic.gif", "image/gif");
    expect(gif.statusCode).toBe(400);
    expect(gif.json().error).toBe("UNSUPPORTED_TYPE");

    const svg = await upload(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"), "x.svg", "image/svg+xml");
    expect(svg.statusCode).toBe(400);

    const fakeJpeg = await upload(Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x11]), "x.jpg", "image/jpeg");
    expect(fakeJpeg.statusCode).toBe(400);
    expect(fakeJpeg.json().error).toBe("INVALID_IMAGE");

    const tooBig = await upload(Buffer.alloc(5 * 1024 * 1024 + 128, 1), "big.png", "image/png");
    expect(tooBig.statusCode).toBe(413);

    const ok = await upload(PNG_1x1, "portrait.png", "image/png");
    expect(ok.statusCode).toBe(200);
    const photoId = ok.json().photoId as string;
    expect(photoId).toMatch(/^[0-9a-f-]{36}$/);

    const photo = await ctx.app.inject({ method: "GET", url: `/api/photos/${photoId}` });
    expect(photo.statusCode).toBe(200);
    expect(photo.headers["content-type"]).toBe("image/webp");
    expect(photo.headers["x-content-type-options"]).toBe("nosniff");
    expect(photo.headers["content-disposition"]).toContain("portrait.webp");
    expect(photo.rawPayload.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(photo.rawPayload.subarray(8, 12).toString("ascii")).toBe("WEBP");

    const traversal = await ctx.app.inject({ method: "GET", url: "/api/photos/..%2f..%2fetc%2fpasswd" });
    expect([400, 404]).toContain(traversal.statusCode);
    expect(String(traversal.headers["content-type"])).toContain("application/json");
    expect(traversal.body).not.toContain("root:");

    const removed = await ctx.app.inject({
      method: "DELETE",
      url: `/api/admin/employees/${employeeId}/photo`,
      headers: authHeaders(cookie, csrf),
      payload: {},
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json().photoId).toBeNull();
    const gone = await ctx.app.inject({ method: "GET", url: `/api/photos/${photoId}` });
    expect(gone.statusCode).toBe(404);
  });

  function upload(data: Buffer, filename: string, type: string) {
    const form = multipart(filename, type, data);
    return ctx.app.inject({
      method: "POST",
      url: `/api/admin/employees/${employeeId}/photo`,
      headers: { ...authHeaders(cookie, csrf), ...form.headers },
      payload: form.payload,
    });
  }
});

function multipart(filename: string, type: string, data: Buffer): { payload: Buffer; headers: Record<string, string> } {
  const boundary = "----orgboundary";
  return {
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
      ),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}
