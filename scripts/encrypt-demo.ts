import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { KDF_ITERATIONS, encryptJson } from "../src/crypto/envelope.ts";
import { DEMO_PASSPHRASE, demoDocument } from "../src/data/demo.ts";
import { parseOrgDocument } from "../src/shared/schema.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const document = parseOrgDocument(demoDocument());
const { envelope } = await encryptJson(document, DEMO_PASSPHRASE, { iterations: KDF_ITERATIONS });
const outDir = join(root, "public/data");
mkdirSync(join(outDir, "photos"), { recursive: true });
writeFileSync(join(outDir, "org.enc.json"), `${JSON.stringify(envelope, null, 2)}\n`);
console.log(`Зашифрован демонстрационный справочник: ${document.units.length} блоков, ${document.employees.length} сотрудников.`);
console.log(`Демо-фраза: ${DEMO_PASSPHRASE}`);
