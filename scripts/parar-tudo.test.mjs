import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { estaParado, parar, liberar, arquivoParar } from "./parar-tudo.mjs";
import { SEDE_PADRAO } from "./sede.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "parar-tudo.mjs");
const sedeNova = () => { const s = mkdtempSync(join(tmpdir(), "parar-")); mkdirSync(join(s, "estado")); return s; };
const cli = (sede, ...args) => execFileSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, EMPRESA_SEDE: sede }, encoding: "utf8" }).trim();

test("livre quando o arquivo não existe", () => {
  const s = sedeNova();
  assert.equal(estaParado(s), false);
  assert.match(cli(s, "estado"), /^livre \(/);
});

test("parar grava data e motivo, e o estado diz desde quando", () => {
  const s = sedeNova();
  parar(s, "teste do fundador");
  assert.equal(estaParado(s), true);
  assert.match(readFileSync(join(s, "estado", "parar-tudo"), "utf8"), /^\d{4}-\d{2}-\d{2}T.*\nteste do fundador\n$/);
  assert.match(cli(s, "estado"), /^parado desde \d{4}-\d{2}-\d{2}T[^:]+:\d\d:\d\d.*: teste do fundador \(/);
});

test("arquivo vazio criado à mão também conta como parado", () => {
  const s = sedeNova();
  writeFileSync(join(s, "estado", "parar-tudo"), "");
  assert.equal(estaParado(s), true);
  assert.match(cli(s, "estado"), /^parado/);
});

test("liberar apaga o arquivo e não falha se já estiver livre", () => {
  const s = sedeNova();
  parar(s, "x");
  liberar(s);
  liberar(s);
  assert.equal(existsSync(join(s, "estado", "parar-tudo")), false);
  assert.equal(estaParado(s), false);
});

test("pela linha de comando: parar e liberar", () => {
  const s = sedeNova();
  cli(s, "parar", "pela CLI");
  assert.equal(estaParado(s), true);
  cli(s, "liberar");
  assert.equal(estaParado(s), false);
});

test("sem EMPRESA_SEDE, o botão usa a sede do manifesto", () => {
  assert.ok(arquivoParar(SEDE_PADRAO).replaceAll("\\", "/").endsWith("agent-studio/hq/estado/parar-tudo"));
  assert.match(readFileSync(SCRIPT, "utf8"), /process\.env\.EMPRESA_SEDE \|\| SEDE_PADRAO/);
});

test("a saída diz o caminho absoluto do arquivo", () => {
  const s = sedeNova();
  assert.ok(cli(s, "parar", "x").includes(join(s, "estado", "parar-tudo")));
  assert.ok(cli(s, "liberar").includes(join(s, "estado", "parar-tudo")));
});
