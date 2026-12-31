// Os cinco atalhos de IA, a última opção dentro de um ambiente (a prioridade é o papel). Saem de scripts/atalhos.mjs, sobre
// ias.mjs; o plugin orquestrador os publica como skills.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { carregar } from "./manifesto.mjs";
import { montarPlugin, lerNegacoesCopilot, NEGA_ACIONADO, NEGA_JUNTAR, conferePararTudo, SEDE_PADRAO } from "./gerar.mjs";
import { SKILLS_ATALHOS, FRASE_PEDIDO_ATALHO, montarAtalhos } from "./atalhos.mjs";
import { montarAmbiente } from "./ambientes.mjs";
import { FORMA_COPILOT, FRASE_GIT_ATALHO, ABERTURA_PEDIDO, SO_ESTAS_MUSE, FILA_MUSE } from "./ias.mjs";

const SEDE = join(dirname(fileURLToPath(import.meta.url)), "..");
const m = carregar(join(SEDE, "manifesto.json"));
const TIPOS = JSON.parse(readFileSync(join(SEDE, "produtos", "tipos.json"), "utf8"));
const NOMES = Object.values(SKILLS_ATALHOS);
const todos = () => Object.fromEntries(montarPlugin(m, SEDE));
const skill = (nome) => todos()[`plugin/orquestrador/skills/${nome}/SKILL.md`];
const descricao = (t) => JSON.parse(t.split("\n").find((l) => l.startsWith("description: ")).slice("description: ".length));
const linhaCopilot = (t) => t.split("\n").filter((l) => l.startsWith("copilot -p "));
const flags = (linha, flag) => [...linha.matchAll(new RegExp(`${flag} "([^"]+)"`, "g"))].map((x) => x[1]);
const paragrafo = (t, inicio) => t.split("\n\n").find((x) => x.startsWith(inicio)) ?? "";
const COMANDO_MUSE = m.politicas.conectores.muse.comando;
// O papel que usa a mesma fila do Muse.
const agenteDoMuse = () => montarAmbiente(m, TIPOS, m.ambientes.find((a) => a.id === "newsroom"), SEDE)
  .find((a) => a.rel === ".claude/agents/redes-sociais.md").conteudo;

test("atalhos: as 5 skills existem, com o nome da pasta", () => {
  assert.deepEqual(SKILLS_ATALHOS, { antigravity: "antigravity", copilot: "github-copilot", codex: "codex", perplexity: "perplexity", muse: "muse" });
  for (const n of NOMES) assert.match(skill(n), new RegExp(`^---\\nname: "${n}"\\n`), n);
});

test("atalhos: descrição e texto dizem primeiro um papel, atalho só sem papel que cubra a chamada, e aviso ao fundador", () => {
  for (const n of NOMES) {
    const t = skill(n);
    const d = descricao(t);
    assert.match(d, /primeiro um papel/, n);
    assert.match(d, /Dentro de um ambiente, atalho é a última opção/, n);
    assert.match(t, /nenhum papel do ambiente cobre a chamada/, n);
    assert.match(t, /\*\*Atalho, última opção dentro de um ambiente:\*\*/, n);
    assert.match(t, /diga ao fundador, numa linha, que usou o atalho e por quê/, n);
  }
});

test("atalhos: recusam produto de outro ambiente, não mandam dado de cliente e olham o botão de parar tudo", () => {
  for (const n of NOMES) {
    const t = skill(n);
    assert.match(t, /Pedido de produto de outro ambiente: não chame/, n);
    assert.match(t, /Nenhum dado de cliente/, n);
    assert.ok(t.includes("estado/parar-tudo"), n);
  }
});

test("atalho github-copilot: negações dos papéis e de juntar e publicar, liberações do atalho", () => {
  const t = skill("github-copilot");
  // FORMA_COPILOT diz que git e npm são liberados e manda refazer o comando negado; o atalho não os libera. Nele vale só
  // FRASE_GIT_ATALHO.
  assert.ok(!t.includes(FORMA_COPILOT));
  assert.doesNotMatch(t, /Forma dos comandos|git, gh, npm e leitura são liberados|refaça uma vez/i);
  const linhas = linhaCopilot(t);
  assert.equal(linhas.length, 2);
  const [linha, acionado] = linhas;
  assert.deepEqual(flags(linha, "--deny-tool"), [...lerNegacoesCopilot(SEDE), ...NEGA_JUNTAR]);
  // Com o botão acionado, o atalho confere antes e usa a linha sem nenhuma liberação de git, gh ou npm.
  assert.deepEqual(flags(acionado, "--deny-tool"), [...lerNegacoesCopilot(SEDE), ...NEGA_ACIONADO]);
  assert.deepEqual(flags(acionado, "--allow-tool"), ["read"]);
  assert.ok(t.includes(conferePararTudo(SEDE_PADRAO)));
  // A regra do Copilot casa o primeiro subcomando: não há como negar "git -c" nem "--config-env", logo o atalho não libera
  // git nenhum, nem o npm, que roda qualquer script. O risco que sobra vai escrito.
  assert.deepEqual(flags(linha, "--allow-tool"), ["shell(gh:*)", "read"]);
  assert.match(t, /Nunca use `git -c` nem `--config-env`/);
  assert.match(t, /\*\*Risco que sobra\.\*\*[^\n]*git -c[^\n]*gh repo sync/);
  // A frase do git vai nos dois lugares: no arquivo do pedido, que é o que o Copilot lê, e na explicação a quem chama.
  const paragrafos = t.split("\n\n");
  const pedido = paragrafos.find((x) => x.startsWith("**Como passar o pedido.**"));
  assert.ok(pedido.includes(`Depois, esta frase para o GitHub Copilot, copiada sem mudar: "${FRASE_GIT_ATALHO}"`));
  assert.ok(paragrafos.some((x) => x.startsWith(FRASE_GIT_ATALHO)), "falta a frase fora do pedido");
  // As negações vêm antes e vencem.
  for (const l of linhas) assert.ok(l.lastIndexOf("--deny-tool") < l.indexOf("--allow-tool"), l);
  for (const l of linhas) assert.ok(l.includes(`--add-dir '${SEDE_PADRAO}/estado/tmp' --add-dir '<PASTA_DA_SESSAO>'`), l);
  assert.ok(linha.includes(`"Leia o pedido completo no arquivo ${SEDE_PADRAO}/estado/tmp/atalho-copilot-<AAAAMMDD-HHMMSS>.txt`), linha);
  assert.ok(!flags(linha, "--allow-tool").includes("shell(gh)"));
  assert.match(t, /Juntar e publicar não vão por este atalho/);
  assert.match(t, /só pela CLI do Copilot do papel porteiro \(ambiente Platform\)/);
});

test("atalho github-copilot sem a lista de negações conferida: não chama o Copilot", () => {
  const t = Object.fromEntries(montarAtalhos(m))["plugin/orquestrador/skills/github-copilot/SKILL.md"];
  assert.match(t, /não chame o Copilot por este atalho/);
  assert.equal(linhaCopilot(t).length, 0);
});

// Na sede ou num produto, o Codex do atalho escreve só numa área separada (git worktree).
test("atalho codex: só numa área de trabalho separada, nunca na sede nem no repositório do produto", () => {
  const t = skill("codex");
  const i = t.indexOf("**Área separada.**");
  assert.ok(i > 0);
  const par = t.slice(i, t.indexOf("\n\n", i));
  for (const s of ["git worktree", "worktree add", "nunca na sede", "repositório do produto", "não chame o Codex"]) assert.ok(par.includes(s), s);
  assert.ok(i < t.indexOf("codex exec"));
});

// O atalho e o papel do Muse levam o pedido à mesma fila, sempre como rascunho.
const linhasMuse = (t) => t.split("\n").filter((l) => l.startsWith(`${COMANDO_MUSE} `));

test("atalho muse: fila de rascunhos (criar e ler), sem publicar", () => {
  const t = skill("muse");
  const linhas = linhasMuse(t);
  assert.deepEqual(linhas.map((l) => l.split(" ")[1]), ["criar", "ler"]);
  const arq = `${SEDE_PADRAO}/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>.txt`;
  // O texto do pedido vai no arquivo, gravado pela ferramenta Write; a linha de comando só diz qual.
  assert.ok(linhas[0].includes(`criar '${arq}'`), linhas[0]);
  assert.match(t, /ferramenta Write/);
  assert.ok(t.includes(SO_ESTAS_MUSE));
  assert.ok(t.includes("Nada se apaga da fila."));
  assert.match(t, /não publica, não comenta, não responde e não manda mensagem, nem com o ok do fundador/);
  assert.match(t, /Não publique, não comente, não responda e não mande mensagem: devolva o texto pronto, como rascunho\./);
});

test("atalho muse: sem login, mostra a saída ao fundador e só faz no lugar do Muse se ele aceitar", () => {
  const t = skill("muse");
  const par = paragrafo(t, "**Cota.**");
  assert.ok(par.includes("mostre as últimas linhas da saída ao fundador"), par);
  assert.ok(par.includes("se ele aceitar"), par);
  // O parágrafo de erro, que também cobre o sem login, remete à Cota.
  const erro = paragrafo(t, "Rode cada comando com o timeout");
  assert.ok(erro.includes("vale o que o parágrafo **Cota** diz, só se ele aceitar"), erro);
});

test("atalho muse: não libera envio com o ok do fundador (o atalho não envia nem com o ok)", () => {
  const t = skill("muse");
  assert.ok(!t.includes("só com o ok do fundador no chat"));
  const par = paragrafo(t, "**Segredos e envio em nome do fundador.**");
  for (const s of ["Nunca leia nem digite senha", "nem com o ok do fundador", "o rascunho volta ao fundador"]) assert.ok(par.includes(s), s);
});

test("atalho muse e o papel do Muse usam as mesmas peças (ias.mjs)", () => {
  const papel = agenteDoMuse();
  const t = skill("muse");
  for (const x of [papel, t]) {
    assert.ok(x.includes(FILA_MUSE(COMANDO_MUSE)));
    assert.ok(x.includes(SO_ESTAS_MUSE));
    assert.equal(linhasMuse(x).length, 2);
  }
});

test("atalhos: modelo e esforço vêm da referência da IA, na pasta da sessão", () => {
  assert.ok(skill("antigravity").includes("--model gemini-4-neon --effort medium --add-dir '<PASTA_DA_SESSAO>'"));
  const codex = skill("codex");
  assert.ok(codex.includes("-m gpt-6.2-sol -c model_reasoning_effort=high"));
  assert.ok(codex.includes("-C '<PASTA_DA_SESSAO>'"));
  assert.ok(codex.includes("--skip-git-repo-check"));
  assert.ok(!codex.includes("<WORKTREE>"));
  assert.match(codex, /não faz commit/);
  const pplx = skill("perplexity");
  assert.ok(pplx.includes("mcp__research-connector__search"));
  assert.ok(pplx.includes('model: "research-deep"'));
  const sem = { ...m, politicas: { ...m.politicas, referencias_ia: undefined } };
  assert.throws(() => montarPlugin(sem, SEDE), /referencias_ia/);
});

test("atalhos: o pedido tem a mesma ordem (segredos, frase do atalho, frase da IA, tarefa)", () => {
  for (const n of ["antigravity", "codex", "github-copilot"]) {
    const t = skill(n);
    assert.ok(t.includes("O pedido tem sempre esta ordem"), n);
    const i = t.indexOf(ABERTURA_PEDIDO);
    const f = t.indexOf(FRASE_PEDIDO_ATALHO);
    assert.ok(i > 0 && f > i, n);
  }
  const t = skill("codex");
  assert.ok(t.indexOf("Trabalhe só dentro de") > t.indexOf(FRASE_PEDIDO_ATALHO));
  assert.ok(t.indexOf("Trabalhe só dentro de") < t.indexOf("Depois vem a tarefa do fundador"));
});

test("atalho do Antigravity: linha com Google (sem permissões) e sem Google (sandbox); só Drive, Docs, Sheets e Agenda", () => {
  const t = skill("antigravity");
  const linhas = t.split("\n").filter((l) => l.startsWith("agy "));
  assert.equal(linhas.length, 2);
  const [comGoogle, semGoogle] = linhas;
  assert.ok(comGoogle.includes("--dangerously-skip-permissions"));
  assert.ok(!semGoogle.includes("--dangerously-skip-permissions"));
  assert.ok(semGoogle.includes(`--settings '{"toolPermission":"proceed-in-sandbox"}'`));
  assert.ok(t.indexOf("**Com Google**") < t.indexOf(comGoogle) && t.indexOf("**Sem Google**") < t.indexOf(semGoogle));
  for (const s of ["Drive", "Docs", "Sheets", "Agenda"]) assert.ok(descricao(t).includes(s), s);
  for (const s of ["Gmail", "YouTube", "Forms"]) assert.ok(!t.includes(s), s);
});

test("atalho do Copilot: pergunta ao fundador antes de ação sem volta", () => {
  const par = paragrafo(skill("github-copilot"), "**Ação sem volta: pergunte antes.**");
  for (const s of ["apagar repositório", "branch", "release", "forçar push", "fechar em massa", "pergunte ao fundador no chat"]) assert.ok(par.includes(s), s);
});

// A recusa de texto proibido vale também para quem chama montarAtalhos direto.
test("atalhos: texto proibido derruba a montagem", () => {
  for (const proibido of ["--allow-all-tools", "--yolo"]) {
    const ref = m.politicas.referencias_ia;
    const ruim = { ...m, politicas: { ...m.politicas, referencias_ia: { ...ref, antigravity: { ...ref.antigravity, modelo: `x ${proibido}` } } } };
    assert.throws(() => montarAtalhos(ruim), /proibido/, proibido);
  }
  assert.equal(montarAtalhos(m).length, 5);
});

const COM_ARQUIVO = { antigravity: "antigravity", codex: "codex", "github-copilot": "copilot" };

// O corte de cada IA e a parada da semana do Claude estão no manifesto e quem os aplica é o portão: um número escrito aqui
// seria uma segunda cópia da política, que envelhece sozinha.
test("atalhos: quem decide a cota é o portão (capacidade.mjs --ia), sem número da política no texto", () => {
  for (const [ia, n] of Object.entries(SKILLS_ATALHOS)) {
    const par = paragrafo(skill(n), "**Cota.**");
    for (const s of ["capacidade.mjs", `\`--ia ${ia}\``, "seção 2 da skill orquestrador:maestro", "`rodar: true`", `\`fornecedor: "${ia}"\``]) assert.ok(par.includes(s), `${n}: ${s}`);
    assert.doesNotMatch(par, /\d ?%|\b0,\d|uso\.json/, n);
    assert.equal(par.includes("o modelo e o esforço da decisão"), m.politicas.referencias_ia[ia].esforco !== null, n);
  }
});

test("atalhos: o pedido vai por arquivo em estado/tmp e é apagado com rm -f", () => {
  for (const [n, ia] of Object.entries(COM_ARQUIVO)) {
    const t = skill(n);
    const arq = `${SEDE_PADRAO}/estado/tmp/atalho-${ia}-<AAAAMMDD-HHMMSS>.txt`;
    const par = paragrafo(t, "**Como passar o pedido.**");
    for (const s of ["Nunca ponha o texto do pedido entre aspas na linha de comando", `Grave o pedido inteiro em ${arq} com a ferramenta Write`, `\`rm -f '${arq}'\``]) assert.ok(par.includes(s), `${n}: ${s}`);
    const linhas = t.split("\n").filter((x) => /^(agy|codex exec|copilot -p) /.test(x));
    assert.equal(linhas.length, n === "codex" ? 1 : 2, n);
    for (const l of linhas) assert.ok(l.includes(`"Leia o pedido completo no arquivo ${arq}`), `${n}: ${l}`);
  }
  const muse = skill("muse");
  assert.ok(muse.includes(`\`rm -f '${SEDE_PADRAO}/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>.txt' `));
});

test("atalhos: enviar em nome do fundador só com o ok dele no chat, antes da chamada", () => {
  for (const n of ["antigravity", "codex", "github-copilot", "perplexity"]) {
    const par = paragrafo(skill(n), "**Segredos e envio em nome do fundador.**");
    for (const s of ["Nunca leia nem digite senha", "só com o ok do fundador no chat, dado antes da chamada para aquela ação", "devolver o rascunho, sem enviar"]) assert.ok(par.includes(s), `${n}: ${s}`);
  }
  for (const n of ["antigravity", "codex", "github-copilot"]) assert.ok(skill(n).includes(FRASE_PEDIDO_ATALHO), n);
  assert.match(FRASE_PEDIDO_ATALHO, /a não ser que este pedido diga que ele autorizou aquela ação/);
});

test("atalho do Antigravity: proíbe os servidores MCP workspace-*", () => {
  assert.ok(skill("antigravity").includes("Não use os servidores MCP workspace-*."));
});
