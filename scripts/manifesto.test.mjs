import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { carregar, validar, validarComSchema, validarTipos, MODELOS, ESFORCOS, ESFORCO_MAXIMO_MODELO, FORNECEDORES_RESERVA } from "./manifesto.mjs";
import { conferirSchema, validarSchema } from "./handoff.mjs";

const SEDE = join(dirname(fileURLToPath(import.meta.url)), "..");
const EXEMPLO = () => carregar(join(SEDE, "manifesto.json"));
// Todos os papéis do exemplo: o maestro e cada membro de equipe, com o id ambiente/membro.
const TODOS = () => { const m = EXEMPLO(); return [...m.papeis, ...m.ambientes.flatMap((a) => a.equipe.map((p) => ({ ...p, id: `${a.id}/${p.id}` })))]; };
const TIPOS_JSON = () => JSON.parse(readFileSync(join(SEDE, "produtos", "tipos.json"), "utf8"));
const SCHEMA = () => JSON.parse(readFileSync(join(SEDE, "manifesto.schema.json"), "utf8"));
const erroCom = (erros, ...partes) => erros.some((e) => partes.every((x) => e.includes(x)));
const cl = (modelo, esforco) => ({ fornecedor: "claude", modelo, esforco });

function papel(id, extra = {}) {
  return {
    id, nome: id, reports_to: "maestro", fornecedor: "claude", modelo: "sonnet", esforco: "medium", fallback: [],
    skills: [], leitura_mcp: [], delega: false, perfil: `papeis/${id}.md`, ...extra,
  };
}

// Manifesto mínimo válido, com os perfis criados num diretório temporário.
function cenario(papeis) {
  const raiz = mkdtempSync(join(tmpdir(), "studio-"));
  mkdirSync(join(raiz, "papeis"));
  for (const p of papeis) writeFileSync(join(raiz, p.perfil), `# ${p.id}\n`);
  return { m: { schema_version: "2.0", politicas: {}, papeis, produtos: [] }, raiz };
}

const base = () => [
  papel("maestro", { reports_to: null, modelo: "fable", esforco: "high", delega: true }),
  papel("escritor"),
];

const errosDe = (papeis) => { const { m, raiz } = cenario(papeis); return validar(m, raiz); };

function comPoliticas(politicas) {
  const c = cenario(base());
  c.m.politicas = politicas;
  return validar(c.m, c.raiz);
}

test("manifesto mínimo válido não tem erros", () => {
  assert.deepEqual(errosDe(base()), []);
});

test("recusa papel com id fora do formato ou que o Windows reserva: ele vira nome de arquivo", () => {
  for (const id of ["aux", "Escritor", "a b", "../fora", ""]) {
    assert.ok(erroCom(errosDe([...base(), papel(id, { perfil: "papeis/escritor.md" })]), `${id}: id precisa ser minúsculo`), JSON.stringify(id));
  }
});

test("recusa reports_to inexistente citando o papel", () => {
  const ps = base(); ps[1].reports_to = "fantasma";
  assert.ok(erroCom(errosDe(ps), "escritor", "fantasma"));
});

test("recusa ciclo na hierarquia", () => {
  const ps = [...base(), papel("a", { reports_to: "b" }), papel("b", { reports_to: "a" })];
  assert.ok(erroCom(errosDe(ps), "ciclo"));
});

test("exige uma raiz única, e ela é o maestro", () => {
  const ps = base(); ps[1].reports_to = null;
  assert.ok(erroCom(errosDe(ps), "raiz"));
});

test("recusa delega fora dos papéis permitidos", () => {
  const ps = base(); ps[1].delega = true;
  assert.ok(erroCom(errosDe(ps), "escritor", "delega"));
});

test("recusa modelo fora da tabela do fornecedor", () => {
  const ps = base(); ps[1].fornecedor = "codex"; ps[1].modelo = "sonnet";
  assert.ok(erroCom(errosDe(ps), "escritor", "modelo"));
});

test("recusa esforço fora da lista do fornecedor", () => {
  const ps = base(); ps[1].esforco = "ultra";
  assert.ok(erroCom(errosDe(ps), "escritor", "esforco"));
});

test("recusa qualquer chave de modo rápido, em qualquer nível", () => {
  for (const chave of ["fast", "fastMode", "service_tier"]) {
    const ps = base(); ps[1].extras = { [chave]: true };
    assert.ok(erroCom(errosDe(ps), chave), chave);
  }
});

test("recusa perfil inexistente", () => {
  const { m, raiz } = cenario(base());
  m.papeis[1] = { ...m.papeis[1], perfil: "papeis/nao-existe.md" };
  assert.ok(erroCom(validar(m, raiz), "nao-existe"));
});

test("recusa perfil que não é um arquivo .md dentro de papeis/", () => {
  const { m, raiz } = cenario(base());
  mkdirSync(join(raiz, "papeis", "pasta.md"));
  writeFileSync(join(raiz, "fora.md"), "# fora\n");
  writeFileSync(join(raiz, "papeis", "escritor.txt"), "x\n");
  for (const perfil of ["papeis/../fora.md", "fora.md", "papeis/pasta.md", "papeis", "papeis/escritor.txt", "papeis/./escritor.md", "", null]) {
    m.papeis[1] = { ...m.papeis[1], perfil };
    assert.ok(erroCom(validar(m, raiz), "escritor: perfil"), JSON.stringify(perfil));
  }
});

test("recusa ids repetidos", () => {
  assert.ok(erroCom(errosDe([...base(), papel("escritor")]), "repetido"));
});

test("papel externo exige fallback terminando em Claude válido; papel Claude só tem reserva Claude", () => {
  const semFallback = base(); semFallback[1] = { ...semFallback[1], fornecedor: "codex", modelo: "gpt-6-luna", esforco: "high" };
  assert.ok(erroCom(errosDe(semFallback), "escritor", "fallback"));

  // Um erro por vez: cada regra acusa sozinha.
  const comReserva = (reserva) => { const ps = base(); ps[1] = { ...semFallback[1], fallback: [reserva] }; return errosDe(ps); };
  assert.deepEqual(comReserva(cl("sonnet", "high")), []);
  assert.deepEqual(comReserva(cl("gpt-6.1-sol", "high")), ["escritor: fallback[0] com modelo fora da tabela de claude (gpt-6.1-sol)"]);
  assert.deepEqual(comReserva(cl("sonnet", "ultra")), ["escritor: fallback[0] com esforco fora da lista de claude (ultra)"]);

  const claudeComReservaExterna = base(); claudeComReservaExterna[1].fallback = [{ fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high" }];
  assert.ok(erroCom(errosDe(claudeComReservaExterna), "escritor", "fallback"));

  assert.deepEqual(errosDe(base()), []);
});

test("o exemplo tem um só papel global, o maestro, e os retirados são só histórico", () => {
  const m = EXEMPLO();
  assert.deepEqual(validar(m, SEDE), []);
  assert.deepEqual(m.papeis.map((p) => [p.id, p.fornecedor, p.modelo, p.esforco, p.fallback, p.delega]), [["maestro", "claude", "opus", "high", [], true]]);
  assert.deepEqual(m.papeis_retirados.map((p) => p.id), ["editor-de-impressos", "diagramador"]);
});

test("papeis_retirados: só quatro campos, sem id em uso nem repetido, e o chefe existe", () => {
  const item = (id, extra = {}) => ({ id, nome: id, reports_to: "maestro", fornecedor: "claude", ...extra });
  const erros = (lista) => { const { m, raiz } = cenario(base()); m.papeis_retirados = lista; return validar(m, raiz); };
  assert.deepEqual(erros([item("antigo"), item("aprendiz", { reports_to: "antigo" }), item("solto", { reports_to: null })]), []);
  for (const [lista, trecho] of [[[item("x", { delega: true })], "os campos"], [[{ id: "x" }], "os campos"], [[item("escritor")], "em uso"],
    [[item("x"), item("x")], "repetido"], [[item("x", { reports_to: "fantasma" })], "fantasma"], ["x", "precisa ser uma lista"]]) {
    assert.ok(erroCom(erros(lista), "papeis_retirados", trecho), trecho);
  }
});

test("papeis_retirados: formato dos campos, sem ciclo, e a tabela é opcional", () => {
  const bom = { id: "velho", nome: "Velho", reports_to: "maestro", fornecedor: "claude" };
  const erros = (lista) => { const { m, raiz } = cenario(base()); m.papeis_retirados = lista; return validar(m, raiz).filter((e) => e.startsWith("papeis_retirados")); };
  assert.deepEqual(erros([bom, { ...bom, id: "outro", reports_to: "velho" }, { ...bom, id: "topo", reports_to: null }]), []);
  const ruins = [["id", ""], ["id", "a/b"], ["id", "a,b"], ["id", 7], ["nome", ""], ["nome", 1], ["reports_to", 3],
    ["reports_to", ""], ["reports_to", "a/b"], ["fornecedor", ""], ["fornecedor", "outra"]];
  for (const [campo, valor] of ruins) assert.ok(erroCom(erros([{ ...bom, [campo]: valor }]), `${campo} inválido`), `${campo}=${JSON.stringify(valor)}`);
  assert.ok(erroCom(erros([{ ...bom, reports_to: "velho" }]), "ciclo"));
  assert.ok(erroCom(erros([{ ...bom, id: "a", reports_to: "b" }, { ...bom, id: "b", reports_to: "a" }]), "ciclo"));
  assert.ok(erros([null]).length);
  for (const lista of [undefined, []]) {
    const m = EXEMPLO(); m.papeis_retirados = lista;
    assert.deepEqual(validar(m, SEDE), [], JSON.stringify(lista));
  }
});

test("o exemplo traz a régua de cotas", () => {
  const { politicas } = EXEMPLO();
  assert.equal(politicas.memoria_minima_gb, 1.5);
  assert.deepEqual(politicas.faixas_esforco, [0.6, 0.8]);
  assert.equal(politicas.parada_claude, 0.9);
  assert.deepEqual(politicas.troca_ia_externa, { antigravity: 0.95, codex: 0.95 });
});

test("politicas.troca_ia_externa: o validador acusa valor e chave ruins", () => {
  assert.deepEqual(comPoliticas({ troca_ia_externa: { antigravity: 0.95, codex: 1 } }), []);
  for (const ruim of [{ antigravity: 0 }, { antigravity: 1.5 }, { antigravity: "0.95" }, { claude: 0.95 }, { nada: 0.95 }, 0.95, null, [0.95]]) {
    assert.ok(erroCom(comPoliticas({ troca_ia_externa: ruim }), "troca_ia_externa"), JSON.stringify(ruim));
  }
});

test("faixas_esforco precisa de duas frações crescentes entre 0 e 1", () => {
  assert.deepEqual(comPoliticas({ faixas_esforco: [0.6, 0.8] }), []);
  for (const ruim of [[0.8, 0.6], [0.6], [0.5, 0.75, 0.9], [0.6, 1.2]]) {
    assert.ok(erroCom(comPoliticas({ faixas_esforco: ruim }), "faixas_esforco"), JSON.stringify(ruim));
  }
});

test("parada_claude precisa ser uma fração", () => {
  assert.deepEqual(comPoliticas({ parada_claude: 0.9 }), []);
  for (const ruim of [0, 1.5, "0.9"]) assert.ok(erroCom(comPoliticas({ parada_claude: ruim }), "parada_claude"), String(ruim));
});

test("aceita papel antigravity em gemini-4-neon", () => {
  const ps = base();
  ps[1] = { ...ps[1], fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high", fallback: [cl("sonnet", "medium")] };
  assert.deepEqual(errosDe(ps), []);
});

test("recusa gpt-oss e claude 4.6 no antigravity", () => {
  for (const modelo of ["gpt-oss-120b-medium", "claude-opus-4-6-high", "gemini-4-argon-high", "gemini-3.8-flash-high"]) {
    const ps = base();
    ps[1] = { ...ps[1], fornecedor: "antigravity", modelo, esforco: "high", fallback: [cl("sonnet", "medium")] };
    assert.ok(erroCom(errosDe(ps), "modelo fora da tabela"), modelo);
  }
});

test("modelos do Antigravity e do Copilot são a lista fechada, e o Carbon só aceita até high", () => {
  assert.deepEqual(MODELOS.antigravity, ["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen"]);
  assert.deepEqual(MODELOS.copilot, ["auto"]);
  const doAgy = TODOS().filter((p) => p.fornecedor === "antigravity");
  assert.ok(doAgy.length);
  for (const p of doAgy) assert.ok(MODELOS.antigravity.includes(p.modelo), `${p.id}: ${p.modelo}`);
  const ps = [...base(), papel("estrategia", { fornecedor: "antigravity", modelo: "gemini-4-carbon", esforco: "xhigh", fallback: [cl("sonnet", "high")] })];
  assert.ok(erroCom(errosDe(ps), "estrategia", "máximo"));
});

test("papel copilot exige perfil_copilot e esforço nulo", () => {
  const copilot = (extra) => papel("porteiro", { fornecedor: "copilot", modelo: "auto", esforco: null, perfil_copilot: "balance", fallback: [cl("haiku", "low")], ...extra });
  assert.deepEqual(errosDe([...base(), copilot({})]), []);
  assert.ok(erroCom(errosDe([...base(), copilot({ perfil_copilot: undefined })]), "porteiro", "perfil_copilot"));
  assert.ok(erroCom(errosDe([...base(), copilot({ esforco: "high" })]), "porteiro", "esforco"));
});

test("papel de outra IA cai direto no Claude, só ele na reserva", () => {
  assert.deepEqual(FORNECEDORES_RESERVA, ["claude"]);
  const msg = "externo: reserva de papel de outra IA é só o Claude";
  for (const [fornecedor, modelo, esforco, perfil_copilot] of [["copilot", "auto", null, "balance"], ["codex", "gpt-6-luna", "high", undefined]]) {
    const ps = (fallback) => [...base(), papel("externo", { fornecedor, modelo, esforco, perfil_copilot, fallback })];
    assert.ok(errosDe(ps([{ fornecedor: "antigravity", modelo: "gemini-4-hydrogen", esforco: "medium" }, cl("haiku", "low")])).includes(msg), fornecedor);
    assert.ok(errosDe(ps([cl("haiku", "low"), cl("sonnet", "medium")])).includes(msg), fornecedor);
    assert.deepEqual(errosDe(ps([cl("sonnet", "medium")])), [], fornecedor);
  }
});

test("cada papel tem skills e leitura_mcp (podem ser vazios)", () => {
  for (const p of TODOS()) {
    assert.ok(Array.isArray(p.skills) && p.skills.every((x) => typeof x === "string"), `${p.id}: skills`);
    assert.ok(Array.isArray(p.leitura_mcp) && p.leitura_mcp.every((x) => /^mcp__[^_].*__/.test(x)), `${p.id}: leitura_mcp`);
  }
  const erros = errosDe([...base(), papel("sem-campos", { skills: undefined, leitura_mcp: "x" })]);
  assert.ok(erroCom(erros, "sem-campos", "skills"));
  assert.ok(erroCom(erros, "sem-campos", "leitura_mcp"));
});

test("leitura_mcp só traz ferramentas de leitura", () => {
  const escrita = /__(apply_migration|execute_sql|deploy|create_|delete_|update_|merge_|reset_|rebase_|pause_|restore_|send_|use_figma|write_)/;
  for (const p of TODOS()) for (const t of p.leitura_mcp) assert.doesNotMatch(t, escrita, `${p.id}: ${t}`);
});

test("no exemplo, nenhum papel do agy tem workspace-gmail e nenhum usa Fable", () => {
  assert.deepEqual(TODOS().filter((p) => p.fornecedor === "antigravity" && (p.mcps ?? []).includes("workspace-gmail")).map((p) => p.id), []);
  assert.deepEqual(TODOS().filter((p) => p.modelo === "fable").map((p) => p.id), []);
});

// MCPs: catálogo na raiz do manifesto, lista por papel.
function cenarioMcp(papeis) {
  const c = cenario(papeis);
  c.m.mcps = {
    "workspace-gmail": { tipo: "oficial", plugin_agy: "gmail", fora_do_agy: true },
    "workspace-drive": { tipo: "oficial", plugin_agy: "gdrive" },
    navegador: { tipo: "nao_oficial" },
  };
  return c;
}
const errosMcp = (papeis, mudar = () => {}) => { const c = cenarioMcp(papeis); mudar(c.m); return validar(c.m, c.raiz); };
const agy = (id, extra = {}) => papel(id, { fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high", fallback: [cl("sonnet", "medium")], ...extra });

test("aceita papel com MCPs do catálogo", () => {
  assert.deepEqual(errosMcp([...base(), papel("contas", { mcps: ["workspace-gmail", "navegador"] }), agy("agenda", { mcps: ["workspace-drive"] })]), []);
});

test("recusa papel com MCP fora do catálogo", () => {
  assert.ok(erroCom(errosMcp([...base(), papel("contas", { mcps: ["fantasma"] })]), "contas", "fantasma"));
});

test("MCP marcado fora_do_agy não entra em papel do Antigravity", () => {
  assert.ok(erroCom(errosMcp([...base(), agy("agenda", { mcps: ["workspace-gmail"] })]), "agenda", "workspace-gmail fica fora dos papéis do Antigravity"));
  assert.ok(erroCom(errosMcp(base(), (m) => { m.mcps["workspace-gmail"].fora_do_agy = "sim"; }), "workspace-gmail", "fora_do_agy só aceita true"));
});

test("o catálogo recusa tipo e plugin_agy mal formados", () => {
  assert.ok(erroCom(errosMcp(base(), (m) => { m.mcps.navegador.tipo = "parecido"; }), "navegador", "tipo"));
  assert.ok(erroCom(errosMcp(base(), (m) => { m.mcps["workspace-drive"].plugin_agy = "Google Drive"; }), "workspace-drive", "plugin_agy"));
});

test("o exemplo traz o catálogo de MCPs, sem Gmail em papel nenhum, e a referência do Antigravity cobre os quatro apps do atalho", () => {
  const m = EXEMPLO();
  assert.deepEqual(Object.keys(m.mcps).sort(), ["context7", "playwright", "workspace-calendar", "workspace-docs", "workspace-drive", "workspace-gmail", "workspace-sheets"]);
  assert.deepEqual(m.politicas.referencias_ia.antigravity.mcps.map((n) => m.mcps[n].plugin_agy), ["gdrive", "gdocs", "gsheets", "gcalendar"]);
  for (const p of TODOS()) assert.ok(!(p.mcps ?? []).includes("workspace-gmail"), p.id);
});

test("a tabela do Codex é a lista fechada de modelos, com teto de esforço nos modelos pequenos", () => {
  assert.deepEqual(MODELOS.codex, ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra", "gpt-6-sol", "gpt-6-luna", "gpt-5.6-luna"]);
  assert.ok(!MODELOS.codex.includes("gpt-5.6-terra"));
  assert.equal(ESFORCO_MAXIMO_MODELO["gpt-6-luna"], "max");
  assert.equal(ESFORCO_MAXIMO_MODELO["gpt-5.6-luna"], "max");
});

test("papel de Codex: modelo do catálogo aceito; teto de esforço vale para o papel principal", () => {
  const codex = (modelo, esforco) => {
    const ps = base(); ps[1] = { ...ps[1], fornecedor: "codex", modelo, esforco, fallback: [cl("opus", "high")] };
    return errosDe(ps);
  };
  assert.deepEqual(codex("gpt-6.2-sol", "high"), []);
  assert.deepEqual(codex("gpt-6.2-sol", "ultra"), []);
  assert.deepEqual(codex("gpt-6-luna", "max"), []);
  assert.ok(codex("gpt-6-luna", "ultra").includes("escritor: esforco acima do máximo de gpt-6-luna (max)"));
  assert.ok(erroCom(codex("gpt-5.6-luna", "ultra"), "esforco acima do máximo de gpt-5.6-luna"));
  assert.ok(erroCom(codex("gpt-5.6-terra", "high"), "modelo fora da tabela de codex"));
});

test("Perplexity e Muse são fornecedores: modelos do conector e sem esforço", () => {
  assert.deepEqual(MODELOS.perplexity, ["research-pro", "research-deep"]);
  assert.deepEqual(ESFORCOS.perplexity, [null]);
  assert.deepEqual(MODELOS.muse, ["muse"]);
  assert.deepEqual(ESFORCOS.muse, [null]);
  const pesquisa = (modelo, esforco) => errosDe([...base(), papel("pesquisa", { fornecedor: "perplexity", modelo, esforco, fallback: [cl("sonnet", "medium")] })]);
  assert.deepEqual(pesquisa("research-deep", null), []);
  const erros = pesquisa("sonar", "high");
  assert.ok(erroCom(erros, "modelo fora da tabela de perplexity"));
  assert.ok(erroCom(erros, "esforco fora da lista de perplexity"));
});

test("nenhum papel tem em skills, mcps ou leitura_mcp uma IA de outro fornecedor", () => {
  const comConectores = (extra) => {
    const c = cenario([...base(), papel("avulso", extra)]);
    c.m.politicas = { conectores: { perplexity: { servidor_mcp: "research-connector" }, muse: { comando: "social-queue" } } };
    return validar(c.m, c.raiz).filter((e) => e.startsWith("avulso:") && /Toda IA é um papel|cobra por uso/.test(e));
  };
  const casos = [
    [{ mcps: ["perplexity"] }, /perplexity/],
    [{ leitura_mcp: ["mcp__research-connector__search"] }, /perplexity/],
    [{ leitura_mcp: ["mcp__muse__send"] }, /muse/],
    [{ leitura_mcp: ["mcp__social-queue__send"] }, /muse/],
    [{ mcps: ["codex"] }, /codex/],
    [{ skills: ["orquestrador:codex"] }, /skills com a IA codex/],
    [{ skills: ["superpowers:writing-plans", "orquestrador:github-copilot"] }, /skills com a IA copilot/],
    [{ fornecedor: "perplexity", modelo: "research-pro", esforco: null, fallback: [cl("sonnet", "medium")], leitura_mcp: ["mcp__perplexity__perplexity_ask"] }, /cobra por uso/],
  ];
  for (const [extra, termo] of casos) assert.ok(comConectores(extra).some((e) => termo.test(e)), JSON.stringify(extra));
  assert.deepEqual(comConectores({ skills: ["superpowers:writing-plans"] }), []);
  // O conector configurado vale no papel do próprio Perplexity.
  assert.deepEqual(comConectores({ fornecedor: "perplexity", modelo: "research-pro", esforco: null, fallback: [cl("sonnet", "medium")], leitura_mcp: ["mcp__research-connector__search"] }), []);
});

test("ferramenta MCP que leva a outra IA é recusada para qualquer fornecedor do manifesto, e liberada só ao próprio", () => {
  const perfil = {
    claude: { fornecedor: "claude", modelo: "sonnet", esforco: "medium", fallback: [] },
    codex: { fornecedor: "codex", modelo: "gpt-6.2-sol", esforco: "medium", fallback: [cl("sonnet", "medium")] },
    antigravity: { fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "medium", fallback: [cl("sonnet", "medium")] },
    copilot: { fornecedor: "copilot", modelo: "auto", esforco: null, perfil_copilot: "balance", fallback: [cl("sonnet", "medium")] },
  };
  const ferramenta = { codex: "mcp__codex__codex", copilot: "mcp__copilot__ask", antigravity: "mcp__agy__run", claude: "mcp__claude-code__Task" };
  const recusas = (fornecedor, x) => {
    const c = cenario([...base(), papel("avulso", { ...perfil[fornecedor], leitura_mcp: [x] })]);
    c.m.politicas = { conectores: { perplexity: { servidor_mcp: "research-connector" }, muse: { comando: "social-queue" } } };
    return validar(c.m, c.raiz).filter((e) => e.startsWith("avulso:") && e.includes("Toda IA é um papel"));
  };
  for (const [ia, x] of Object.entries(ferramenta)) {
    for (const fornecedor of Object.keys(perfil)) {
      const erros = recusas(fornecedor, x);
      if (fornecedor === ia) assert.deepEqual(erros, [], `${fornecedor} com ${x}`);
      else assert.ok(erros.some((e) => e.includes(`com a IA ${ia}`)), `${fornecedor} com ${x}: ${erros}`);
    }
  }
  for (const x of ["mcp__openai__chat", "mcp__github__assign_copilot_to_issue", "mcp__gemini__generate"]) assert.ok(recusas("claude", x).length, x);
  // Conectores do claude.ai e a extensão do navegador não são outra IA.
  for (const x of ["mcp__claude_ai_Google_Drive__search_files", "mcp__claude-in-chrome__navigate", "mcp__Claude_Browser__navigate"]) assert.deepEqual(recusas("codex", x), [], x);
});

test("validar com o schema recusa campo com nome errado, que sozinho passaria pelas regras", () => {
  const m = EXEMPLO();
  const redacao = m.ambientes.find((a) => a.pastas_so_claude);
  redacao.pasta_so_claude = redacao.pastas_so_claude;
  delete redacao.pastas_so_claude;
  delete redacao.trava_leitura_codex;
  assert.deepEqual(validar(m, SEDE), []);
  const erros = validarComSchema(m, SEDE);
  assert.ok(erros.some((e) => e.startsWith("manifesto.schema.json:") && e.includes("pasta_so_claude")), JSON.stringify(erros));
  assert.deepEqual(validarComSchema(EXEMPLO(), SEDE), []);
});

test("no exemplo, nenhuma IA aparece como ferramenta de nenhum papel", () => {
  const ia = /perplexity|research-connector|\bmuse\b|social-queue|\bcodex\b|\bagy\b|antigravity|gemini|copilot/i;
  for (const p of TODOS()) for (const x of [...p.skills, ...(p.mcps ?? []), ...p.leitura_mcp]) assert.doesNotMatch(x, ia, `${p.id}: ${x}`);
});

test("o exemplo cobre os seis fornecedores, com líder, revisor só leitura, papel parado e reservas", () => {
  const todos = TODOS();
  assert.deepEqual([...new Set(todos.map((p) => p.fornecedor))].sort(), ["antigravity", "claude", "codex", "copilot", "muse", "perplexity"]);
  assert.ok(todos.some((p) => p.delega === true && p.id.includes("/")));
  assert.ok(todos.some((p) => p.so_leitura === true));
  assert.ok(todos.some((p) => p.parado !== undefined));
  assert.ok(todos.filter((p) => p.fornecedor !== "claude").every((p) => p.fallback.length === 1 && p.fallback[0].fornecedor === "claude"));
  assert.deepEqual(todos.filter((p) => p.fornecedor === "muse").map((p) => p.id), ["newsroom/redes-sociais"]);
  assert.deepEqual(todos.filter((p) => p.fornecedor === "perplexity").map((p) => p.id), ["newsroom/reporter-de-pesquisa"]);
  for (const x of todos) if (x.fornecedor === "claude") assert.ok(!(x.mcps ?? []).some((n) => n.startsWith("workspace-")), x.id);
});

// Tipos de produto: produtos/tipos.json.
test("tipos: o arquivo do exemplo é válido, traz os 3 tipos na ordem e não lista papéis", () => {
  const tj = TIPOS_JSON();
  assert.deepEqual(validarTipos(tj, EXEMPLO(), SEDE), []);
  assert.deepEqual(tj.tipos.map((t) => t.id), ["publicacao", "loja-virtual", "ferramenta-interna"]);
  for (const t of tj.tipos) {
    for (const campo of ["papeis", "condicionais", "peso"]) assert.equal(t[campo], undefined, `${t.id}: ${campo}`);
    for (const e of t.etapas) assert.equal(e.dono, undefined, `${t.id}: ${e.nome}`);
  }
  assert.deepEqual(tj.tipos.map((t) => (t.modos ?? []).map((x) => x.id)), [["assinaturas", "patrocinios"], [], []]);
});

test("tipos: recusas do validador", () => {
  const m = EXEMPLO();
  const mexe = (f) => { const tj = TIPOS_JSON(); f(tj); return validarTipos(tj, m, SEDE); };
  assert.ok(erroCom(mexe((tj) => { tj.tipos[0].id = "outro"; }), "boletim", "publicacao"));
  assert.ok(erroCom(mexe((tj) => { tj.tipos[0].id = "Publicação"; }), "id precisa ser minúsculo"));
  assert.ok(erroCom(mexe((tj) => { tj.tipos.push(tj.tipos[0]); }), "publicacao", "id repetido"));
  for (const campo of ["nome", "o_que", "tecnologia"]) assert.ok(erroCom(mexe((tj) => { tj.tipos[1][campo] = " "; }), "loja-virtual", `${campo} vazio`), campo);
  assert.ok(erroCom(mexe((tj) => { tj.tipos[1].etapas = []; }), "loja-virtual", "etapas"));
  assert.ok(erroCom(mexe((tj) => { tj.tipos[1].so_o_fundador = []; }), "loja-virtual", "so_o_fundador"));
  assert.ok(erroCom(mexe((tj) => { delete tj.tipos[0].modos[0].etapas_extras; }), "publicacao", "modo"));
  assert.ok(erroCom(mexe((tj) => { tj.tipos[0].modos[1].id = "assinaturas"; }), "publicacao", "modo"));
  assert.ok(erroCom(validarTipos({ tipos: [] }, m, SEDE), "tipos precisa ser uma lista não vazia"));
});

test("tipos: cada etapa, modo e item de so_o_fundador precisa do texto que vai ao guia", () => {
  const m = EXEMPLO();
  const mexe = (f) => { const tj = TIPOS_JSON(); f(tj.tipos[0]); return validarTipos(tj, m, SEDE); };
  assert.deepEqual(mexe(() => {}), []);
  const casos = [
    [(t) => { delete t.etapas[1].nome; }, "etapa 2"],
    [(t) => { t.etapas[1].entrega = " "; }, "etapa 2"],
    [(t) => { t.etapas[1].parada = ""; }, "etapa 2"],
    [(t) => { t.etapas[1] = null; }, "etapa 2"],
    [(t) => { t.etapas = "Pauta"; }, "etapas"],
    [(t) => { t.so_o_fundador[0] = ""; }, "so_o_fundador"],
    [(t) => { t.so_o_fundador = "Preço"; }, "so_o_fundador"],
    [(t) => { delete t.modos[0].nome; }, "modo"],
    [(t) => { t.modos[0].etapas_extras = [7]; }, "modo"],
    [(t) => { t.modos = {}; }, "modo"],
  ];
  for (const [mudar, parte] of casos) assert.ok(erroCom(mexe(mudar), "tipo publicacao", parte), String(mudar));
});

test("tipos: recusas nos produtos do manifesto e nas fichas", () => {
  const tj = TIPOS_JSON();
  const comProduto = (f, id = "loja") => { const m = EXEMPLO(); f(m.produtos.find((p) => p.id === id)); return validarTipos(tj, m, SEDE); };
  assert.ok(erroCom(comProduto((p) => delete p.tipo), "loja", "sem tipo"));
  // A sede é um produto como os outros: a equipe que a mantém segue o guia do tipo dela.
  assert.ok(erroCom(comProduto((p) => delete p.tipo, "hq"), "hq", "sem tipo"));
  assert.ok(erroCom(comProduto((p) => { p.tipo = "blog"; }), "loja", "blog"));
  assert.ok(erroCom(comProduto((p) => { p.modo = "assinaturas"; }), "loja", "modo"));
  assert.ok(erroCom(comProduto((p) => { p.tipo = "ferramenta-interna"; }), "loja", "Tipo:"));
  const raiz = mkdtempSync(join(tmpdir(), "tipos-"));
  mkdirSync(join(raiz, "produtos"));
  writeFileSync(join(raiz, "produtos", "loja.md"), "# Loja\n\n- **Id:** `loja`\n");
  assert.ok(erroCom(validarTipos(tj, EXEMPLO(), raiz), "loja", "Tipo:"));
});

test("validar inclui a validação dos tipos quando produtos/tipos.json existe", () => {
  const m = EXEMPLO();
  delete m.produtos.find((p) => p.id === "loja").tipo;
  assert.ok(erroCom(validar(m, SEDE), "loja", "tipo"));
});

test("produto de um tipo com modos exige modo no manifesto e a linha Modo na ficha", () => {
  const tj = TIPOS_JSON();
  const raiz = mkdtempSync(join(tmpdir(), "modo-"));
  mkdirSync(join(raiz, "produtos"));
  const m = EXEMPLO();
  m.produtos = [{ id: "revista", nome: "Revista", tipo: "publicacao" }];
  writeFileSync(join(raiz, "produtos", "revista.md"), "# Revista\n\n- **Tipo:** publicacao\n");
  assert.ok(erroCom(validarTipos(tj, m, raiz), "revista", "exige modo"));
  m.produtos[0].modo = "patrocinios";
  assert.ok(erroCom(validarTipos(tj, m, raiz), "revista", "Modo:"));
  writeFileSync(join(raiz, "produtos", "revista.md"), "# Revista\n\n- **Tipo:** publicacao\n- **Modo:** patrocinios\n");
  assert.deepEqual(validarTipos(tj, m, raiz), []);
});

test("referencias_ia: obrigatória e completa, com os mcps do Antigravity", () => {
  const erros = (mudar) => { const m = EXEMPLO(); mudar(m.politicas); return validar(m, SEDE).filter((e) => e.includes("referencias_ia")); };
  assert.deepEqual(erros(() => {}), []);
  assert.deepEqual(erros((p) => { delete p.referencias_ia; }), ["politicas.referencias_ia precisa ser um objeto"]);
  assert.deepEqual(erros((p) => { delete p.referencias_ia.muse; }), ["politicas.referencias_ia: falta muse"]);
  for (const mcps of [undefined, [], ["context7"]]) {
    const e = erros((p) => { p.referencias_ia.antigravity.mcps = mcps; });
    assert.ok(erroCom(e, "referencias_ia.antigravity: mcps"), JSON.stringify(mcps));
  }
  // Manifesto de teste sem ambientes segue podendo ficar sem ela.
  assert.deepEqual(errosDe(base()), []);
});

test("conectores: obrigatórios com ambientes, com nomes válidos e nunca o conector cobrado por uso", () => {
  const erros = (mudar) => { const m = EXEMPLO(); mudar(m.politicas); return validar(m, SEDE).filter((e) => e.includes("conector")); };
  assert.deepEqual(erros(() => {}), []);
  assert.deepEqual(erros((p) => { delete p.conectores; }), ["politicas.conectores precisa ser um objeto com perplexity e muse"]);
  assert.ok(erroCom(erros((p) => { p.conectores.perplexity.servidor_mcp = "perplexity"; }), "cobra por uso"));
  assert.ok(erroCom(erros((p) => { p.conectores.perplexity.servidor_mcp = "Meu Conector"; }), "servidor_mcp"));
  assert.ok(erroCom(erros((p) => { delete p.conectores.muse.comando; }), "muse.comando"));
  assert.ok(erroCom(erros((p) => { p.conectores.outro = {}; }), "conector desconhecido (outro)"));
});

// manifesto.schema.json: o formato; o validador pequeno de handoff.mjs confere o schema sem dependência externa.
test("o exemplo passa no manifesto.schema.json", () => {
  const schema = SCHEMA();
  conferirSchema(schema);
  assert.deepEqual(validarSchema(EXEMPLO(), schema), []);
});

test("manifesto.schema.json recusa exemplos quebrados", () => {
  const casos = [
    ["sem caminhos", (m) => { delete m.caminhos; }, /^caminhos: campo obrigatório ausente/],
    ["campo escrito errado no ambiente", (m) => { m.ambientes[0].pasta_so_claude = ["x"]; }, /pasta_so_claude: campo fora do esquema/],
    ["campo desconhecido num membro", (m) => { m.ambientes[1].equipe[0].apelido = "x"; }, /apelido: campo fora do esquema/],
    ["reserva fora do Claude", (m) => { m.ambientes[0].equipe[1].fallback[0].fornecedor = "codex"; }, /fallback\[0\]\.fornecedor: esperado "claude"/],
    ["duas reservas", (m) => { const p = m.ambientes[0].equipe[1]; p.fallback.push({ ...p.fallback[0] }); }, /fallback: mais itens que o máximo/],
    ["fornecedor desconhecido", (m) => { m.ambientes[0].equipe[0].fornecedor = "cursor"; }, /fornecedor: valor "cursor" fora da lista/],
    ["esforço desconhecido", (m) => { m.papeis[0].esforco = "turbo"; }, /esforco: valor "turbo" fora da lista/],
    ["id de ambiente com maiúscula", (m) => { m.ambientes[0].id = "Newsroom"; }, /ambientes\[0\]\.id: .*não segue o padrão/],
    ["equipe vazia", (m) => { m.ambientes[2].equipe = []; }, /equipe: menos itens que o mínimo/],
    ["administra falso", (m) => { m.ambientes[1].administra = false; }, /administra: esperado true/],
    ["conector sem nome", (m) => { delete m.politicas.conectores.perplexity.servidor_mcp; }, /servidor_mcp: campo obrigatório ausente/],
    ["caminho relativo", (m) => { m.caminhos.sede = "hq"; }, /caminhos\.sede: .*não segue o padrão/],
    // Campo que nenhum gerador lê não entra no formato: quem o escrevesse acharia que ele protege algo.
    ["campo sem efeito num papel", (m) => { m.papeis[0].ferramentas = ["Bash(rm:*)"]; }, /ferramentas: campo fora do esquema/],
    ["campo sem efeito num MCP", (m) => { m.mcps.context7.bloquear = ["mcp__context7__x"]; }, /bloquear: campo fora do esquema/],
  ];
  assert.ok(casos.length >= 3);
  for (const [nome, mudar, esperado] of casos) {
    const m = EXEMPLO();
    mudar(m);
    const erros = validarSchema(m, SCHEMA());
    assert.ok(erros.some((e) => esperado.test(e)), `${nome}: ${JSON.stringify(erros)}`);
  }
});

const cli = (...args) => spawnSync(process.execPath, [join(SEDE, "scripts", "manifesto.mjs"), ...args], { encoding: "utf8" });

test("node scripts/manifesto.mjs validar sai com 0 no exemplo", () => {
  const r = cli("validar");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "manifesto válido");
});

test("node scripts/manifesto.mjs sem o comando, ou com ele errado, sai com 2 e o uso, nunca com 0", () => {
  for (const args of [[], ["valida"], ["--validar"], ["validar", "outro.json"]]) {
    const r = cli(...args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stdout}`);
    assert.match(r.stderr, /^uso: node scripts\/manifesto\.mjs validar/, args.join(" "));
    assert.equal(r.stdout, "", args.join(" "));
  }
});
