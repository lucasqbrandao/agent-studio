// Gancho do plugin orquestrador: a parte pura (hooks/ambiente.ts e a tabela gerada) e o módulo que o Claude Code carrega
// (hooks/register.tsx), que aqui roda numa cópia, com um dublê no lugar de `claude-code`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ambienteDaPasta, normalizarPasta, textoDoOrquestrador } from "../plugin/orquestrador/hooks/ambiente.ts";
import { AMBIENTES } from "../plugin/orquestrador/hooks/ambientes.gerado.ts";
import { CASOS_PASTA, TABELA_TESTE } from "../plugin/orquestrador/hooks/casos-pasta.ts";

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), "..", "plugin", "orquestrador", "hooks");
const newsroom = AMBIENTES.find((a) => a.id === "newsroom");

test("dentro de um ambiente, o texto manda invocar orquestrador:maestro e nomeia o ambiente", () => {
  const t = textoDoOrquestrador(`${newsroom.pasta.replaceAll("/", "\\")}\\boletim`, AMBIENTES);
  assert.match(t, /orquestrador:maestro/);
  assert.ok(t.includes(`Ambiente desta sessão: Newsroom (${newsroom.pasta})`));
  assert.doesNotMatch(t, /Fora de ambiente/);
});

test("fora: a raiz dos ambientes sozinha, um irmão com o mesmo prefixo, a sede e o disco", () => {
  const raiz = newsroom.pasta.replace(/\/Newsroom$/, "");
  for (const cwd of [raiz, `${raiz}/Newsroom2`, "C:/agent-studio/hq", "C:/"]) {
    assert.ok(textoDoOrquestrador(cwd, AMBIENTES).includes("Fora de ambiente: sem papéis"), cwd);
  }
});

test("entrada ruim nunca é erro: fora de ambiente", () => {
  for (const x of [undefined, null, 3, {}, [], "", "boletim", "//servidor/pasta"]) {
    assert.ok(textoDoOrquestrador(x, AMBIENTES).includes("Fora de ambiente: sem papéis"), JSON.stringify(x));
    assert.equal(ambienteDaPasta(x, AMBIENTES), null);
  }
  for (const tabela of [undefined, null, "x", [null, 3, { id: 1 }, { id: "a", nome: "A" }]]) assert.equal(ambienteDaPasta(newsroom.pasta, tabela), null);
});

test("normalizarPasta: barras, forma do MSYS, ponto e ponto-ponto, sem diferenciar maiúsculas", () => {
  assert.equal(normalizarPasta("C:\\A\\B\\"), "c:/a/b");
  assert.equal(normalizarPasta("/c/A/./B/../C"), "c:/a/c");
  assert.equal(normalizarPasta("//?/C:/A"), "c:/a");
  assert.equal(normalizarPasta("relativa/pasta"), null);
});

test("a tabela gerada: todo ambiente tem pasta absoluta e resolve para ele mesmo", () => {
  assert.ok(AMBIENTES.length > 0);
  for (const a of AMBIENTES) {
    assert.match(a.pasta, /^[A-Za-z]:\//);
    assert.equal(ambienteDaPasta(a.pasta, AMBIENTES)?.id, a.id);
  }
});

test("a tabela de casos da resolução por pasta", () => {
  for (const [pasta, esperado] of CASOS_PASTA) assert.equal(ambienteDaPasta(pasta, TABELA_TESTE)?.id ?? null, esperado, JSON.stringify(pasta));
});

test("ambiente dentro de outro: vale o mais fundo, em qualquer ordem da tabela", () => {
  const fora = { id: "fora", nome: "Fora", pasta: "C:/x/Equipes" };
  const dentro = { id: "dentro", nome: "Dentro", pasta: "C:/x/Equipes/Loja" };
  for (const tabela of [[fora, dentro], [dentro, fora]]) {
    assert.equal(ambienteDaPasta("C:/x/Equipes/Loja/src", tabela)?.id, "dentro");
    assert.equal(ambienteDaPasta("C:/x/Equipes/outra", tabela)?.id, "fora");
  }
});

// O pacote `claude-code` só existe dentro do Claude Code, e o Node não importa .tsx. O módulo não tem JSX: uma cópia .mts
// roda. O dublê faz só o que ele usa: um valor por chave em $, com o inicial quando não há nada guardado.
const DUBLE = `export const atom = (chave, inicial) => ({ nome: chave.plugin + "." + chave.key, inicial });
export const read = async ($, a) => ($.estado.has(a.nome) ? $.estado.get(a.nome) : a.inicial);
export const update = async ($, a, mudar) => { $.estado.set(a.nome, mudar(await read($, a))); };`;
async function carregarGancho() {
  const pasta = mkdtempSync(join(tmpdir(), "gancho-"));
  try {
    const copia = join(pasta, "register.mts");
    writeFileSync(copia, readFileSync(join(HOOKS, "register.tsx"), "utf8")
      .replaceAll("'claude-code'", JSON.stringify(`data:text/javascript,${encodeURIComponent(DUBLE)}`))
      .replaceAll("'./ambiente'", JSON.stringify(pathToFileURL(join(HOOKS, "ambiente.ts")).href))
      .replaceAll("'./ambientes.gerado'", JSON.stringify(pathToFileURL(join(HOOKS, "ambientes.gerado.ts")).href)));
    const ganchos = new Map();
    (await import(pathToFileURL(copia).href)).register((evento, ...resto) => ganchos.set(evento, { tratar: resto.pop(), filtro: resto[0] }));
    return ganchos;
  } finally { rmSync(pasta, { recursive: true, force: true }); }
}
const segue = async (e) => e;

test("o gancho guarda a pasta da sessão e diz o ambiente dela em cada pedido, sem tirar o que já havia", async () => {
  const ganchos = await carregarGancho();
  const $ = { estado: new Map() };
  const compor = () => ganchos.get("prompt.compose").tratar($, {}, async () => ({ resto: 1, sections: [{ id: "outra", text: "x" }] }));
  const inicio = { cwd: `${newsroom.pasta}/boletim` };
  assert.equal(await ganchos.get("session.start").tratar($, inicio, segue), inicio);
  const composto = await compor();
  assert.equal(composto.resto, 1);
  assert.deepEqual(composto.sections.map((s) => s.id), ["outra", "orquestrador:ambiente"]);
  assert.match(composto.sections[1].text, /Ambiente desta sessão: Newsroom /);
  // /clear, /resume e /branch zeram o estado: a pasta é gravada de novo.
  const volta = ganchos.get("classic.SessionStart");
  assert.deepEqual(volta.filtro, { source: ["clear", "resume", "fork"] });
  $.estado.clear();
  assert.match((await compor()).sections[1].text, /Fora de ambiente: sem papéis/);
  const retomada = { cwd: AMBIENTES.find((a) => a.id === "webshop").pasta };
  assert.equal(await volta.tratar($, retomada, segue), retomada);
  assert.match((await compor()).sections[1].text, /Ambiente desta sessão: Web Shop /);
});

test("falha dentro do gancho não derruba a sessão: o pedido segue, fora de ambiente", async () => {
  const ganchos = await carregarGancho();
  const $ = { get estado() { throw new Error("sem estado"); } };
  const e = { cwd: newsroom.pasta };
  for (const nome of ["session.start", "classic.SessionStart"]) assert.equal(await ganchos.get(nome).tratar($, e, segue), e, nome);
  const compor = ganchos.get("prompt.compose").tratar;
  assert.match((await compor($, {}, async () => ({}))).sections[0].text, /Fora de ambiente: sem papéis/);
  assert.equal(await compor($, {}, async () => null), null);
});

test("o módulo do gancho usa essas peças, e os arquivos que o plugin declara existem", () => {
  const registro = readFileSync(join(HOOKS, "register.tsx"), "utf8");
  assert.match(registro, /import \{ textoDoOrquestrador \} from '\.\/ambiente'/);
  assert.match(registro, /import \{ AMBIENTES \} from '\.\/ambientes\.gerado'/);
  assert.match(registro, /textoDoOrquestrador\(cwd, AMBIENTES\)/);
  assert.doesNotMatch(registro, /command\.register|tool\.register/);
  const plugin = JSON.parse(readFileSync(join(HOOKS, "..", ".claude-plugin", "plugin.json"), "utf8"));
  assert.ok(existsSync(join(HOOKS, "..", plugin.types)));
  for (const mod of JSON.parse(readFileSync(join(HOOKS, "hooks.json"), "utf8")).modules) assert.ok(existsSync(join(HOOKS, mod)), mod);
});
