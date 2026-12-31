// Caminhos absolutos da sede e da raiz dos ambientes, num só lugar: vêm de manifesto.json (campo `caminhos`), para a sede
// poder mudar de lugar trocando uma linha. Os agentes gerados, os guias e o botão de parar tudo usam estes valores.
// Leitura síncrona, sem depender de manifesto.mjs.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const { caminhos } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "manifesto.json"), "utf8"));
if (typeof caminhos?.sede !== "string" || typeof caminhos?.ambientes !== "string") {
  throw new Error("manifesto.json: falta caminhos.sede ou caminhos.ambientes (texto); sem eles nenhum script da sede roda");
}
export const SEDE_PADRAO = caminhos.sede;
export const RAIZ_AMBIENTES = caminhos.ambientes;
