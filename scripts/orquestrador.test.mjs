// Plugin orquestrador: o que o gerador escreve (skill maestro, 5 atalhos com o prefixo orquestrador:, a tabela dos
// ambientes), o catálogo e os textos do Maestro.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { montarOrquestrador, ARQUIVO_AMBIENTES } from "./orquestrador.mjs";
import { montarPlugin } from "./gerar.mjs";
import { decidir } from "./capacidade.mjs";
import { RAIZ_AMBIENTES, SEDE_PADRAO } from "./sede.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const REPO = join(AQUI, "..");
const M = () => JSON.parse(readFileSync(join(REPO, "manifesto.json"), "utf8"));
const criadas = [];
after(() => { for (const d of criadas) rmSync(d, { recursive: true, force: true }); });
const temp = () => { const d = mkdtempSync(join(tmpdir(), "orq-teste-")); criadas.push(d); return d; };
const arquivos = () => Object.fromEntries(montarOrquestrador(M(), REPO, {}));
const ATALHOS = ["antigravity", "github-copilot", "codex", "perplexity", "muse"];
const skill = () => arquivos()["plugin/orquestrador/skills/maestro/SKILL.md"];

test("gera a skill maestro, os 5 atalhos e a tabela dos ambientes, e nada mais", () => {
  assert.deepEqual(Object.keys(arquivos()).sort(), [
    ARQUIVO_AMBIENTES,
    ...["maestro", ...ATALHOS].map((s) => `plugin/orquestrador/skills/${s}/SKILL.md`),
  ].sort());
});

test("atalhos: name sem prefixo, última opção só dentro de um ambiente, direto fora, e com o botão de parar tudo", () => {
  const a = arquivos();
  for (const s of ATALHOS) {
    const t = a[`plugin/orquestrador/skills/${s}/SKILL.md`];
    assert.match(t, new RegExp(`^name: "${s}"$`, "m"), s);
    assert.match(t, /Atalho do Orquestrador para/, s);
    assert.match(t, /Dentro de um ambiente, atalho é a última opção/, s);
    assert.match(t, /fora de ambiente, pode usar direto/, s);
    assert.match(t, /orquestrador:maestro/, s);
    assert.ok(t.includes(`${SEDE_PADRAO}/estado/parar-tudo`), s);
    assert.match(t, /Pedido de produto de outro ambiente: não chame/, s);
  }
});

test("skill maestro: os dois ramos (fora e dentro), o portão de memória fora, a lista dos ambientes e nenhum papel com prefixo", () => {
  const t = skill();
  assert.match(t, /^name: "maestro"$/m);
  assert.match(t, /## 2\. Fora de ambiente/);
  assert.match(t, /## 3\. Dentro de um ambiente/);
  assert.match(t, /Ambiente desta sessão: <nome> \(<pasta>\)/);
  assert.match(t, /Fora de ambiente: sem papéis/);
  assert.ok(t.includes(`node "${SEDE_PADRAO}/scripts/ambientes.mjs" onde`));
  const fora = t.slice(t.indexOf("## 2. Fora de ambiente"), t.indexOf("## 3. Dentro de um ambiente"));
  assert.match(fora, /Portão de memória antes de chamar outra IA/);
  assert.ok(fora.includes(`node "${SEDE_PADRAO}/scripts/capacidade.mjs" --ia <ia> `));
  assert.match(fora, /Sem portão de equipe, sem bloco PARA e sem registro de delegação/);
  assert.match(t, /<pasta do ambiente>\/AGENTS\.md/);
  assert.match(t, /pergunte/);
  for (const a of M().ambientes) assert.ok(t.includes(`**${a.nome}**: \`${RAIZ_AMBIENTES}/${a.pasta}\` (${a.produtos.map((p) => p.nome).join(", ")})`), a.id);
  for (const s of ATALHOS) assert.ok(t.includes(`\`orquestrador:${s}\``), s);
  assert.doesNotMatch(t, /\{sede\}|\{ambientes\}|\{referencias\}|\{juntar\}/);
});

test("ambientes.gerado.ts: a tabela id, nome e pasta absoluta, na ordem do manifesto, e o Node a importa", async () => {
  const m = M();
  const dir = temp();
  writeFileSync(join(dir, "t.ts"), arquivos()[ARQUIVO_AMBIENTES]);
  const { AMBIENTES } = await import(pathToFileURL(join(dir, "t.ts")).href);
  assert.deepEqual(AMBIENTES, m.ambientes.map((a) => ({ id: a.id, nome: a.nome, pasta: `${m.caminhos.ambientes}/${a.pasta}` })));
});

test("o arquivo gerado no repositório acompanha o manifesto (rode node scripts/gerar.mjs)", () => {
  for (const [rel, t] of Object.entries(Object.fromEntries(montarPlugin(M(), REPO)))) {
    assert.equal(readFileSync(join(REPO, rel), "utf8").replace(/\r\n/g, "\n"), t.replace(/\r\n/g, "\n"), rel);
  }
});

test("catálogo: a entrada orquestrador aponta para ./orquestrador, com versão e descrição do plugin.json dele", () => {
  const cat = JSON.parse(Object.fromEntries(montarPlugin(M(), REPO))["plugin/.claude-plugin/marketplace.json"]);
  const pj = JSON.parse(readFileSync(join(REPO, "plugin", "orquestrador", ".claude-plugin", "plugin.json"), "utf8"));
  const e = cat.plugins.find((p) => p.name === "orquestrador");
  assert.deepEqual(e, { name: "orquestrador", source: "./orquestrador", version: pj.version, description: pj.description });
  assert.equal(pj.name, "orquestrador");
  assert.equal(pj.version, "0.1.0");
});

// Os atalhos têm a própria recusa (atalhos.mjs); esta cobre a skill do Maestro e a tabela dos ambientes.
test("texto proibido na skill do Maestro ou na tabela derruba a montagem", () => {
  for (const [campo, texto] of [["nome", "Loja --allow-all"], ["id", "loja--yolo"]]) {
    const m = M();
    m.ambientes[0][campo] = texto;
    assert.throws(() => montarOrquestrador(m, REPO, {}), /texto proibido/, campo);
  }
});

test("skill maestro: os campos da decisão são os que o portão devolve", () => {
  const { politicas, papeis } = M();
  const linha = skill().split("\n").find((l) => l.startsWith("- A saída é um JSON: "));
  const campos = [...linha.slice(0, linha.indexOf(". ")).matchAll(/`(\w+)`/g)].map((x) => x[1]);
  assert.deepEqual(campos.sort(), Object.keys(decidir({ memLivreGb: 8, papel: papeis[0], uso: { ias: {} } }, politicas)).sort());
});

test("ambientes.mjs onde: dentro, fora e a raiz sozinha", () => {
  const onde = (p) => spawnSync(process.execPath, [join(AQUI, "ambientes.mjs"), "onde", p], { encoding: "utf8" }).stdout.trim();
  assert.equal(onde(`${RAIZ_AMBIENTES}\\Newsroom\\boletim\\rascunhos`), `Ambiente desta sessão: Newsroom (${RAIZ_AMBIENTES}/Newsroom)`);
  assert.equal(onde(RAIZ_AMBIENTES), "Fora de ambiente: sem papéis");
  assert.equal(onde(SEDE_PADRAO), "Fora de ambiente: sem papéis");
});

const REGRAS_DO_MAESTRO = ["isolation: worktree", "checar-git-config", "RESERVA CLAUDE", "registro/travas/",
  "--externo-indisponivel", "esforço base high ou acima", "parar-tudo.mjs", "direito autoral", "Pesquisa paga", "get_usage",
  "registro.mjs anotar", "handoff.schema.json", "Quem fez não aprova o próprio trabalho", "rodadas automáticas de correção"];

test("skill maestro: as regras obrigatórias estão na fonte", () => {
  // As aspas dos caminhos da sede não mudam a regra: a comparação ignora as aspas duplas.
  assert.deepEqual(REGRAS_DO_MAESTRO.filter((r) => !skill().replaceAll('"', "").includes(r)), []);
});

test("skill maestro: o que só o fundador decide, a trava antes de publicar com prova, o botão e a proibição de ~/.claude", () => {
  const t = skill().replaceAll('"', "");
  const fundador = t.slice(t.indexOf("### 5.2 Só o fundador decide"), t.indexOf("## 6."));
  for (const x of [/Abrir ou fechar um produto/, /criar contas e fazer login/, /gasto de dinheiro/, /dado pessoal de cliente/, /apagar sem volta/, /e-mail, convite, mensagem, comentário, resposta e compartilhamento em nome dele/,
    /Nunca, por ninguém: digitar senhas e fazer pagamentos/, /nenhum papel lê nem escreve em `~\/\.claude`/]) assert.match(fundador, x);
  assert.match(t, /Sem membro de trava, nada sai/);
  assert.ok(t.includes(`grave a entrega dele em \`${SEDE_PADRAO}/registro/travas/<AAAA-MM-DD>-<acao>.md\`, com quem aprovou, a data e a referência`));
  for (const verbo of ["parar", "liberar", "estado"]) assert.ok(t.includes(`node ${SEDE_PADRAO}/scripts/parar-tudo.mjs ${verbo}`), verbo);
});

test("skill maestro: a forma da linha PARA de cada IA e o papel de CLI que travou", () => {
  const t = skill();
  for (const x of ["PARA <id>: model=<modelo> effort=<esforco>", "PARA <id>: use --model <modelo> --effort <esforco>", "PARA <id>: use -m <modelo> -e <esforco>",
    "PARA <id>: use o padrão do Copilot", "PARA <id>: use --model <modelo>", "PARA <id>: use o padrão do Muse", "PARA <id>: RESERVA CLAUDE model=<modelo> effort=<esforco>"]) assert.ok(t.includes(x), x);
  assert.match(t, /voltar "travou", você decide: repetir, trocar o modelo ou o esforço, ou mandar à reserva Claude/);
});

test("skill maestro: publicação automática só em ambiente com tipo; sem tipo, só com o ok do fundador", () => {
  const t = skill();
  assert.match(t, /Num ambiente com tipo, o que o guia do tipo libera[^.]*é automático/);
  assert.match(t, /Num ambiente sem tipo, publicar, postar[^.]*só com o ok dele/);
});

// Ambiente sem git (`sem_git` no manifesto; o exemplo não tem nenhum): sem área de trabalho; o código segue pela cópia em
// .copias. Equipe própria: ids que só existem com --ambiente no portão e no registro.
test("skill maestro: ambiente sem git não tem área de trabalho; portão e registro com --ambiente na equipe própria", () => {
  const t = skill();
  assert.deepEqual(M().ambientes.filter((a) => a.sem_git), [], "controle: o exemplo não tem ambiente sem git");
  const sec7 = t.slice(t.indexOf("## 7. Sede"));
  const semGit = sec7.split("\n").find((l) => l.startsWith("- **Ambiente sem git**")) ?? "";
  assert.match(semGit, /`sem_git` no manifesto/);
  assert.match(semGit, /não há área de trabalho \(git worktree\) nem repositório/);
  assert.match(semGit, /\.areas\/<id>` é só a área de escrita dos membros do Antigravity/);
  assert.match(semGit, /checar-git-config` não se aplica/);
  assert.match(semGit, /\.copias/);
  assert.match(semGit, /regras do ambiente/);
  const portao = t.match(/capacidade\.mjs" --papel <id>[^\n]*/)[0];
  assert.match(portao, /\[--ambiente <id do ambiente>\]/);
  const registro = t.match(/registro\.mjs" anotar[^\n]*/)[0];
  assert.match(registro, /\[--ambiente <id do ambiente>\]/);
});

test("skill maestro: código de outra IA onde o AGENTS.md disser; cópias não são temporário", () => {
  const t = skill();
  assert.match(t, /Escrever e revisar código ficam no Claude, salvo onde o `AGENTS\.md` do ambiente der o código e a revisão a papéis de outra IA\./);
  assert.match(t, /As cópias em `\.copias` são o único ponto de volta do código: apagá-las é do fundador\./);
});

test("skill maestro: lista positiva de escrita e reserva pré-decidida no pedido a papel de CLI", () => {
  const t = skill();
  const delegar = t.slice(t.indexOf("### 4.3 Delegar"), t.indexOf("### 4.4"));
  assert.match(delegar, /lista positiva[^\n]*estado\/tmp/);
  assert.match(delegar, /[Nn]unca "não escreva nada"/);
  assert.match(delegar, /--externo-indisponivel/);
  assert.ok(delegar.includes("PARA <id>: se a IA falhar por cota ou crédito, use RESERVA CLAUDE model=<modelo> effort=<esforco>"));
  assert.match(delegar, /proibir a reserva/);
  assert.match(delegar, /voltar com "reserva" por cota ou crédito/);
  assert.match(delegar, /falta de login, de conector ou de configuração[^\n]*não aciona a reserva[^\n]*com o motivo/);
});

test("skill maestro: pesquisa paga só vai à reserva por cota ou crédito; sem conector ou login, o motivo sobe", () => {
  const linha = skill().split("\n").find((l) => l.startsWith("- **Pesquisa paga:**")) ?? "";
  assert.match(linha, /Sem cota ou crédito, o papel do Perplexity volta com "reserva" e vai ao Claude; sem o conector ou o login, volta com o motivo, sem reserva automática/);
});
