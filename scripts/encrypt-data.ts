import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encryptBytes, encryptJson, KDF_ITERATIONS } from "../src/crypto/envelope.ts";
import { parseOrgDocument } from "../src/shared/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const passphrase = process.env.ORG_PASSPHRASE ?? "";
if (passphrase.length < 8) {
  console.error("Задайте ORG_PASSPHRASE (не короче 8 символов). Парольную фразу не передавайте аргументом.");
  process.exit(1);
}

const input = process.argv.includes("--in") ? process.argv[process.argv.indexOf("--in") + 1] : "private/org.json";
const photosDir = process.argv.includes("--photos") ? process.argv[process.argv.indexOf("--photos") + 1] : "private/photos";
if (!input) {
  console.error("Укажите --in путь/к/org.json");
  process.exit(1);
}

const document = parseOrgDocument(JSON.parse(readFileSync(input, "utf8")) as unknown);
const { envelope, key, salt } = await encryptJson(document, passphrase, { iterations: KDF_ITERATIONS });
const outDir = join(root, "public/data");
mkdirSync(join(outDir, "photos"), { recursive: true });
writeFileSync(join(outDir, "org.enc.json"), `${JSON.stringify(envelope, null, 2)}\n`);

let photoCount = 0;
try {
  for (const name of readdirSync(photosDir)) {
    const id = basename(name, extname(name));
    if (!document.employees.some((employee) => employee.photoId === id)) continue;
    const bytes = new Uint8Array(readFileSync(join(photosDir, name)));
    const photo = await encryptBytes(bytes, key, salt, KDF_ITERATIONS);
    writeFileSync(join(outDir, "photos", `${id}.enc`), `${JSON.stringify(photo)}\n`);
    photoCount += 1;
  }
} catch {
  // Photos are optional.
}

console.log(`Зашифровано: блоков ${document.units.length}, сотрудников ${document.employees.length}, фото ${photoCount}.`);
console.log("Открытый JSON и фото не коммитьте. В репозиторий должны попасть только файлы public/data/*.enc.json и *.enc.");
