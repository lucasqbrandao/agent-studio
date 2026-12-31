// Validador pequeno de JSON Schema, sem dependência: confere um handoff contra handoff.schema.json e o manifesto contra
// manifesto.schema.json (validarComSchema, em manifesto.mjs). Cobre só as palavras de SUPORTADAS, com $ref apenas para "#/$defs/<nome>"; qualquer
// outra palavra é erro, para um schema nunca parecer valer sem valer.
// Uso: node scripts/handoff.mjs <arquivo.json>
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ehPrincipal } from "./principal.mjs";

const ANOTACOES = ["$schema", "$id", "$comment", "title", "description"];
const SUPORTADAS = [
  "$ref", "$defs", "type", "const", "enum", "pattern", "minLength", "minimum", "maximum", "exclusiveMinimum",
  "exclusiveMaximum", "required", "properties", "additionalProperties", "items", "minItems", "maxItems",
];

// Percorre o schema inteiro antes de validar, para uma palavra não suportada aparecer até num ramo que o dado não visita.
export function conferirSchema(schema, onde = "#") {
  for (const chave of Object.keys(schema)) {
    if (!SUPORTADAS.includes(chave) && !ANOTACOES.includes(chave)) throw new Error(`${onde}: palavra de schema não suportada (${chave})`);
  }
  for (const grupo of ["properties", "$defs"]) {
    for (const [nome, sub] of Object.entries(schema[grupo] ?? {})) conferirSchema(sub, `${onde}/${grupo}/${nome}`);
  }
  for (const chave of ["items", "additionalProperties"]) {
    if (schema[chave] && typeof schema[chave] === "object") conferirSchema(schema[chave], `${onde}/${chave}`);
  }
}

function alvo(ref, raiz) {
  const nome = /^#\/\$defs\/([A-Za-z0-9_-]+)$/.exec(ref)?.[1];
  if (nome === undefined || !Object.hasOwn(raiz.$defs ?? {}, nome)) throw new Error(`$ref não suportado ou inexistente: ${ref}`);
  return raiz.$defs[nome];
}

function tipoDe(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v; // string, number, boolean, object
}

function confere(valor, tipo) {
  const t = tipoDe(valor);
  if (tipo === "integer") return Number.isInteger(valor);
  if (tipo === "number") return Number.isFinite(valor);
  return t === tipo;
}

function validar(valor, schema, caminho, erros, raiz) {
  const onde = caminho || "(raiz)";
  const em = (campo) => (caminho ? `${caminho}.${campo}` : campo);
  if (schema.$ref !== undefined) validar(valor, alvo(schema.$ref, raiz), caminho, erros, raiz);
  if (schema.type !== undefined) {
    const tipos = [].concat(schema.type);
    if (!tipos.some((t) => confere(valor, t))) {
      erros.push(`${onde}: esperado ${tipos.join(" ou ")}, recebido ${tipoDe(valor)}`);
      return;
    }
  }
  if (schema.const !== undefined && valor !== schema.const) erros.push(`${onde}: esperado ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(valor)) {
    erros.push(`${onde}: valor ${JSON.stringify(valor)} fora da lista (${schema.enum.join(", ")})`);
  }
  if (typeof valor === "number") {
    if (schema.minimum !== undefined && valor < schema.minimum) erros.push(`${onde}: ${valor} é menor que o mínimo ${schema.minimum}`);
    if (schema.maximum !== undefined && valor > schema.maximum) erros.push(`${onde}: ${valor} é maior que o máximo ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && valor <= schema.exclusiveMinimum) erros.push(`${onde}: ${valor} precisa ser maior que ${schema.exclusiveMinimum}`);
    if (schema.exclusiveMaximum !== undefined && valor >= schema.exclusiveMaximum) erros.push(`${onde}: ${valor} precisa ser menor que ${schema.exclusiveMaximum}`);
  }
  if (typeof valor === "string") {
    if (schema.minLength !== undefined && valor.length < schema.minLength) erros.push(`${onde}: texto menor que o mínimo de ${schema.minLength} caractere(s)`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, "u").test(valor)) erros.push(`${onde}: ${JSON.stringify(valor)} não segue o padrão ${schema.pattern}`);
  }
  if (tipoDe(valor) === "object") {
    for (const campo of schema.required ?? []) {
      if (!Object.hasOwn(valor, campo)) erros.push(`${em(campo)}: campo obrigatório ausente`);
    }
    for (const [campo, v] of Object.entries(valor)) {
      if (Object.hasOwn(schema.properties ?? {}, campo)) validar(v, schema.properties[campo], em(campo), erros, raiz);
      else if (schema.additionalProperties === false) erros.push(`${em(campo)}: campo fora do esquema`);
      else if (schema.additionalProperties) validar(v, schema.additionalProperties, em(campo), erros, raiz);
    }
  }
  if (Array.isArray(valor)) {
    if (schema.minItems !== undefined && valor.length < schema.minItems) erros.push(`${onde}: menos itens que o mínimo de ${schema.minItems}`);
    if (schema.maxItems !== undefined && valor.length > schema.maxItems) erros.push(`${onde}: mais itens que o máximo de ${schema.maxItems}`);
    if (schema.items) valor.forEach((item, i) => validar(item, schema.items, `${caminho}[${i}]`, erros, raiz));
  }
}

export function validarSchema(valor, schema) {
  conferirSchema(schema);
  const erros = [];
  validar(valor, schema, "", erros, schema);
  return erros;
}

export const validarHandoff = validarSchema;

const esteArquivo = fileURLToPath(import.meta.url);
if (ehPrincipal(import.meta.url)) {
  const arquivo = process.argv[2];
  if (!arquivo) {
    console.error("uso: node scripts/handoff.mjs <arquivo.json>");
    process.exit(1);
  }
  const sede = join(dirname(esteArquivo), "..");
  const schema = JSON.parse(readFileSync(join(sede, "handoff.schema.json"), "utf8"));
  let erros;
  try {
    erros = validarHandoff(JSON.parse(readFileSync(arquivo, "utf8")), schema);
  } catch (e) {
    erros = [`não foi possível ler ${arquivo}: ${e.message}`];
  }
  for (const e of erros) console.error(e);
  console.log(erros.length ? `${erros.length} erro(s)` : "handoff válido");
  process.exit(erros.length ? 1 : 0);
}
