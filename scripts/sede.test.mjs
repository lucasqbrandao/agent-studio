// Caminho da sede numa constante só: o literal mora em manifesto.json (caminhos.sede) e sede.mjs o exporta; nenhum outro
// script (fora os testes, que conferem a saída) escreve o literal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SEDE_PADRAO, RAIZ_AMBIENTES } from "./sede.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const manifesto = JSON.parse(readFileSync(join(aqui, "..", "manifesto.json"), "utf8"));

test("sede: SEDE_PADRAO e RAIZ_AMBIENTES vêm de manifesto.json (caminhos)", () => {
  assert.equal(manifesto.caminhos?.sede, "C:/agent-studio/hq");
  assert.equal(manifesto.caminhos?.ambientes, "C:/agent-studio/environments");
  assert.equal(SEDE_PADRAO, manifesto.caminhos.sede);
  assert.equal(RAIZ_AMBIENTES, manifesto.caminhos.ambientes);
});

test("sede: nenhum .mjs não-teste de scripts/ (fora sede.mjs) tem o literal do caminho da sede", () => {
  // As duas formas: a do Windows e a do MSYS (/c/...); sem diferenciar maiúsculas.
  const literal = /c:[/\\]+agent-studio[/\\]+hq|\/c\/agent-studio\/hq/i;
  const achados = readdirSync(aqui)
    .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && f !== "sede.mjs")
    .filter((f) => literal.test(readFileSync(join(aqui, f), "utf8")));
  assert.deepEqual(achados, []);
});
