// Botão de parar tudo: enquanto o arquivo estado/parar-tudo existir, nenhum agente faz ação automática (publicar,
// postar, ir ao ar, enviar às lojas). Existir basta: o conteúdo (data e motivo) é só para quem lê.
// Uso: node scripts/parar-tudo.mjs parar "<motivo>" | liberar | estado
import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ehPrincipal } from "./principal.mjs";
import { SEDE_PADRAO } from "./sede.mjs";

export const arquivoParar = (sede) => join(sede, "estado", "parar-tudo");
const arquivo = arquivoParar;

export function estaParado(sede) {
  return existsSync(arquivo(sede));
}

export function parar(sede, motivo) {
  mkdirSync(join(sede, "estado"), { recursive: true });
  writeFileSync(arquivo(sede), `${new Date().toISOString()}\n${motivo ?? ""}\n`);
}

export function liberar(sede) {
  rmSync(arquivo(sede), { force: true });
}

export function estado(sede) {
  if (!estaParado(sede)) return "livre";
  const [quando = "", motivo = ""] = readFileSync(arquivo(sede), "utf8").split(/\r?\n/);
  return `parado desde ${quando || "data desconhecida"}: ${motivo || "sem motivo"}`;
}

const esteArquivo = fileURLToPath(import.meta.url);
if (ehPrincipal(import.meta.url)) {
  // EMPRESA_SEDE só para os testes apontarem uma pasta temporária. O padrão é a sede do manifesto, a mesma que os agentes
  // conferem; rodado de uma área de trabalho (git worktree), o botão ainda age na sede.
  const sede = process.env.EMPRESA_SEDE || SEDE_PADRAO;
  const [cmd, ...resto] = process.argv.slice(2);
  if (cmd === "parar") parar(sede, resto.join(" "));
  else if (cmd === "liberar") liberar(sede);
  else if (cmd !== "estado") { console.error('uso: node scripts/parar-tudo.mjs parar "<motivo>" | liberar | estado'); process.exit(2); }
  console.log(`${estado(sede)} (${resolve(arquivo(sede))})`);
}
