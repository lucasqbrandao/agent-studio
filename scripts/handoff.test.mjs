import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { validarHandoff, validarSchema } from "./handoff.mjs";

const schema = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "handoff.schema.json"), "utf8"),
);

const valido = () => ({
  task_id: "T-1",
  role_id: "qa",
  status: "done",
  summary: "ok",
  commit: null,
  evidence: ["log"],
  checks: [{ name: "suite", state: "passed", evidence: "216 passando" }],
  risks: [],
  next_decision: "nenhuma",
  human_approval_required: false,
  known_cost: 0,
});

test("handoff válido não tem erros", () => {
  assert.deepEqual(validarHandoff(valido(), schema), []);
});

test("handoff sem campo obrigatório é recusado e o erro nomeia o campo", () => {
  const h = valido();
  delete h.next_decision;
  const erros = validarHandoff(h, schema);
  assert.equal(erros.length, 1);
  assert.match(erros[0], /next_decision/);
});

test("enum fora da lista é recusado", () => {
  const h = valido();
  h.status = "quase_pronto";
  const erros = validarHandoff(h, schema);
  assert.equal(erros.length, 1);
  assert.match(erros[0], /status/);
});

test("tipo errado e enum aninhado em checks são recusados", () => {
  const h = valido();
  h.human_approval_required = "não";
  h.checks[0].state = "talvez";
  const erros = validarHandoff(h, schema);
  assert.equal(erros.length, 2);
  assert.ok(erros.some((e) => /human_approval_required/.test(e)));
  assert.ok(erros.some((e) => /checks\[0\]\.state/.test(e)));
});

test("minimum recusa custo negativo e tipo nulo é aceito", () => {
  const h = valido();
  h.known_cost = -1;
  assert.match(validarHandoff(h, schema).join("\n"), /known_cost/);
  h.known_cost = null;
  assert.deepEqual(validarHandoff(h, schema), []);
});

test("número que estoura (1e999 no JSON vira Infinity) não passa por number", () => {
  const h = JSON.parse(JSON.stringify(valido()).replace('"known_cost":0', '"known_cost":1e999'));
  assert.equal(h.known_cost, Infinity);
  assert.match(validarHandoff(h, schema).join("\n"), /^known_cost: esperado/);
});

test("campo fora do esquema é recusado e o erro nomeia o campo", () => {
  const h = valido();
  h.extra = 1;
  h.checks[0].lixo = true;
  const erros = validarHandoff(h, schema);
  assert.equal(erros.length, 2);
  assert.ok(erros.some((e) => /^extra:/.test(e)));
  assert.ok(erros.some((e) => /^checks\[0\]\.lixo:/.test(e)));
});

test("string vazia em campo com minLength é recusada", () => {
  const h = valido();
  h.task_id = "";
  const erros = validarHandoff(h, schema);
  assert.equal(erros.length, 1);
  assert.match(erros[0], /task_id/);
});

test("campo com nome de propriedade herdada (constructor) também é recusado como fora do esquema", () => {
  const h = valido();
  h.constructor = "x";
  const erros = validarHandoff(h, schema);
  assert.deepEqual(erros, ["constructor: campo fora do esquema"]);
});

// O mesmo validador confere o manifesto contra manifesto.schema.json.
const PEQUENO = {
  type: "object",
  additionalProperties: false,
  required: ["id", "itens"],
  properties: {
    id: { $ref: "#/$defs/id" },
    versao: { const: "2" },
    itens: { type: "array", minItems: 1, maxItems: 2, items: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 10, maximum: 9 } },
    mapa: { type: "object", additionalProperties: { $ref: "#/$defs/id" } },
  },
  $defs: { id: { type: "string", pattern: "^[a-z]+$" } },
};

test("validarSchema: $ref, pattern, const, limites de itens e de números, e mapa de valores", () => {
  assert.deepEqual(validarSchema({ id: "ok", versao: "2", itens: [1], mapa: { a: "b" } }, PEQUENO), []);
  const erros = validarSchema({ id: "Não", versao: "3", itens: [0, 10, 3], mapa: { a: "1" } }, PEQUENO);
  for (const re of [/^id: .*padrão/, /^versao: esperado "2"/, /^itens: mais itens que o máximo de 2/, /^itens\[0\]: 0 precisa ser maior que 0/, /^itens\[1\]: 10 é maior que o máximo 9/, /^itens\[1\]: 10 precisa ser menor que 10/, /^mapa\.a: .*padrão/]) {
    assert.ok(erros.some((e) => re.test(e)), `${re}\n${erros.join("\n")}`);
  }
  assert.ok(validarSchema({ id: "a", itens: [] }, PEQUENO).some((e) => /^itens: menos itens/.test(e)));
});

test("validarSchema: palavra não suportada é erro, mesmo num ramo que o dado não visita, e $ref só local", () => {
  assert.throws(() => validarSchema({}, { type: "object", properties: { a: { format: "email" } } }), /#\/properties\/a: palavra de schema não suportada \(format\)/);
  assert.throws(() => validarSchema({}, { type: "object", oneOf: [] }), /não suportada \(oneOf\)/);
  assert.throws(() => validarSchema(1, { $ref: "https://exemplo.invalid/s.json" }), /\$ref não suportado/);
  assert.throws(() => validarSchema(1, { $ref: "#/$defs/nada", $defs: {} }), /\$ref não suportado ou inexistente/);
});
