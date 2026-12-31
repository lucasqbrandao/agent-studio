import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lerAgy, lerCodex, lerCopilot, medirUso, codigoSaida, gravarUso, ErroUso, executar } from "./uso.mjs";
import { decidir } from "./capacidade.mjs";

// As fixtures são inventadas, no formato das respostas de cada CLI.
const fixture = (n) => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/uso/${n}.json`, import.meta.url)), "utf8"));
const faixaValida = (u) => typeof u === "number" && Number.isFinite(u) && u >= 0 && u <= 1;
const TIPOS = ["5h", "dia", "semana", "mes", "modelo"];
const formaOk = (ia) => {
  for (const j of ia.janelas) {
    assert.ok(faixaValida(j.usado), `usado ${j.usado}`);
    assert.equal(typeof j.nome, "string");
    assert.ok(TIPOS.includes(j.tipo));
    assert.equal(typeof j.renova_em_estimado, "boolean");
    assert.ok(j.renova_em === null || Number.isFinite(Date.parse(j.renova_em)));
  }
};

test("lerAgy: janelas semanal e de 5 h dos dois grupos, usado = 1 - remaining_fraction", () => {
  const ia = lerAgy(fixture("agy"));
  assert.equal(ia.erro, null);
  assert.equal(ia.janelas.length, 4);
  formaOk(ia);
  const gem5h = ia.janelas.find((j) => j.tipo === "5h" && /Gemini/.test(j.nome));
  assert.ok(Math.abs(gem5h.usado - 0.1) < 1e-9);
  assert.equal(gem5h.renova_em, "2027-03-10T17:00:00.000Z");
  assert.equal(gem5h.renova_em_estimado, false);
  const sem = ia.janelas.find((j) => j.tipo === "semana" && /Gemini/.test(j.nome));
  assert.ok(Math.abs(sem.usado - 0.25) < 1e-9);
  // Grupo que não é Gemini: tipo "modelo" e nome do grupo; sem reset_time, renova_em desconhecida, nunca inventada.
  const terceiros = ia.janelas.filter((j) => j.tipo === "modelo");
  assert.deepEqual(terceiros.map((j) => j.nome).sort(), ["claude-gpt 5h", "claude-gpt semanal"]);
  assert.equal(ia.janelas.filter((j) => /Gemini/.test(j.nome)).length, 2);
  for (const j of terceiros) { assert.equal(j.usado, 0); assert.equal(j.renova_em, null); assert.equal(j.renova_em_estimado, false); }
});

test("lerAgy: janela ilegível sai do resultado e vira erro da IA, nunca usado null", () => {
  const cru = fixture("agy");
  cru.command.data.groups[0].buckets[0].remaining_fraction = null;
  const ia = lerAgy(cru);
  assert.ok(ia.erro && typeof ia.erro === "string");
  assert.equal(ia.janelas.length, 3);
  formaOk(ia);
  const fora = fixture("agy");
  fora.command.data.groups[0].buckets[1].remaining_fraction = 1.5;
  const ia2 = lerAgy(fora);
  assert.ok(ia2.erro);
  formaOk(ia2);
  assert.equal(lerAgy({ status: "ERROR" }).erro !== null, true);
  assert.equal(lerAgy(null).erro !== null, true);
});

test("lerCodex: 300 min vira 5h, 1440 min vira dia, usado = usedPercent/100, resetsAt em ISO", () => {
  const ia = lerCodex(fixture("codex"));
  assert.equal(ia.erro, null);
  formaOk(ia);
  assert.deepEqual(ia.janelas.map((j) => j.tipo), ["5h", "dia"]);
  assert.equal(ia.janelas[0].renova_em, new Date(1805000000 * 1000).toISOString());
  assert.equal(ia.janelas[1].renova_em, new Date(1805060000 * 1000).toISOString());
  const c = fixture("codex");
  c.rateLimits.primary.usedPercent = 37.5;
  c.rateLimits.secondary.usedPercent = 100;
  const ia2 = lerCodex(c);
  assert.equal(ia2.janelas[0].usado, 0.375);
  assert.equal(ia2.janelas[1].usado, 1);
});

test("lerCodex: janela ilegível, fora de 0..100 ou de duração desconhecida vira erro e fica de fora", () => {
  const a = fixture("codex"); a.rateLimits.primary.usedPercent = null;
  const ia = lerCodex(a);
  assert.ok(ia.erro); assert.deepEqual(ia.janelas.map((j) => j.tipo), ["dia"]); formaOk(ia);
  const b = fixture("codex"); b.rateLimits.secondary.usedPercent = 140;
  const ib = lerCodex(b);
  assert.ok(ib.erro); assert.deepEqual(ib.janelas.map((j) => j.tipo), ["5h"]);
  const c = fixture("codex"); c.rateLimits.secondary.windowDurationMins = 777;
  const ic = lerCodex(c);
  assert.ok(ic.erro); assert.deepEqual(ic.janelas.map((j) => j.tipo), ["5h"]);
  assert.ok(lerCodex({}).erro);
  // Janela secundária ausente (null) não é erro: o plano só tem uma.
  const d = fixture("codex"); d.rateLimits.secondary = null;
  const id = lerCodex(d);
  assert.equal(id.erro, null); assert.equal(id.janelas.length, 1);
});

test("lerCopilot: premium_interactions em tipo mes, usado = 1 - remainingPercentage/100, resetDate vira renova_em", () => {
  const ia = lerCopilot(fixture("copilot"));
  assert.equal(ia.erro, null);
  formaOk(ia);
  assert.equal(ia.janelas.length, 1);
  assert.equal(ia.janelas[0].tipo, "mes");
  assert.equal(ia.janelas[0].usado, 0);
  assert.equal(ia.janelas[0].renova_em, "2027-04-01T00:00:00.000Z");
  const q = fixture("copilot");
  q.quotaSnapshots.premium_interactions.remainingPercentage = 25;
  assert.equal(lerCopilot(q).janelas[0].usado, 0.75);
});

test("lerCopilot: direito ilimitado vira janela com usado 0 e nome 'ilimitado', sem percentual inventado", () => {
  const q = fixture("copilot");
  q.quotaSnapshots.premium_interactions = { isUnlimitedEntitlement: true, entitlementRequests: 0, usedRequests: 0, remainingPercentage: 100 };
  const ia = lerCopilot(q);
  assert.equal(ia.erro, null);
  assert.equal(ia.janelas[0].usado, 0);
  assert.match(ia.janelas[0].nome, /ilimitado/);
  assert.equal(ia.janelas[0].renova_em, null);
  formaOk(ia);
});

test("lerCopilot: dado ilegível vira erro, sem janela", () => {
  const a = fixture("copilot"); a.quotaSnapshots.premium_interactions.remainingPercentage = "x";
  assert.ok(lerCopilot(a).erro); assert.equal(lerCopilot(a).janelas.length, 0);
  const b = fixture("copilot"); b.quotaSnapshots.premium_interactions.remainingPercentage = 140;
  assert.ok(lerCopilot(b).erro);
  assert.ok(lerCopilot({}).erro);
  assert.ok(lerCopilot(null).erro);
});

const leitores = (extra = {}) => ({
  antigravity: async () => fixture("agy"),
  codex: async () => fixture("codex"),
  copilot: async () => fixture("copilot"),
  ...extra,
});

test("medirUso: as 3 IAs, lido_em de agora e forma do contrato", async () => {
  const agora = new Date("2027-03-10T12:00:00Z");
  const uso = await medirUso(leitores(), { agora });
  assert.equal(uso.lido_em, agora.toISOString());
  assert.deepEqual(Object.keys(uso.ias).sort(), ["antigravity", "codex", "copilot"]);
  for (const ia of Object.values(uso.ias)) { assert.equal(ia.erro, null); formaOk(ia); }
  assert.equal(codigoSaida(uso), 0);
});

test("medirUso: CLI ausente vira erro dela e as outras seguem", async () => {
  const uso = await medirUso(leitores({ codex: async () => { throw new ErroUso("CLI codex não encontrada"); } }));
  assert.equal(uso.ias.codex.erro, "CLI codex não encontrada");
  assert.deepEqual(uso.ias.codex.janelas, []);
  assert.equal(uso.ias.antigravity.erro, null);
  assert.ok(uso.ias.copilot.janelas.length > 0);
  assert.equal(codigoSaida(uso), 0);
});

test("medirUso: erro inesperado (não ErroUso) não vaza detalhe, e nenhuma IA é perdida", async () => {
  const uso = await medirUso(leitores({ copilot: async () => { throw new Error("falhou em C:\\temp\\a@b\\token.txt"); } }));
  assert.ok(uso.ias.copilot.erro);
  assert.doesNotMatch(JSON.stringify(uso), /@|token/i);
  assert.equal(uso.ias.antigravity.erro, null);
});

test("codigoSaida: 0 se ao menos uma IA leu, 1 se nenhuma", async () => {
  const falha = async () => { throw new ErroUso("tempo esgotado (20 s)"); };
  const nenhuma = await medirUso({ antigravity: falha, codex: falha, copilot: falha });
  assert.equal(codigoSaida(nenhuma), 1);
  const uma = await medirUso({ antigravity: falha, codex: falha, copilot: async () => fixture("copilot") });
  assert.equal(codigoSaida(uma), 0);
  // IA com erro mas com janelas parciais não conta como lida.
  const parcial = await medirUso({ antigravity: async () => { const c = fixture("agy"); c.command.data.groups[0].buckets[0].remaining_fraction = null; return c; }, codex: falha, copilot: falha });
  assert.equal(codigoSaida(parcial), 1);
});

test("medirUso: leitor que passa do limite vira erro de tempo esgotado", async () => {
  const lento = () => new Promise(() => {});
  const uso = await medirUso(leitores({ codex: lento }), { limiteMs: 50, margemMs: 0 });
  assert.match(uso.ias.codex.erro, /tempo esgotado/);
  assert.equal(uso.ias.antigravity.erro, null);
});

test("medirUso: o Antigravity tem prazo próprio, maior que o geral; Codex e Copilot seguem no geral", async () => {
  const demora = (ms, n) => () => new Promise((ok) => setTimeout(() => ok(fixture(n)), ms));
  const uso = await medirUso(
    { antigravity: demora(120, "agy"), codex: demora(120, "codex"), copilot: async () => fixture("copilot") },
    { limiteMs: 50, margemMs: 0, limitesMs: { antigravity: 400 } },
  );
  assert.equal(uso.ias.antigravity.erro, null);
  assert.match(uso.ias.codex.erro, /tempo esgotado/);
  assert.equal(uso.ias.copilot.erro, null);
});

test("medirUso: cada leitor recebe o prazo da IA dele; o do Antigravity é ao menos 3 vezes o pior tempo medido (15,3 s)", async () => {
  const prazos = {};
  const anota = (n) => async (ms) => { prazos[n] = ms; return fixture(n === "antigravity" ? "agy" : n); };
  await medirUso({ antigravity: anota("antigravity"), codex: anota("codex"), copilot: anota("copilot") });
  assert.ok(prazos.antigravity >= 3 * 15_300, `antigravity ${prazos.antigravity}`);
  assert.deepEqual([prazos.codex, prazos.copilot], [20_000, 20_000]);
});

test("gravarUso: o arquivo gravado não tem '@' nem 'token'", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "uso-"));
  try {
    const falha = async () => { throw new ErroUso("falha com a@b e token abc"); };
    const uso = await medirUso(leitores({ codex: falha }));
    const destino = join(pasta, "estado", "uso.json");
    gravarUso(uso, destino);
    assert.ok(existsSync(destino));
    const texto = readFileSync(destino, "utf8");
    assert.doesNotMatch(texto, /@|token/i);
    const lido = JSON.parse(texto);
    assert.ok(lido.ias.codex.erro);
    assert.equal(lido.ias.antigravity.erro, null);
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

test("contrato com decidir: o arquivo lido pelas fixtures é aceito, e IA com erro vira desvio", async () => {
  const politicas = { memoria_minima_gb: 1.5, faixas_esforco: [0.6, 0.8], parada_claude: 0.9 };
  const papel = { id: "pesquisa", fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high", fallback: [{ fornecedor: "claude", modelo: "sonnet", esforco: "high" }] };
  const uso = await medirUso(leitores());
  const r = decidir({ memLivreGb: 8, papel, uso }, politicas);
  assert.equal(r.fornecedor, "antigravity");
  assert.equal(r.motivo, "ok");
  const ruim = await medirUso(leitores({ antigravity: async () => { throw new ErroUso("tempo esgotado (20 s)"); } }));
  const r2 = decidir({ memLivreGb: 8, papel, uso: ruim }, politicas);
  assert.equal(r2.fornecedor, "claude");
});

test("decidir: grupo claude-gpt do agy a 100% não tira de Gemini o papel dele", async () => {
  const politicas = { memoria_minima_gb: 1.5, faixas_esforco: [0.6, 0.8], parada_claude: 0.9 };
  const papel = { id: "pesquisa", fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "high", fallback: [{ fornecedor: "claude", modelo: "sonnet", esforco: "high" }] };
  const cru = fixture("agy");
  const [gem, terc] = cru.command.data.groups;
  gem.buckets.forEach((b) => { b.remaining_fraction = 0.9; });
  terc.buckets.forEach((b) => { b.remaining_fraction = 0; });
  const uso = await medirUso(leitores({ antigravity: async () => cru }));
  assert.equal(uso.ias.antigravity.erro, null);
  const r = decidir({ memLivreGb: 8, papel, uso }, politicas);
  assert.equal(r.fornecedor, "antigravity");
  assert.equal(r.esforco, "high");
  assert.equal(r.motivo, "ok");
});

// Date.parse aceita texto livre entre parênteses: a data é regravada em ISO, e o resto da resposta não vai ao arquivo.
test("data de renovação sai sempre em ISO, sem o texto que veio junto", () => {
  const cru = fixture("agy");
  cru.command.data.groups[0].buckets[0].reset_time = "Wed, 10 Mar 2027 17:00:00 GMT (token a@b)";
  cru.command.data.groups[0].buckets[1].reset_time = "amanhã";
  const [um, outro] = lerAgy(cru).janelas;
  assert.equal(um.renova_em, "2027-03-10T17:00:00.000Z");
  assert.equal(outro.renova_em, null);
});

test("nome de grupo com 'token' ou '@' não derruba gravarUso", async () => {
  const cru = fixture("agy");
  cru.command.data.groups[1].name = "Token a@b models";
  const uso = await medirUso(leitores({ antigravity: async () => cru }));
  assert.doesNotMatch(JSON.stringify(uso), /@|token/i);
  const pasta = mkdtempSync(join(tmpdir(), "uso-"));
  try { gravarUso(uso, join(pasta, "uso.json")); assert.ok(existsSync(join(pasta, "uso.json"))); }
  finally { rmSync(pasta, { recursive: true, force: true }); }
});

test("executar sem prazo válido é recusado: o setTimeout encerraria a CLI em 1 ms, como se o tempo tivesse esgotado", async () => {
  for (const limiteMs of [undefined, NaN, 0, Infinity, "20000"]) {
    await assert.rejects(executar(process.execPath, ["-e", ""], { nome: "falso", limiteMs, aoReceber: () => null }), /limiteMs/, String(limiteMs));
  }
});

test("executar: no timeout mata o processo filho e a falha vem como tempo esgotado", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "uso-"));
  try {
    const script = join(pasta, "dorme.mjs"), pidArq = join(pasta, "pid");
    writeFileSync(script, `import { writeFileSync } from "node:fs"; writeFileSync(process.argv[2], String(process.pid)); setInterval(() => {}, 1000);`);
    await assert.rejects(
      executar(process.execPath, [script, pidArq], { nome: "falso", limiteMs: 1500, aoReceber: () => null }),
      /tempo esgotado/,
    );
    const pid = Number(readFileSync(pidArq, "utf8"));
    assert.ok(pid > 0);
    let vivo = true;
    for (let i = 0; i < 20 && vivo; i++) {
      try { process.kill(pid, 0); await new Promise((r) => setTimeout(r, 100)); } catch { vivo = false; }
    }
    assert.equal(vivo, false, "o filho deveria ter morrido");
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

// O filho é o cmd, e não outro node: o node já encerra os filhos dele no Windows, e o teste passaria sem o /T do taskkill.
test("executar: ao terminar, encerra também o processo neto", { skip: process.platform !== "win32" && "fora do Windows só o filho é encerrado" }, async () => {
  const pasta = mkdtempSync(join(tmpdir(), "uso-"));
  try {
    const neto = join(pasta, "neto.mjs");
    writeFileSync(neto, `process.stdout.write(process.pid + "\\n"); setInterval(() => {}, 1000);`);
    const pid = await executar("cmd.exe", ["/d", "/c", "node", neto], {
      nome: "falso", limiteMs: 20_000, aoReceber: (buf) => (/\n/.test(buf.toString()) ? { fim: Number(buf.toString()) } : null),
    });
    assert.ok(pid > 0);
    let vivo = true;
    for (let i = 0; i < 20 && vivo; i++) {
      try { process.kill(pid, 0); await new Promise((r) => setTimeout(r, 100)); } catch { vivo = false; }
    }
    if (vivo) process.kill(pid); // não deixa o neto para trás quando o teste falha
    assert.equal(vivo, false, "o neto deveria ter morrido");
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

test("mensagemCopilot: o quadro pode ter outro cabeçalho, antes ou depois do Content-Length", async () => {
  const { mensagemCopilot } = await import("./uso.mjs");
  const tipo = "Content-Type: application/vscode-jsonrpc; charset=utf-8";
  for (const cabecalhos of [["Content-Length: 8", tipo], [tipo, "content-length: 8"]]) {
    assert.deepEqual(mensagemCopilot(Buffer.from(`${cabecalhos.join("\r\n")}\r\n\r\n{"id":1}`), 1), { id: 1 });
  }
  for (const ruim of [tipo, "Content-Length: x", "X-Content-Length: 8", "Content-Length: 8 9"]) {
    assert.throws(() => mensagemCopilot(Buffer.from(`${ruim}\r\n\r\n{"id":1}`), 1), /quadro inválido/, ruim);
  }
});

test("mensagemCopilot: quadro cortado no meio de um caractere multibyte só é decodificado inteiro", async () => {
  const { mensagemCopilot } = await import("./uso.mjs");
  const corpo = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { nome: "ação" } }));
  const quadro = Buffer.concat([Buffer.from(`Content-Length: ${corpo.length}\r\n\r\n`), corpo]);
  const corte = quadro.indexOf(Buffer.from("ç")) + 1; // no meio do "ç"
  assert.equal(mensagemCopilot(quadro.subarray(0, corte), 1), null);
  assert.equal(mensagemCopilot(quadro, 1).result.nome, "ação");
  const outro = Buffer.from(`Content-Length: 2\r\n\r\n{}`);
  assert.equal(mensagemCopilot(Buffer.concat([outro, quadro]), 1).id, 1);
});
