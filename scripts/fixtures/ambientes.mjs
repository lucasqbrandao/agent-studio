// Apoio dos testes da geração por ambiente (ambientes.test.mjs e ambientes-diario.test.mjs). Só pastas temporárias.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { desfazerAmbiente, gerarAmbientes } from "../ambientes.mjs";

export const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MANIFESTO = () => JSON.parse(readFileSync(join(REPO, "manifesto.json"), "utf8"));
export const TIPOS = () => JSON.parse(readFileSync(join(REPO, "produtos", "tipos.json"), "utf8"));
export const ambiente = (m, id) => m.ambientes.find((a) => a.id === id);

const criadas = [];
export const limpar = () => { for (const d of criadas) rmSync(d, { recursive: true, force: true }); };
// Pelo caminho real: a pasta temporária pode vir em nome curto (8.3) ou por junção, e o gerador trabalha no caminho real.
export const novaRaiz = () => { const d = realpathSync.native(mkdtempSync(join(tmpdir(), "agent-studio-amb-"))); criadas.push(d); return d; };
export const gerar = (raiz, extra = {}) => gerarAmbientes({ m: MANIFESTO(), tj: TIPOS(), sede: REPO, raiz, ...extra });
export const desfazer = (raiz, id, extra = {}) => desfazerAmbiente({ m: MANIFESTO(), raiz, ambiente: id, ...extra });
export const escrever = (caminho, conteudo) => { mkdirSync(dirname(caminho), { recursive: true }); writeFileSync(caminho, conteudo); };
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
// A árvore de arquivos e pastas com a soma de cada arquivo, sem o diário de volta (.sede-volta fica de propósito).
export function arvore(raiz) {
  if (!existsSync(raiz)) return [];
  return readdirSync(raiz, { recursive: true, withFileTypes: true })
    .map((x) => {
      const caminho = join(x.parentPath, x.name);
      const rel = caminho.slice(raiz.length + 1).replaceAll("\\", "/");
      return x.isFile() ? `${rel} ${sha256(readFileSync(caminho))}` : `${rel}/`;
    })
    .filter((l) => !l.split(" ")[0].split("/").includes(".sede-volta"))
    .sort();
}
// Sem as pastas: o que sobra depois de desfazer é só o que já estava lá.
export const somenteArquivos = (raiz) => arvore(raiz).filter((l) => !l.endsWith("/"));
export const agenteComNome = (nome) => `---\nname: ${nome}\ndescription: meu\n---\n\nmeu agente\n`;
// Manifesto com a "raiz real" numa pasta temporária, nunca o caminho do manifesto.
export const comRaizReal = (real) => { const m = MANIFESTO(); m.caminhos.ambientes = real.replaceAll("\\", "/"); return m; };
export const CLAUDE_DO_USUARIO = Buffer.from("# minhas regras\r\nsempre em português\r\n");
