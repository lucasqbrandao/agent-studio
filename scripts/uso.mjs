// Medidor de uso das IAs externas. Lê a cota restante de Antigravity (agy), Codex e Copilot sem gastar cota e grava
// estado/uso.json, que o `decidir` de scripts/capacidade.mjs consome. O Claude não entra: o Maestro o lê no app na hora.
// Uso: node scripts/uso.mjs      Sai com 0 se ao menos uma IA foi lida e 1 se nenhuma.
// Só chama as CLIs; nunca lê arquivo de login (auth.json, config de token, credenciais).
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ehPrincipal } from "./principal.mjs";

// Prazo de cada leitura: o geral e o próprio de uma IA, quando o geral não basta. O `agy usage --json` costuma levar de 5 a
// 15 s e passa dos 20 s com pouca memória livre; estourar o prazo grava erro e manda todos os papéis do Antigravity à
// reserva Claude até a próxima medição, ou por até 1 h. As três IAs rodam em paralelo: o prazo maior só alonga a medição
// quando o agy demora.
const LIMITE_MS = 20_000;
const LIMITES_MS = { antigravity: 60_000 };

// Erro com mensagem curta e segura (vai para o arquivo). Qualquer outro erro vira texto genérico.
export class ErroUso extends Error {}

const faixaValida = (u) => typeof u === "number" && Number.isFinite(u) && u >= 0 && u <= 1;
// Regravada em ISO: Date.parse aceita texto livre entre parênteses, que iria junto para o arquivo.
const iso = (v) => { const t = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const isoDeEpoch = (s) => (typeof s === "number" && Number.isFinite(s) && s > 0 ? new Date(s * 1000).toISOString() : null);
const janela = (nome, usado, tipo, renova_em) => ({ nome, usado, renova_em, renova_em_estimado: false, tipo });
const resultado = (janelas, erros) => ({ erro: erros.length ? erros[0] : janelas.length ? null : "nenhuma janela lida", janelas });

// ---------- Leitores puros ----------

const slugGrupo = (n) => String(n ?? "grupo").toLowerCase().replace(/\b(models?|and)\b/g, " ").trim().replace(/\s+/g, "-") || "grupo";
const TIPO_AGY = { weekly: "semana", "5h": "5h" };

// `agy usage --json`: command.data.groups[].buckets[] com window ("weekly"|"5h"), remaining_fraction e reset_time.
export function lerAgy(json) {
  const grupos = json?.command?.data?.groups;
  if (json?.status !== "SUCCESS" || !Array.isArray(grupos)) return { erro: "resposta do agy sem grupos de cota", janelas: [] };
  const janelas = [], erros = [];
  for (const g of grupos) {
    for (const b of Array.isArray(g?.buckets) ? g.buckets : []) {
      const base = TIPO_AGY[b?.window];
      if (!base) { erros.push(`janela desconhecida no agy: ${String(b?.window).slice(0, 20)}`); continue; }
      if (typeof b.remaining_fraction !== "number" || !faixaValida(1 - b.remaining_fraction)) { erros.push("agy: janela ilegível"); continue; }
      if (/gemini/i.test(g.name ?? "")) janelas.push(janela(`${g.name}: ${base}`, 1 - b.remaining_fraction, base, iso(b.reset_time)));
      // Grupo que não é Gemini (Claude e GPT): janela "modelo", fora da conta da IA inteira no decidir.
      else janelas.push(janela(`${slugGrupo(g?.name)} ${base === "semana" ? "semanal" : base}`, 1 - b.remaining_fraction, "modelo", iso(b.reset_time)));
    }
  }
  return resultado(janelas, erros);
}

const TIPO_CODEX = { 300: "5h", 1440: "dia", 10080: "semana" };

// Resposta de `account/rateLimits/read`: rateLimits.primary e .secondary com usedPercent, windowDurationMins e resetsAt (s).
export function lerCodex(resposta) {
  const limites = resposta?.rateLimits;
  if (!limites || typeof limites !== "object") return { erro: "resposta do codex sem rateLimits", janelas: [] };
  const janelas = [], erros = [];
  for (const chave of ["primary", "secondary"]) {
    const j = limites[chave];
    if (j === null || j === undefined) continue; // o plano pode ter só uma janela
    const tipo = TIPO_CODEX[j.windowDurationMins];
    if (!tipo) { erros.push(`codex: janela de ${String(j.windowDurationMins).slice(0, 10)} min desconhecida`); continue; }
    const usado = typeof j.usedPercent === "number" ? j.usedPercent / 100 : NaN;
    if (!faixaValida(usado)) { erros.push("codex: janela ilegível"); continue; }
    janelas.push(janela(tipo, usado, tipo, isoDeEpoch(j.resetsAt)));
  }
  return resultado(janelas, erros);
}

// Resposta de `account.getQuota`: quotaSnapshots.premium_interactions. Direito ilimitado: usado 0, sem percentual inventado.
export function lerCopilot(quota) {
  const p = quota?.quotaSnapshots?.premium_interactions;
  if (!p || typeof p !== "object") return { erro: "resposta do copilot sem premium_interactions", janelas: [] };
  if (p.isUnlimitedEntitlement === true) return { erro: null, janelas: [janela("premium_interactions (ilimitado)", 0, "mes", null)] };
  const usado = typeof p.remainingPercentage === "number" ? 1 - p.remainingPercentage / 100 : NaN;
  if (!faixaValida(usado)) return { erro: "copilot: janela ilegível", janelas: [] };
  return { erro: null, janelas: [janela("premium_interactions", usado, "mes", iso(p.resetDate))] };
}

// ---------- Execução (com prazo e sem shell) ----------

// Acha o ponto de entrada JS de uma CLI npm sem ler nada dela: percorre o PATH atrás do shim <nome>.cmd e usa o
// node_modules vizinho. Evita `shell: true`, que deixaria o neto vivo no timeout.
export function entradaNpm(nome, pacote, entrada) {
  for (const d of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    if (!existsSync(join(d, `${nome}.cmd`))) continue;
    const js = join(d, "node_modules", ...pacote.split("/"), entrada);
    if (existsSync(js)) return [process.execPath, js];
  }
  throw new ErroUso(`CLI ${nome} não encontrada`);
}

// No Windows encerra a árvore toda, porque a CLI pode ter aberto outros processos; fora dele, só o próprio processo.
function matarArvore(p) {
  if (!p || p.exitCode !== null || p.pid === undefined) return;
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" });
    else p.kill("SIGKILL");
  } catch { /* já encerrou */ }
}

// Roda `cmd args`, entrega a saída ao `aoReceber`, que devolve {fim: valor} quando tiver o que quer, e sempre encerra o
// processo no fim, tenha dado certo ou não. O prazo é obrigatório: quem o define é `medirUso`.
export function executar(cmd, args, { entrada, aoReceber, limiteMs, nome }) {
  return new Promise((ok, falha) => {
    if (!Number.isFinite(limiteMs) || limiteMs <= 0) throw new Error(`limiteMs inválido (${limiteMs})`);
    let p, feito = false, acumulado = Buffer.alloc(0);
    const encerrar = (fn, v) => {
      if (feito) return;
      feito = true;
      clearTimeout(timer);
      matarArvore(p);
      p?.stdout?.destroy(); p?.stderr?.destroy(); p?.stdin?.destroy();
      fn(v);
    };
    const timer = setTimeout(() => encerrar(falha, new ErroUso(`tempo esgotado (${Math.round(limiteMs / 1000)} s)`)), limiteMs);
    try { p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true }); }
    catch { return encerrar(falha, new ErroUso(`CLI ${nome} não encontrada`)); }
    p.on("error", (e) => encerrar(falha, new ErroUso(e.code === "ENOENT" ? `CLI ${nome} não encontrada` : `falha ao iniciar ${nome}`)));
    p.on("exit", () => setTimeout(() => encerrar(falha, new ErroUso(`${nome} encerrou sem resposta`)), 200));
    p.stdin.on("error", () => {});
    p.stderr.on("data", () => {});
    p.stdout.on("data", (d) => {
      acumulado = Buffer.concat([acumulado, d]);
      try {
        const r = aoReceber(acumulado, (msg) => p.stdin.write(msg));
        if (r) encerrar(ok, r.fim);
      } catch (e) { encerrar(falha, e instanceof ErroUso ? e : new ErroUso(`resposta inválida de ${nome}`)); }
    });
    if (entrada) p.stdin.write(entrada);
  });
}

function lerAgyReal(limiteMs) {
  return executar("agy", ["usage", "--json"], {
    nome: "agy", limiteMs,
    aoReceber: (buf) => { try { return { fim: JSON.parse(buf.toString("utf8")) }; } catch { return null; } }, // JSON completo ou ainda chegando
  });
}

// JSON-RPC por linhas (codex app-server): initialize, initialized, account/rateLimits/read.
function lerCodexReal(limiteMs) {
  const [cmd, ...args] = entradaNpm("codex", "@openai/codex", join("bin", "codex.js"));
  let estado = 0;
  return executar(cmd, [...args, "app-server"], {
    nome: "codex", limiteMs,
    entrada: JSON.stringify({ id: 1, method: "initialize", params: { clientInfo: { name: "agent-studio-uso", version: "1.0.0" } } }) + "\n",
    aoReceber: (buf, enviar) => {
      const linhas = buf.toString("utf8").split("\n");
      linhas.pop(); // a última pode estar incompleta
      for (const l of linhas) {
        let m; try { m = JSON.parse(l); } catch { continue; }
        if (m.id === 1 && estado === 0) {
          if (m.error) throw new ErroUso("codex recusou o initialize");
          estado = 1;
          enviar(JSON.stringify({ method: "initialized" }) + "\n" + JSON.stringify({ id: 2, method: "account/rateLimits/read" }) + "\n");
        } else if (m.id === 2) {
          if (m.error) throw new ErroUso("codex recusou a leitura de limites");
          return { fim: m.result };
        }
      }
      return null;
    },
  });
}

// Percorre os quadros "Content-Length: N" no Buffer cru e decodifica só os completos; devolve a mensagem de `id`, ou null.
export function mensagemCopilot(buf, id) {
  let resto = buf;
  for (;;) {
    const fim = resto.indexOf("\r\n\r\n");
    if (fim < 0) return null;
    const m = /^Content-Length: *(\d+)\r?$/im.exec(resto.subarray(0, fim).toString("latin1"));
    if (!m) throw new ErroUso("quadro inválido do copilot");
    const n = Number(m[1]), ini = fim + 4;
    if (resto.length < ini + n) return null;
    const msg = JSON.parse(resto.subarray(ini, ini + n).toString("utf8"));
    if (msg.id === id) return msg;
    resto = resto.subarray(ini + n);
  }
}

// JSON-RPC com Content-Length (copilot --headless --stdio). account.getQuota não precisa de sessão: não se cria nenhuma.
function lerCopilotReal(limiteMs) {
  const [cmd, ...args] = entradaNpm("copilot", "@github/copilot", "npm-loader.js");
  const corpo = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "account.getQuota", params: {} });
  return executar(cmd, [...args, "--headless", "--stdio"], {
    nome: "copilot", limiteMs,
    entrada: `Content-Length: ${Buffer.byteLength(corpo)}\r\n\r\n${corpo}`,
    aoReceber: (buf) => {
      const msg = mensagemCopilot(buf, 1);
      if (!msg) return null;
      if (msg.error) throw new ErroUso("copilot recusou account.getQuota");
      return { fim: msg.result };
    },
  });
}

// ---------- Montagem e gravação ----------

const LEITORES_REAIS = {
  antigravity: { ler: lerAgy, obter: lerAgyReal },
  codex: { ler: lerCodex, obter: lerCodexReal },
  copilot: { ler: lerCopilot, obter: lerCopilotReal },
};

// Mensagem de erro que pode ir para o arquivo: curta e sem "@" nem "token".
const segura = (m) => (typeof m === "string" && m.length <= 120 && !/@|token/i.test(m) ? m : "falha ao ler (detalhe omitido)");

// Rede de segurança: quem manda no prazo é `executar` (que mata a árvore); isto só vale se algo travar fora dele.
const MARGEM_MS = 5000;
const comLimite = (promessa, ms) =>
  new Promise((ok, falha) => {
    const t = setTimeout(() => falha(new ErroUso(`tempo esgotado (${Math.round(ms / 1000)} s)`)), ms);
    promessa.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); falha(e); });
  });

// obtencoes: { antigravity, codex, copilot } com funções que recebem o prazo da IA e devolvem (promessa) a resposta crua dela.
export async function medirUso(obtencoes, { agora = new Date(), limiteMs = LIMITE_MS, limitesMs = LIMITES_MS, margemMs = MARGEM_MS } = {}) {
  const nomes = Object.keys(LEITORES_REAIS);
  const feitos = await Promise.all(nomes.map(async (n) => {
    try {
      const prazo = limitesMs[n] ?? limiteMs;
      const ia = LEITORES_REAIS[n].ler(await comLimite(Promise.resolve().then(() => obtencoes[n](prazo)), prazo + margemMs));
      const janelas = ia.janelas.map((j) => ({ ...j, nome: j.nome.replace(/token/gi, "tk").replace(/@/g, "(a)") }));
      return [n, { erro: ia.erro === null ? null : segura(ia.erro), janelas }];
    } catch (e) {
      return [n, { erro: e instanceof ErroUso ? segura(e.message) : "falha ao ler (detalhe omitido)", janelas: [] }];
    }
  }));
  return { lido_em: agora.toISOString(), ias: Object.fromEntries(feitos) };
}

// 0 se ao menos uma IA foi lida por inteiro (sem erro e com janela), 1 se nenhuma.
export const codigoSaida = (uso) => (Object.values(uso.ias).some((ia) => ia.erro === null && ia.janelas.length > 0) ? 0 : 1);

export function gravarUso(uso, destino) {
  const texto = JSON.stringify(uso, null, 2) + "\n";
  if (/@|token/i.test(texto)) throw new Error("uso.json recusado: contém '@' ou 'token'");
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, texto);
}

const esteArquivo = fileURLToPath(import.meta.url);
if (ehPrincipal(import.meta.url)) {
  const uso = await medirUso(Object.fromEntries(Object.entries(LEITORES_REAIS).map(([n, l]) => [n, l.obter])));
  gravarUso(uso, join(dirname(esteArquivo), "..", "estado", "uso.json"));
  for (const [n, ia] of Object.entries(uso.ias)) {
    console.log(ia.erro ? `${n}: erro (${ia.erro})` : `${n}: ${ia.janelas.map((j) => `${j.nome} ${Math.round(j.usado * 100)}%`).join(", ")}`);
  }
  process.exit(codigoSaida(uso));
}
