import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decidir, esforcoNaFaixa, mediana, medirMemoria, fonteMemoria, usoDasFlags, referenciaDaIA } from "./capacidade.mjs";
import { MODELOS } from "./manifesto.mjs";
import { papelNoAmbiente } from "./papeis-ambiente.mjs";

const politicas = { memoria_minima_gb: 1.5, faixas_esforco: [0.6, 0.8], parada_claude: 0.9 };

// Papéis de teste, sintéticos: modelo sem esforço embutido e fallback em lista.
const PAPEIS = {
  alto: { id: "alto", fornecedor: "claude", modelo: "opus", esforco: "high", fallback: [] },
  maestro: { id: "maestro", fornecedor: "claude", modelo: "opus", esforco: "high", fallback: [] },
  critico: { id: "critico", fornecedor: "claude", modelo: "fable", esforco: "high", fallback: [{ fornecedor: "claude", modelo: "opus", esforco: "high" }] },
  interface: { id: "interface", fornecedor: "claude", modelo: "sonnet", esforco: "medium", fallback: [] },
  xhigh: { id: "xhigh", fornecedor: "claude", modelo: "opus", esforco: "xhigh", fallback: [] },
  max: { id: "max", fornecedor: "claude", modelo: "opus", esforco: "max", fallback: [] },
  estrategia: { id: "estrategia", fornecedor: "antigravity", modelo: "gemini-4-carbon", esforco: "high", fallback: [{ fornecedor: "claude", modelo: "sonnet", esforco: "high" }] },
  pesquisa: { id: "pesquisa", fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high", fallback: [{ fornecedor: "claude", modelo: "sonnet", esforco: "high" }] },
  divulgacao: { id: "divulgacao", fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "medium", fallback: [{ fornecedor: "claude", modelo: "sonnet", esforco: "medium" }] },
  vendas: { id: "vendas", fornecedor: "antigravity", modelo: "gemini-4-hydrogen", esforco: "high", fallback: [{ fornecedor: "claude", modelo: "sonnet", esforco: "medium" }] },
  contratos: { id: "contratos", fornecedor: "antigravity", modelo: "gemini-4-carbon", esforco: "high", fallback: [{ fornecedor: "claude", modelo: "opus", esforco: "high" }] },
  operacao: { id: "operacao", fornecedor: "copilot", modelo: "auto", esforco: null, fallback: [{ fornecedor: "antigravity", modelo: "gemini-4-hydrogen", esforco: "medium" }, { fornecedor: "claude", modelo: "sonnet", esforco: "medium" }] },
  revisorCodex: { id: "rev-codex", fornecedor: "codex", modelo: "gpt-6.1-sol", esforco: "xhigh", fallback: [{ fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high" }, { fornecedor: "claude", modelo: "opus", esforco: "high" }] },
};

const AGORA = new Date("2027-03-10T12:00:00.000Z");
const iso = (minAtras) => new Date(AGORA.getTime() - minAtras * 60_000).toISOString();
const J = (tipo, usado, nome = tipo) => ({ nome, usado, renova_em: null, renova_em_estimado: false, tipo });
// ias: { claude?: [janelas] | {erro}, ... }; valor array vira { erro: null, janelas }.
const montaUso = (ias = {}, minAtras = 5) => ({
  lido_em: iso(minAtras),
  ias: Object.fromEntries(Object.entries(ias).map(([k, v]) => [k, Array.isArray(v) ? { erro: null, janelas: v } : v])),
});
const decide = (papel, ias, extra = {}) => {
  const { minAtras, ...resto } = extra;
  return decidir({ memLivreGb: 6, papel: PAPEIS[papel], uso: montaUso(ias, minAtras), agora: AGORA, ...resto }, politicas);
};
const forma = (r) => ({ rodar: r.rodar, fornecedor: r.fornecedor, modelo: r.modelo, esforco: r.esforco, motivo: r.motivo });
const CLAUDE_FOLGA = [J("5h", 0.1), J("semana", 0.2)];

// Regra 1: memória.
test("memória livre abaixo do piso: não roda, motivo memoria", () => {
  const r = decide("maestro", { claude: CLAUDE_FOLGA }, { memLivreGb: 1.4 });
  assert.equal(r.rodar, false);
  assert.equal(r.motivo, "memoria");
});
test("o piso é inclusivo: exatamente 1,5 GB roda", () => {
  assert.equal(decide("maestro", { claude: CLAUDE_FOLGA }, { memLivreGb: 1.5 }).rodar, true);
});

// Regra 2: parada do Claude.
test("semana geral do Claude em 0,9: nada roda, parada_claude, inclusive papel de outra IA", () => {
  for (const papel of ["maestro", "pesquisa", "operacao"]) {
    const r = decide(papel, { claude: [J("semana", 0.9)], antigravity: [J("semana", 0.1)] });
    assert.equal(r.rodar, false, papel);
    assert.equal(r.motivo, "parada_claude", papel);
  }
});
test("semana do Claude em 0,89 ainda roda", () => {
  assert.equal(decide("maestro", { claude: [J("semana", 0.89)] }).rodar, true);
});

// Regra 3: Fable.
test("papel em Fable com Fable a 0,95 vai para Opus high", () => {
  const r = decide("critico", { claude: [J("5h", 0.1), J("semana", 0.3), J("modelo", 0.95, "fable")] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "opus", esforco: "high", motivo: "reserva" });
});
test("papel em Fable com Fable a exatos 0,9 já vai para Opus", () => {
  assert.equal(decide("critico", { claude: [J("semana", 0.3), J("modelo", 0.9, "fable")] }).modelo, "opus");
});
test("papel em Fable com Fable abaixo de 0,9 segue em Fable", () => {
  const r = decide("critico", { claude: [J("semana", 0.3), J("modelo", 0.89, "fable")] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "fable", esforco: "high", motivo: "ok" });
});
test("Fable cheio só desvia papel em Fable: o Maestro (Opus) não muda", () => {
  assert.equal(decide("maestro", { claude: [J("semana", 0.3), J("modelo", 0.95, "fable")] }).modelo, "opus");
});

// Regras 4 e 5: faixas pela janela mais longa e degraus.
test("a faixa usa a janela mais longa: 5 h alta não derruba o esforço quando a semana está baixa", () => {
  assert.equal(decide("maestro", { claude: [J("5h", 0.95), J("semana", 0.3)] }).esforco, "high");
});
test("no Antigravity a janela mais longa é a da semana, não a do dia", () => {
  const r = decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: [J("dia", 0.9), J("semana", 0.3)] });
  assert.equal(r.esforco, "high");
});
test("faixas de 0,6 e 0,8, com a fronteira na faixa de cima", () => {
  const esf = (u) => decide("alto", { claude: [J("semana", u)] }).esforco;
  assert.equal(esf(0.59), "high");
  assert.equal(esf(0.6), "medium");
  assert.equal(esf(0.79), "medium");
  assert.equal(esf(0.8), "low");
});
test("estratégia com Antigravity a 0,85 vai para carbon low", () => {
  const r = decide("estrategia", { claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.85)] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "antigravity", modelo: "gemini-4-carbon", esforco: "low", motivo: "ok" });
});
test("vendas em hydrogen high com Antigravity a 0,7 vai para hydrogen medium", () => {
  const r = decide("vendas", { claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.7)] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "antigravity", modelo: "gemini-4-hydrogen", esforco: "medium", motivo: "ok" });
});
test("papel em neon medium com Antigravity a 0,85 continua em neon medium (não desce)", () => {
  const r = decide("divulgacao", { claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.85)] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "medium", motivo: "ok" });
});
test("papel em medium não desce com o Claude a 0,85", () => {
  assert.equal(decide("interface", { claude: [J("semana", 0.85)] }).esforco, "medium");
});
test("xhigh e max descem uma posição por degrau na escada, nunca abaixo de low", () => {
  assert.equal(decide("xhigh", { claude: [J("semana", 0.7)] }).esforco, "high");
  assert.equal(decide("xhigh", { claude: [J("semana", 0.85)] }).esforco, "medium");
  assert.equal(decide("max", { claude: [J("semana", 0.7)] }).esforco, "xhigh");
  assert.equal(decide("max", { claude: [J("semana", 0.85)] }).esforco, "high");
  assert.equal(esforcoNaFaixa("claude", "opus", "high", 5), "low");
});
test("o Carbon nunca passa de high", () => {
  assert.equal(esforcoNaFaixa("antigravity", "gemini-4-carbon", "xhigh", 0), "high");
});
test("modelo e esforço saem separados: nunca 'gemini-4-neon-high'; copilot sai com esforço nulo", () => {
  const a = decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.1)] });
  assert.equal(a.modelo, "gemini-4-neon");
  assert.equal(a.esforco, "high");
  const c = decide("operacao", { claude: CLAUDE_FOLGA, copilot: [J("mes", 0.7)] });
  assert.deepEqual(forma(c), { rodar: true, fornecedor: "copilot", modelo: "auto", esforco: null, motivo: "ok" });
});

// Regra 6: janela de 5 h.
test("janela de 5 h do Claude cheia: papel Claude sem reserva não roda (janela_5h, para o Maestro esperar)", () => {
  const r = decide("maestro", { claude: [J("5h", 1), J("semana", 0.3)] });
  assert.deepEqual(forma(r), { rodar: false, fornecedor: "claude", modelo: "opus", esforco: "high", motivo: "janela_5h" });
  const cheia = decide("maestro", { claude: [J("5h", 0.2), J("semana", 1)] });
  assert.equal(cheia.rodar, false); // semana cheia para por parada_claude; o sem_cota fica para outra janela longa cheia
  assert.deepEqual(forma(decide("maestro", { claude: [J("dia", 1)] })), { rodar: false, fornecedor: "claude", modelo: "opus", esforco: "high", motivo: "sem_cota" });
});
test("janela de 5 h do Antigravity cheia: vai para a reserva Claude com o esforço base dela, motivo janela_5h", () => {
  const r = decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: [J("5h", 1), J("semana", 0.2)] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "sonnet", esforco: "high", motivo: "janela_5h" });
});

// Regra 7: sem cota ou com erro.
test("IA externa com a janela longa esgotada vai à reserva, motivo reserva", () => {
  const r = decide("contratos", { claude: CLAUDE_FOLGA, antigravity: [J("semana", 1)] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "opus", esforco: "high", motivo: "reserva" });
});
test("IA externa com erro vai à reserva", () => {
  const r = decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: { erro: "login expirado", janelas: [] } });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "sonnet", esforco: "high", motivo: "reserva" });
});
test("copilot sem cota vai ao Antigravity primeiro, com o esforço base da reserva; depois ao Claude", () => {
  const a = decide("operacao", { claude: CLAUDE_FOLGA, copilot: [J("mes", 1)], antigravity: [J("semana", 0.1)] });
  assert.deepEqual(forma(a), { rodar: true, fornecedor: "antigravity", modelo: "gemini-4-hydrogen", esforco: "medium", motivo: "reserva" });
  const c = decide("operacao", { claude: CLAUDE_FOLGA, copilot: [J("mes", 1)], antigravity: [J("semana", 1)] });
  assert.deepEqual(forma(c), { rodar: true, fornecedor: "claude", modelo: "sonnet", esforco: "medium", motivo: "reserva" });
});
test("codex sem cota pula para o Antigravity e, se este tem erro, para o Claude", () => {
  const r = decide("revisorCodex", { claude: CLAUDE_FOLGA, codex: [J("dia", 1)], antigravity: { erro: "x", janelas: [] } });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "opus", esforco: "high", motivo: "reserva" });
});

// Regra 8: papel sem cota do Claude.
test("papel externo com toda a cadeia sem cota, inclusive a do Claude, não roda", () => {
  const r = decide("pesquisa", { claude: [J("5h", 1), J("semana", 0.5)], antigravity: [J("semana", 1)] });
  assert.deepEqual(forma(r), { rodar: false, fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high", motivo: "janela_5h" });
  const longa = decide("pesquisa", { claude: [J("dia", 1)], antigravity: [J("semana", 1)] });
  assert.deepEqual(forma(longa), { rodar: false, fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high", motivo: "sem_cota" });
});
test("papel em Fable sem cota do Claude não roda, nem pela reserva Opus", () => {
  const r = decide("critico", { claude: [J("5h", 1), J("semana", 0.3)] });
  assert.deepEqual(forma(r), { rodar: false, fornecedor: "claude", modelo: "fable", esforco: "high", motivo: "janela_5h" });
});

// Regra 9: uso desconhecido.
test("uso do Claude ausente: roda com um degrau a menos e motivo uso_desconhecido", () => {
  const r = decide("alto", {});
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "opus", esforco: "medium", motivo: "uso_desconhecido" });
  // o esforço do Maestro nunca cai, nem com uso desconhecido
  assert.deepEqual(forma(decide("maestro", {})), { rodar: true, fornecedor: "claude", modelo: "opus", esforco: "high", motivo: "uso_desconhecido" });
});
test("uso do Claude com erro conta como desconhecido", () => {
  assert.equal(decide("maestro", { claude: { erro: "sem leitura", janelas: [] } }).motivo, "uso_desconhecido");
});
test("uso da IA externa ausente: um degrau a menos, nunca 0%", () => {
  const r = decide("pesquisa", { claude: CLAUDE_FOLGA });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "medium", motivo: "uso_desconhecido" });
});
test("uso das IAs externas com mais de 1 h é desconhecido; com menos, vale", () => {
  const velho = decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.1)] }, { minAtras: 61 });
  assert.equal(velho.esforco, "medium");
  assert.equal(velho.motivo, "uso_desconhecido");
  const novo = decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.1)] }, { minAtras: 59 });
  assert.equal(novo.esforco, "high");
  assert.equal(novo.motivo, "ok");
});
test("lido_em no futuro, ilegível ou ausente: o uso da IA externa é desconhecido", () => {
  for (const lido_em of [iso(-1), "2099-01-01T00:00:00Z", "ontem", undefined]) {
    const uso = { ...montaUso({ claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.1)] }), lido_em };
    const r = decidir({ memLivreGb: 6, papel: PAPEIS.pesquisa, uso, agora: AGORA }, politicas);
    assert.deepEqual([r.fornecedor, r.esforco, r.motivo], ["antigravity", "medium", "uso_desconhecido"], String(lido_em));
  }
});
test("o erro de leitura também vence em 1 h: depois disso a IA volta a ser tentada, como uso desconhecido", () => {
  const erro = { claude: CLAUDE_FOLGA, antigravity: { erro: "tempo esgotado (60 s)", janelas: [] } };
  assert.equal(decide("pesquisa", erro, { minAtras: 59 }).motivo, "reserva");
  for (const minAtras of [61, -1]) {
    const r = decide("pesquisa", erro, { minAtras });
    assert.deepEqual([r.fornecedor, r.motivo], ["antigravity", "uso_desconhecido"], String(minAtras));
  }
});
test("indisponivel: a IA que não respondeu agora vai à reserva, qualquer que seja a idade da leitura", () => {
  for (const minAtras of [5, 600]) {
    const r = decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.1)] }, { minAtras, indisponivel: "antigravity" });
    assert.deepEqual([r.fornecedor, r.motivo], ["claude", "reserva"], String(minAtras));
  }
});
test("várias janelas do mesmo tipo: vale a mais usada, em qualquer ordem", () => {
  for (const ordem of [(x) => x, (x) => x.toReversed()]) {
    const cinco = decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: ordem([J("5h", 0.1), J("5h", 1), J("semana", 0.2)]) });
    assert.deepEqual([cinco.fornecedor, cinco.motivo], ["claude", "janela_5h"]);
    assert.equal(decide("maestro", { claude: ordem([J("semana", 0.1), J("semana", 0.95)]) }).motivo, "parada_claude");
    assert.equal(decide("critico", { claude: [J("semana", 0.1), ...ordem([J("modelo", 0.1, "fable"), J("modelo", 0.95, "fable")])] }).modelo, "opus");
    assert.equal(decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: ordem([J("semana", 0.1), J("semana", 1)]) }).motivo, "reserva");
  }
});
test("a idade de lido_em não vale para o Claude, que o Maestro injeta na hora", () => {
  const r = decide("maestro", { claude: [J("semana", 0.1)] }, { minAtras: 600 });
  assert.equal(r.motivo, "ok");
});
test("uso inteiro ausente: tudo desconhecido, sem quebrar", () => {
  const r = decidir({ memLivreGb: 6, papel: PAPEIS.pesquisa, uso: undefined, agora: AGORA }, politicas);
  assert.equal(r.rodar, true);
  assert.equal(r.motivo, "uso_desconhecido");
});

// Validação.
test("janela inválida marca só a IA dela: codex com usado null não afeta um papel Claude", () => {
  const ias = { claude: CLAUDE_FOLGA, codex: [J("dia", null)] };
  assert.deepEqual(forma(decide("interface", ias)), { rodar: true, fornecedor: "claude", modelo: "sonnet", esforco: "medium", motivo: "ok" });
  // e o papel do codex vai à reserva, motivo reserva
  const r = decide("revisorCodex", { ...ias, antigravity: [J("semana", 0.1)] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high", motivo: "reserva" });
});
test("janela inválida do Claude (83, -0,1, NaN) vira uso_desconhecido, sem lançar", () => {
  for (const v of [83, -0.1, NaN, "0.5"]) {
    assert.deepEqual(forma(decide("alto", { claude: [J("semana", v)] })), { rodar: true, fornecedor: "claude", modelo: "opus", esforco: "medium", motivo: "uso_desconhecido" }, String(v));
  }
});
test("janelas que não são uma lista: a IA externa vai à reserva e o Claude vira desconhecido, sem lançar", () => {
  for (const janelas of ["corrompido", {}, null, 3, [null], ["x"]]) {
    assert.equal(decide("pesquisa", { claude: CLAUDE_FOLGA, antigravity: { erro: null, janelas } }).motivo, "reserva", JSON.stringify(janelas));
    assert.equal(decide("alto", { claude: { erro: null, janelas } }).motivo, "uso_desconhecido", JSON.stringify(janelas));
  }
});
test("Maestro opus high com a semana a 0,85 continua opus high", () => {
  assert.deepEqual(forma(decide("maestro", { claude: [J("semana", 0.85)] })), { rodar: true, fornecedor: "claude", modelo: "opus", esforco: "high", motivo: "ok" });
});
test("troca de IA não desce o esforço de novo: Fable a 0,95 e semana a 0,7 vai a opus high", () => {
  const r = decide("critico", { claude: [J("semana", 0.7), J("modelo", 0.95, "fable")] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "opus", esforco: "high", motivo: "reserva" });
});
test("papel do Antigravity a 1,0 com semana do Claude a 0,85 vai à reserva Claude no esforço listado", () => {
  const r = decide("pesquisa", { claude: [J("semana", 0.85)], antigravity: [J("semana", 1)] });
  assert.deepEqual(forma(r), { rodar: true, fornecedor: "claude", modelo: "sonnet", esforco: "high", motivo: "reserva" });
});
// Comparar com undefined ou NaN dá sempre falso: sem esta conferência, a política que falta liberaria tudo.
test("política ausente ou que não é número falha alto, com o nome dela", () => {
  const uso = montaUso({ claude: CLAUDE_FOLGA });
  for (const campo of ["memoria_minima_gb", "faixas_esforco", "parada_claude"]) {
    const ruins = campo === "faixas_esforco" ? [undefined, 0.6, [0.6], [0.6, NaN], ["0.6", "0.8"]] : [undefined, null, NaN, "0.9"];
    for (const valor of ruins) {
      assert.throws(() => decidir({ memLivreGb: 0, papel: PAPEIS.maestro, uso, agora: AGORA }, { ...politicas, [campo]: valor }), new RegExp(campo), `${campo}: ${JSON.stringify(valor)}`);
    }
  }
  assert.throws(() => decidir({ memLivreGb: 6, papel: PAPEIS.maestro, uso, agora: AGORA }, undefined), /politicas/);
});
test("memória livre que não é número conta como abaixo do piso", () => {
  for (const memLivreGb of [NaN, undefined, "8"]) assert.equal(decide("maestro", { claude: CLAUDE_FOLGA }, { memLivreGb }).motivo, "memoria", String(memLivreGb));
});

const MANIFESTO = JSON.parse(readFileSync(fileURLToPath(new URL("../manifesto.json", import.meta.url)), "utf8"));
const papelDoManifesto = (id) => MANIFESTO.papeis.find((p) => p.id === id);

test("o manifesto de exemplo traz as políticas que o decidir exige, e cada papel ativo roda como está escrito", () => {
  assert.deepEqual(MANIFESTO.politicas.faixas_esforco, [0.6, 0.8]);
  assert.equal(MANIFESTO.politicas.parada_claude, 0.9);
  assert.equal(MANIFESTO.politicas.memoria_minima_gb, 1.5);
  const todos = [...MANIFESTO.papeis, ...MANIFESTO.ambientes.flatMap((a) => a.equipe.filter((p) => p.parado === undefined))];
  assert.ok(todos.length >= 10, String(todos.length));
  for (const p of todos) {
    const r = decidir({ memLivreGb: 8, papel: p, uso: montaUso({ claude: CLAUDE_FOLGA, antigravity: [J("semana", 0.1)], codex: [J("dia", 0.1)], copilot: [J("mes", 0.1)] }), agora: AGORA }, MANIFESTO.politicas);
    assert.equal(r.rodar, true, p.id);
    assert.equal(r.fornecedor, p.fornecedor, p.id);
    assert.equal(r.modelo, p.modelo, p.id);
    assert.equal(r.esforco, p.esforco ?? null, p.id);
    assert.doesNotMatch(r.modelo, /-(low|medium|high|xhigh)$/, p.id);
  }
});

// Linha de comando: flag --uso-* sem valor válido é recusada, não vira NaN/0 em silêncio.
const CLI = fileURLToPath(new URL("./capacidade.mjs", import.meta.url));
// Memória simulada SÓ para teste: a suite não depende da memória viva da máquina.
const rodaMem = (mem, ...args) => spawnSync(process.execPath, [CLI, ...args], {
  encoding: "utf8", env: { ...process.env, CAPACIDADE_MEM_LIVRE_GB_SO_TESTE: mem },
});
const roda = (...args) => rodaMem("8", ...args);

test("CLI recusa --uso-fable sem valor", () => {
  const r = roda("--papel", "maestro", "--uso-fable");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /informe uma fração entre 0 e 1/);
});

test("CLI recusa --uso-claude com valor vazio", () => {
  const r = roda("--papel", "maestro", "--uso-claude", "");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /informe uma fração entre 0 e 1/);
});

test("CLI recusa --uso-claude seguido de outra flag", () => {
  const r = roda("--papel", "maestro", "--uso-claude", "--uso-fable", "0.2");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /informe uma fração entre 0 e 1/);
});

test("CLI recusa flag --uso-* fora das cotas, citando a flag", () => {
  for (const flag of ["--uso-gemini", "--uso-gemini4", "--uso-argon"]) {
    const r = roda("--papel", "maestro", flag, "0.5");
    assert.equal(r.status, 1, flag);
    assert.ok(r.stderr.includes(`${flag}: flag não reconhecida`), r.stderr);
  }
});

test("CLI recusa flag na forma --x=y, citando a flag", () => {
  for (const flag of ["--uso-claude=0.5", "--papel=maestro"]) {
    const r = roda("--papel", "maestro", flag);
    assert.equal(r.status, 1, flag);
    assert.ok(r.stderr.includes(flag), r.stderr);
  }
});

test("CLI recusa argumento que não conhece, solto ou repetido, em vez de decidir sem ele", () => {
  for (const [args, citado] of [
    [["--externo-indisponivell"], "--externo-indisponivell"], [["--ambiante", "newsroom"], "--ambiante"], [["newsroom"], "newsroom"],
    [["-x"], "-x"], [["--uso-claude", "0.1", "--uso-claude", "0.95"], "--uso-claude"], [["--papel", "revisor"], "--papel"],
  ]) {
    const r = roda("--papel", "maestro", ...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.equal(r.stdout, "", args.join(" "));
    assert.match(r.stderr, new RegExp(`^${citado}: `), args.join(" "));
  }
});

test("mediana: ímpar, par e outlier não puxam o resultado", () => {
  assert.equal(mediana([3, 1, 2]), 2);
  assert.equal(mediana([1, 2, 3, 4]), 2.5);
  assert.equal(mediana([1.9, 1.95, 6, 2.0, 1.9]), 1.95);
});

test("medirMemoria tira a mediana de várias leituras, não uma só", () => {
  const leituras = [1.8, 2.3, 2.2, 1.7, 2.25];
  let i = 0;
  const fonte = { simulada: false, ler: () => leituras[i++] };
  assert.equal(medirMemoria(fonte, { amostras: 5, intervaloMs: 1 }), 2.2);
  assert.equal(i, 5);
});

test("fonteMemoria rejeita valor inválido e sem variável lê a máquina", () => {
  assert.throws(() => fonteMemoria({ CAPACIDADE_MEM_LIVRE_GB_SO_TESTE: "abc" }), /inválida/);
  assert.throws(() => fonteMemoria({ CAPACIDADE_MEM_LIVRE_GB_SO_TESTE: "-1" }), /inválida/);
  const f = fonteMemoria({});
  assert.equal(f.simulada, false);
  assert.ok(f.ler() > 0);
});

test("recusa por memória tem motivo memoria; recusa por cota não", () => {
  const uso = montaUso({ claude: CLAUDE_FOLGA });
  const baixa = decidir({ memLivreGb: 1.4, papel: PAPEIS.maestro, uso, agora: AGORA }, politicas);
  assert.equal(baixa.motivo, "memoria");
  const cota = decide("maestro", { claude: [J("semana", 1)] });
  assert.equal(cota.rodar, false);
  assert.notEqual(cota.motivo, "memoria");
});

test("usoDasFlags monta o formato de uso.json: IA sem flag fica ausente", () => {
  const v = { claude: 0.3, "claude-5h": null, fable: 0.5, antigravity: null, codex: 0.2, copilot: null };
  const u = usoDasFlags(v, AGORA);
  assert.equal(u.lido_em, AGORA.toISOString());
  assert.deepEqual(u.ias.claude.janelas.map((j) => [j.nome, j.tipo, j.usado]), [["semana", "semana", 0.3], ["fable", "modelo", 0.5]]);
  assert.deepEqual(u.ias.codex.janelas.map((j) => [j.tipo, j.usado]), [["dia", 0.2]]);
  assert.equal(u.ias.antigravity, undefined);
  assert.equal(u.ias.copilot, undefined);
});

test("CLI sem --espera-memoria-s recusa na hora, sem esperar", () => {
  const r = rodaMem("1.3,2.5", "--papel", "maestro");
  assert.equal(r.status, 1);
  const s = JSON.parse(r.stdout);
  assert.equal(s.recusaPorMemoria, true);
  assert.equal(s.motivo, "memoria");
  assert.equal(s.memLivreGb, 1.3);
});

test("CLI com --espera-memoria-s delega quando a memória cruza o piso do manifesto (1,3 -> 1,6; piso de 1,5 GB)", () => {
  // 60 s de folga: sai assim que cruza o piso; o limite só importa se a máquina estiver muito carregada
  const r = rodaMem("1.3,1.4,1.6", "--papel", "maestro", "--espera-memoria-s", "60", "--intervalo-ms", "10");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const s = JSON.parse(r.stdout);
  assert.equal(s.rodar, true);
  assert.equal(s.memLivreGb, 1.6);
  assert.equal(s.medicoes, 3);
});

test("CLI com --espera-memoria-s mantém a recusa se a memória não cruza o piso", () => {
  const r = rodaMem("1.3,1.4", "--papel", "maestro", "--espera-memoria-s", "3", "--intervalo-ms", "50");
  assert.equal(r.status, 1);
  const s = JSON.parse(r.stdout);
  assert.equal(s.rodar, false);
  assert.equal(s.motivo, "memoria");
  assert.match(s.detalhe, /abaixo de 1.5 GB/);
  assert.ok(s.esperouS >= 3, String(s.esperouS));
  assert.ok(s.medicoes >= 2, String(s.medicoes)); // remediu durante a espera
});

test("a espera não vale para recusa que não é de memória", () => {
  const r = rodaMem("8", "--papel", "maestro", "--uso-claude", "1", "--espera-memoria-s", "5", "--intervalo-ms", "10");
  assert.equal(r.status, 1);
  const s = JSON.parse(r.stdout);
  assert.ok(!s.recusaPorMemoria);
  assert.equal(s.medicoes, 1, String(s.esperouS)); // não esperou: uma medição só
});

test("CLI recusa valor inválido da variável de teste e --espera-memoria-s inválido", () => {
  const a = rodaMem("xyz", "--papel", "maestro");
  assert.equal(a.status, 1);
  assert.match(a.stderr, /inválida/);
  const b = rodaMem("8", "--papel", "maestro", "--espera-memoria-s", "abc");
  assert.equal(b.status, 1);
  assert.match(b.stderr, /--espera-memoria-s/);
});

test("memória baixa + cota esgotada: sai na hora com a recusa de cota, sem esperar", () => {
  const r = rodaMem("1.3,1.3,8", "--papel", "maestro", "--uso-claude", "1", "--espera-memoria-s", "5", "--intervalo-ms", "10");
  assert.equal(r.status, 1);
  const s = JSON.parse(r.stdout);
  assert.equal(s.motivo, "parada_claude");
  assert.ok(!s.recusaPorMemoria);
  assert.equal(s.medicoes, 1, String(s.esperouS));
});

test("uso fora de 0..1 na CLI: erro na stderr, saída 2 e nenhuma decisão no stdout (com ou sem memória baixa)", () => {
  for (const mem of ["1.3", "8"]) {
    const r = rodaMem(mem, "--papel", "maestro", "--uso-claude", "1.5");
    assert.equal(r.status, 2, mem);
    assert.equal(r.stdout, "", mem);
    assert.match(r.stderr, /--uso-claude: uso inválido \(1.5\)/, mem);
  }
});

// --uso-arquivo: o Maestro passa estado/uso.json inteiro (com a janela de 5 h e a idade da leitura) e injeta só o
// Claude pelas flags.
const arquivoUso = (uso) => {
  const f = join(mkdtempSync(join(tmpdir(), "uso-")), "uso.json");
  writeFileSync(f, JSON.stringify(uso));
  return f;
};
const agoraIso = (minAtras = 0) => new Date(Date.now() - minAtras * 60_000).toISOString();
const REVISOR = ["--papel", "revisor", "--ambiente", "newsroom"];

test("CLI --uso-arquivo: a janela de 5 h cheia do agy, que nenhuma flag traz, manda o papel para a reserva", () => {
  const f = arquivoUso({ lido_em: agoraIso(5), ias: { antigravity: { erro: null, janelas: [J("semana", 0.1), J("5h", 1)] } } });
  const r = rodaMem("8", ...REVISOR, "--uso-arquivo", f, "--uso-claude", "0.1");
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.equal(d.fornecedor, "claude");
  assert.equal(d.motivo, "janela_5h");
});

test("CLI --uso-arquivo: o Claude das flags entra junto e a parada de 0,9 vale", () => {
  const f = arquivoUso({ lido_em: agoraIso(5), ias: { antigravity: { erro: null, janelas: [J("semana", 0.1)] } } });
  const r = rodaMem("8", ...REVISOR, "--uso-arquivo", f, "--uso-claude", "0.9");
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).motivo, "parada_claude");
});

test("CLI --uso-arquivo: leitura com mais de 1 h conta como desconhecida", () => {
  const f = arquivoUso({ lido_em: agoraIso(90), ias: { antigravity: { erro: null, janelas: [J("semana", 0.1)] } } });
  const r = rodaMem("8", ...REVISOR, "--uso-arquivo", f, "--uso-claude", "0.1");
  assert.equal(JSON.parse(r.stdout).motivo, "uso_desconhecido");
});

test("CLI --uso-arquivo: o Claude que vier no arquivo é ignorado; vale só o das flags", () => {
  const f = arquivoUso({ lido_em: agoraIso(5), ias: { claude: { erro: null, janelas: [J("semana", 0.95)] }, antigravity: { erro: null, janelas: [J("semana", 0.1)] } } });
  for (const flags of [["--uso-claude", "0.1"], []]) {
    const r = rodaMem("8", ...REVISOR, "--uso-arquivo", f, ...flags);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual([JSON.parse(r.stdout).fornecedor, JSON.parse(r.stdout).motivo], ["antigravity", "ok"]);
  }
});

test("CLI --externo-indisponivel: o papel vai à reserva, com as flags, com o arquivo recente e com o vencido", () => {
  const arquivo = (min) => ["--uso-arquivo", arquivoUso({ lido_em: agoraIso(min), ias: { antigravity: { erro: null, janelas: [J("semana", 0.1)] } } })];
  for (const uso of [["--uso-antigravity", "0.1"], arquivo(5), arquivo(90)]) {
    const r = rodaMem("8", ...REVISOR, ...uso, "--uso-claude", "0.1", "--externo-indisponivel");
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual([JSON.parse(r.stdout).fornecedor, JSON.parse(r.stdout).motivo], ["claude", "reserva"], uso.join(" "));
  }
  assert.equal(JSON.parse(roda("--papel", "maestro", "--uso-claude", "0.1", "--externo-indisponivel").stdout).motivo, "ok", "papel do Claude não tem IA externa");
});

test("CLI --uso-arquivo não se mistura com --uso-antigravity, --uso-codex ou --uso-copilot", () => {
  const f = arquivoUso({ lido_em: agoraIso(5), ias: {} });
  const r = rodaMem("8", ...REVISOR, "--uso-arquivo", f, "--uso-antigravity", "0.1");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--uso-arquivo/);
  assert.equal(r.stdout, "");
});

test("CLI --uso-arquivo ilegível ou ausente é erro, nunca cota livre", () => {
  const r = rodaMem("8", ...REVISOR, "--uso-arquivo", join(tmpdir(), "nao-existe-uso.json"));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--uso-arquivo/);
  assert.equal(r.stdout, "");
});

test("CLI --uso-arquivo sem valor, ou seguido de outra flag, pede o caminho", () => {
  for (const args of [["--uso-arquivo"], ["--uso-arquivo", "--uso-claude", "0.1"]]) {
    const r = rodaMem("8", ...REVISOR, ...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.equal(r.stdout, "", args.join(" "));
    assert.match(r.stderr, /--uso-arquivo: informe o caminho do uso\.json/, args.join(" "));
  }
});

// Membros do Codex no manifesto de exemplo: a reserva é o Claude.
const DO_CODEX = MANIFESTO.ambientes.flatMap((a) => a.equipe.filter((p) => p.fornecedor === "codex").map((p) => ({ ...p, onde: `${a.id}/${p.id}` })));
test("manifesto de exemplo: os membros do Codex têm modelo do Codex e reserva Claude sonnet", () => {
  assert.ok(DO_CODEX.length >= 2, String(DO_CODEX.length));
  for (const p of DO_CODEX) {
    assert.ok(MODELOS.codex.includes(p.modelo), p.onde);
    assert.deepEqual(p.fallback, [{ fornecedor: "claude", modelo: "sonnet", esforco: "medium" }], p.onde);
  }
});
test("papel do Codex com cota do Codex cheia cai na reserva Claude (motivo reserva); com folga roda no Codex", () => {
  for (const p of DO_CODEX) {
    const cheia = decidir({ memLivreGb: 6, papel: p, uso: montaUso({ claude: CLAUDE_FOLGA, codex: [J("dia", 1)] }), agora: AGORA }, politicas);
    assert.deepEqual(forma(cheia), { rodar: true, fornecedor: "claude", modelo: "sonnet", esforco: "medium", motivo: "reserva" }, p.onde);
    const folga = decidir({ memLivreGb: 6, papel: p, uso: montaUso({ claude: CLAUDE_FOLGA, codex: [J("dia", 0.1)] }), agora: AGORA }, politicas);
    assert.deepEqual(forma(folga), { rodar: true, fornecedor: "codex", modelo: p.modelo, esforco: p.esforco, motivo: "ok" }, p.onde);
  }
});

// O portão conhece os membros de equipe de ambiente. Ids de membro se repetem entre ambientes, então a chave é o par
// ambiente+id: sem --ambiente, só o papel global; com ele, procura na equipe do ambiente.
test("papelNoAmbiente: sem ambiente, só o maestro; membro de equipe aponta o --ambiente e papel retirado é desconhecido", () => {
  assert.equal(papelNoAmbiente(MANIFESTO, "maestro").id, "maestro");
  assert.throws(() => papelNoAmbiente(MANIFESTO, "dev-checkout"), /papel desconhecido: dev-checkout.*--ambiente webshop/);
  assert.throws(() => papelNoAmbiente(MANIFESTO, "fantasma"), /^Error: papel desconhecido: fantasma$/);
  for (const { id } of MANIFESTO.papeis_retirados) assert.throws(() => papelNoAmbiente(MANIFESTO, id), /papel desconhecido/, id);
});
test("papelNoAmbiente: com ambiente, acha o membro (par ambiente+id) e o maestro global", () => {
  const p = papelNoAmbiente(MANIFESTO, "revisor", "newsroom");
  assert.deepEqual([p.id, p.fornecedor, p.modelo], ["revisor", "antigravity", "gemini-4-neon"]);
  assert.equal(p, MANIFESTO.ambientes.find((a) => a.id === "newsroom").equipe.find((x) => x.id === "revisor"));
  assert.equal(papelNoAmbiente(MANIFESTO, "maestro", "newsroom"), papelDoManifesto("maestro"));
});
test("papelNoAmbiente: o mesmo id em ambientes diferentes devolve o membro de cada um", () => {
  const m = structuredClone(MANIFESTO);
  m.ambientes.find((a) => a.id === "webshop").equipe.find((x) => x.id === "revisor").modelo = "gemini-4-carbon";
  assert.equal(papelNoAmbiente(m, "revisor", "newsroom").modelo, "gemini-4-neon");
  assert.equal(papelNoAmbiente(m, "revisor", "webshop").modelo, "gemini-4-carbon");
  assert.throws(() => papelNoAmbiente(m, "revisor"), /--ambiente newsroom, webshop, platform/);
});
test("papelNoAmbiente: o membro do Copilot traz o perfil dele", () => {
  const p = papelNoAmbiente(MANIFESTO, "porteiro", "platform");
  assert.equal(p.fornecedor, "copilot");
  assert.equal(p.perfil_copilot, "balance");
});
test("papelNoAmbiente: ambiente inexistente, papel fora do ambiente e papel parado têm mensagem clara", () => {
  assert.throws(() => papelNoAmbiente(MANIFESTO, "dev-checkout", "nada"), /ambiente desconhecido: nada \(ambientes: .*webshop/);
  assert.throws(() => papelNoAmbiente(MANIFESTO, "dev-checkout", "newsroom"), /papel dev-checkout não é do ambiente newsroom \(papéis: maestro, editor-chefe/);
  assert.throws(() => papelNoAmbiente(MANIFESTO, "automatizador", "platform"), /papel automatizador não é do ambiente platform/);
});
test("CLI --ambiente: membro da loja passa pelo portão com a IA dele; sem --ambiente, papel desconhecido", () => {
  const ok = rodaMem("8", "--papel", "dev-checkout", "--ambiente", "webshop", "--uso-claude", "0.05");
  assert.equal(ok.status, 0, ok.stderr);
  const r = JSON.parse(ok.stdout);
  assert.deepEqual([r.rodar, r.fornecedor, r.modelo], [true, "codex", "gpt-6.2-sol"]);
  const sem = rodaMem("8", "--papel", "dev-checkout", "--uso-claude", "0.05");
  assert.equal(sem.status, 1);
  assert.match(sem.stderr, /papel desconhecido: dev-checkout.*--ambiente webshop/);
  assert.equal(sem.stdout, "");
});
test("CLI --ambiente: ambiente inexistente, papel fora do ambiente e flag sem valor saem com 1, sem decisão", () => {
  for (const [args, re] of [
    [["--papel", "dev-checkout", "--ambiente", "nada"], /ambiente desconhecido: nada/],
    [["--papel", "dev-checkout", "--ambiente", "newsroom"], /papel dev-checkout não é do ambiente newsroom/],
    [["--papel", "maestro", "--ambiente"], /informe --ambiente <id>/],
    [["--papel", "maestro", "--ambiente", "--uso-claude", "0.1"], /informe --ambiente <id>/],
  ]) {
    const r = rodaMem("8", ...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.match(r.stderr, re, args.join(" "));
    assert.equal(r.stdout, "", args.join(" "));
  }
});

// A referência por IA (politicas.referencias_ia) decide como um papel daquela IA; não é papel.
test("--ia: cada referência do exemplo tem fornecedor, modelo, esforço e reserva", () => {
  const claude = (modelo, esforco) => [{ fornecedor: "claude", modelo, esforco }];
  const esperado = {
    antigravity: ["gemini-4-neon", "medium", claude("sonnet", "medium")],
    copilot: ["auto", null, claude("haiku", "low")],
    codex: ["gpt-6.2-sol", "high", claude("sonnet", "medium")],
    perplexity: ["research-deep", null, claude("sonnet", "high")],
    muse: ["muse", null, claude("haiku", "low")],
  };
  for (const [ia, [modelo, esforco, fallback]] of Object.entries(esperado)) {
    const r = referenciaDaIA(MANIFESTO, ia);
    assert.deepEqual([r.fornecedor, r.modelo, r.esforco, r.fallback], [ia, modelo, esforco, fallback], ia);
    assert.ok(!MANIFESTO.papeis.some((p) => p.id === r.id), ia);
  }
  assert.throws(() => referenciaDaIA(MANIFESTO, "claude"), /IA sem referência/);
  assert.throws(() => referenciaDaIA(MANIFESTO, "constructor"), /IA sem referência/);
});

test("--ia na linha de comando: decide, e não se mistura com --papel", () => {
  const r = roda("--ia", "codex", "--uso-codex", "0.1", "--uso-claude", "0.1");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([JSON.parse(r.stdout).fornecedor, JSON.parse(r.stdout).modelo, JSON.parse(r.stdout).esforco], ["codex", "gpt-6.2-sol", "high"]);
  const mistura = roda("--ia", "codex", "--papel", "maestro");
  assert.equal(mistura.status, 1);
  assert.match(mistura.stderr, /não se mistura/);
});

// politicas.troca_ia_externa diz a que fração cada IA externa troca.
test("antigravity e codex trocam a 0,95 na janela longa e na de 5 h; as demais a 1", () => {
  const pol = { ...politicas, troca_ia_externa: { antigravity: 0.95, codex: 0.95 } };
  const reserva = [{ fornecedor: "claude", modelo: "sonnet", esforco: "medium" }];
  const papel = (fornecedor, modelo) => ({ id: "t", fornecedor, modelo, esforco: fornecedor === "copilot" ? null : "medium", fallback: reserva });
  const roda_ = (p, ias, politicasDoCaso = pol) => decidir({ memLivreGb: 6, papel: p, uso: montaUso({ claude: CLAUDE_FOLGA, ...ias }), agora: AGORA }, politicasDoCaso);
  for (const [ia, modelo] of [["antigravity", "gemini-4-neon"], ["codex", "gpt-6.2-sol"]]) {
    const em = (semana, cinco) => roda_(papel(ia, modelo), { [ia]: [J("semana", semana), J("5h", cinco)] });
    assert.equal(em(0.94, 0.1).fornecedor, ia, `${ia} semana 0,94`);
    assert.deepEqual([em(0.95, 0.1).fornecedor, em(0.95, 0.1).motivo], ["claude", "reserva"], `${ia} semana 0,95`);
    assert.equal(em(0.1, 0.94).fornecedor, ia, `${ia} 5 h 0,94`);
    assert.deepEqual([em(0.1, 0.95).fornecedor, em(0.1, 0.95).motivo], ["claude", "janela_5h"], `${ia} 5 h 0,95`);
  }
  const copilot = (mes) => roda_(papel("copilot", "auto"), { copilot: [J("mes", mes)] }).fornecedor;
  assert.equal(copilot(0.95), "copilot");
  assert.equal(copilot(1), "claude");
  assert.equal(roda_(papel("antigravity", "gemini-4-neon"), { antigravity: [J("semana", 0.95)] }, politicas).fornecedor, "antigravity", "sem o campo, o limite é 1");
  assert.equal(roda_(PAPEIS.maestro, { claude: [J("5h", 0.95), J("semana", 0.2)] }).rodar, true, "o Claude não muda");
});

// O limite é o da IA que está sendo tentada, também na reserva, não o da IA do papel.
test("troca_ia_externa vale na IA de reserva: copilot sem cota só vai ao Antigravity abaixo de 0,95", () => {
  const pol = { ...politicas, troca_ia_externa: { antigravity: 0.95, codex: 0.95 } };
  const destino = (semana) => decidir({ memLivreGb: 6, papel: PAPEIS.operacao, uso: montaUso({ claude: CLAUDE_FOLGA, copilot: [J("mes", 1)], antigravity: [J("semana", semana)] }), agora: AGORA }, pol).fornecedor;
  assert.equal(destino(0.94), "antigravity");
  assert.equal(destino(0.95), "claude");
});
