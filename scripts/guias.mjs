// Guia por tipo de produto: um Markdown por tipo, gerado de produtos/tipos.json, que os agentes leem antes da tarefa.
// Quem grava é o gerar.mjs (gerarTudo).
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { SEDE_PADRAO } from "./sede.mjs";

export function guiaMarkdown(tipo) {
  const linhas = [
    `# Guia do tipo: ${tipo.nome}`,
    "",
    "Gerado de `produtos/tipos.json` por `node scripts/gerar.mjs`; não edite à mão.",
    "",
    tipo.o_que,
    "",
    "## Tecnologia",
    "",
    tipo.tecnologia,
    "",
    "Quem faz cada etapa é a equipe do ambiente do produto (AGENTS.md da pasta).",
    "",
    "## Caminho",
    "",
    ...tipo.etapas.map((e, i) => `${i + 1}. **${e.nome}**. Entrega: ${e.entrega}${e.parada ? ` **Parada: ${e.parada}.**` : ""}`),
  ];
  if (tipo.modos?.length) {
    linhas.push("", "## Modos", "");
    for (const x of tipo.modos) {
      linhas.push(`- **${x.nome}** (\`${x.id}\`)${x.etapas_extras.length ? ": acrescenta" : ": o caminho acima, sem etapa a mais."}`);
      for (const e of x.etapas_extras) linhas.push(`  - ${e}`);
    }
  }
  linhas.push("", "## Só o fundador", "", ...tipo.so_o_fundador.map((x) => `- ${x}`), "",
    "Em todo tipo, também: abrir ou fechar produto, criar contas e fazer login, qualquer gasto, dado pessoal de cliente, apagar sem volta, e e-mail, convite, mensagem, comentário, resposta e compartilhamento em nome dele.", "",
    "Nunca, por ninguém: digitar senhas e fazer pagamentos.", "",
    "## Botão de parar tudo", "",
    "Antes de qualquer ação automática que este guia libera (publicar, postar, ir ao ar, enviar, levar para produção), confira se existe o arquivo `" + SEDE_PADRAO + "/estado/parar-tudo`. Se existir, não faça a ação: pare e avise quem te acionou.");
  return linhas.join("\n") + "\n";
}

export function montarGuias(raiz) {
  const arq = join(raiz, "produtos", "tipos.json");
  if (!existsSync(arq)) return [];
  const tj = JSON.parse(readFileSync(arq, "utf8"));
  return tj.tipos.map((t) => [`produtos/guias/${t.id}.md`, guiaMarkdown(t)]);
}
