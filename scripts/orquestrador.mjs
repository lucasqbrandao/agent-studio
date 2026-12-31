// Plugin orquestrador. O gerador escreve só o que sai do manifesto: skills/maestro (da fonte
// plugin-fontes/orquestrador-maestro.md), os 5 atalhos de IA (atalhos.mjs) e hooks/ambientes.gerado.ts (a tabela id, nome e
// pasta absoluta que o gancho usa). O resto do plugin (plugin.json, hooks.json, register.tsx, ambiente.ts, types, README) é
// escrito à mão.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { montarAtalhos, quemJunta } from "./atalhos.mjs";
import { SEDE_PADRAO } from "./sede.mjs";
import { PROIBIDO_NO_PLUGIN } from "./ias.mjs";

export const PASTA_ORQUESTRADOR = "plugin/orquestrador";
export const ARQUIVO_AMBIENTES = `${PASTA_ORQUESTRADOR}/hooks/ambientes.gerado.ts`;
// Referência de cada IA para o portão fora de ambiente (capacidade.mjs --ia): a mesma dos atalhos.
const NOMES_IA = { antigravity: "Antigravity", copilot: "GitHub Copilot", codex: "Codex", perplexity: "Perplexity", muse: "Muse" };

function skillMaestro(m, sede) {
  const ambientes = m.ambientes.map((a) => `- **${a.nome}**: \`${m.caminhos.ambientes}/${a.pasta}\` (${a.produtos.map((p) => p.nome).join(", ")})`).join("\n");
  for (const ia of Object.keys(NOMES_IA)) if (!m.politicas?.referencias_ia?.[ia]) throw new Error(`referência da IA inexistente: ${ia} (politicas.referencias_ia)`);
  const referencias = Object.entries(NOMES_IA).map(([ia, nome]) => `${nome}: \`${ia}\``).join("; ");
  const t = readFileSync(join(sede, "plugin-fontes", "orquestrador-maestro.md"), "utf8").replace(/\r\n/g, "\n")
    .replaceAll("{sede}", SEDE_PADRAO).replaceAll("{ambientes}", ambientes).replaceAll("{referencias}", referencias)
    .replaceAll("{juntar}", quemJunta(m));
  const sobra = t.match(/\{(sede|ambientes|referencias|juntar)\}/);
  if (sobra) throw new Error(`orquestrador-maestro.md: sobra no texto (${sobra[0]})`);
  return t;
}

function tabelaTs(m) {
  const linhas = m.ambientes.map((a) => `  { id: ${JSON.stringify(a.id)}, nome: ${JSON.stringify(a.nome)}, pasta: ${JSON.stringify(`${m.caminhos.ambientes}/${a.pasta}`)} },`);
  return [
    "// Gerado por scripts/gerar.mjs a partir de manifesto.json (ambientes e caminhos.ambientes); não edite à mão.",
    "export const AMBIENTES: readonly { id: string; nome: string; pasta: string }[] = [",
    ...linhas,
    "]",
    "",
  ].join("\n");
}

// [caminho relativo, conteúdo] de tudo o que o gerador escreve no plugin orquestrador.
export function montarOrquestrador(m, sede, opcoesAtalhos) {
  const arquivos = [
    [`${PASTA_ORQUESTRADOR}/skills/maestro/SKILL.md`, skillMaestro(m, sede)],
    ...montarAtalhos(m, opcoesAtalhos),
    [ARQUIVO_AMBIENTES, tabelaTs(m)],
  ];
  for (const [rel, conteudo] of arquivos) {
    const achado = conteudo.match(PROIBIDO_NO_PLUGIN);
    if (achado) throw new Error(`${rel}: texto proibido no plugin (${achado[0]})`);
  }
  return arquivos;
}
