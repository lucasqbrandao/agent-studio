// Portão de memória e cota, consultado antes de cada delegação. `decidir` escolhe a IA, o modelo e o esforço de um papel
// a partir da memória livre e de `uso` (estado/uso.json, mais a cota do Claude, que o Maestro lê no app e passa por flag).
// Uso: node scripts/capacidade.mjs --papel <id> [--ambiente <id>] [--uso-claude N] [--uso-claude-5h N] [--uso-fable N]
//      [--uso-antigravity N] [--uso-codex N] [--uso-copilot N] [--externo-indisponivel]
//      [--espera-memoria-s N] [--intervalo-ms N]
//      --ia <antigravity|copilot|codex|perplexity|muse> no lugar de --papel: a referência da IA (politicas.referencias_ia),
//      para os atalhos fora de ambiente, onde não há papel.
//      ou: --uso-arquivo <estado/uso.json> com só as flags do Claude (o arquivo traz as outras IAs, a janela de 5 h delas
//      e a hora da medição, que vale por 1 h).
// Usos em fração de 0 a 1. Imprime o JSON da decisão; sai com 1 quando o papel não roda.
import { freemem } from "node:os";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ehPrincipal } from "./principal.mjs";
import { ESFORCOS, ESFORCO_MAXIMO_MODELO } from "./manifesto.mjs";
import { papelNoAmbiente } from "./papeis-ambiente.mjs";

// Flags de uso da linha de comando: uma por IA, mais a janela de 5 h e a do Fable (ambas do Claude).
const COTAS = ["claude", "claude-5h", "fable", "antigravity", "codex", "copilot"];
const IDADE_MAXIMA_MS = 60 * 60 * 1000;
const COMPRIMENTO = { "5h": 0, dia: 1, semana: 2, mes: 3 }; // "modelo" fica fora: não é a janela mais longa de ninguém

const faixaValida = (u) => typeof u === "number" && Number.isFinite(u) && u >= 0 && u <= 1;

// Uma IA pode trazer mais de uma janela do mesmo tipo (um grupo de modelos cada): vale sempre a mais usada.
const maisUsada = (ia, serve) => (ia?.janelas ?? []).filter(serve).reduce((a, j) => (a === null || j.usado > a.usado ? j : a), null);
const janela5h = (ia) => maisUsada(ia, (j) => j.tipo === "5h");
const janelaSemana = (ia) => maisUsada(ia, (j) => j.tipo === "semana");
const janelaFable = (ia) => maisUsada(ia, (j) => j.tipo === "modelo" && j.nome === "fable");
// Janela mais longa da IA. Janelas "modelo" não entram.
function janelaLonga(ia) {
  const tipos = (ia?.janelas ?? []).map((j) => j.tipo).filter((t) => Object.hasOwn(COMPRIMENTO, t));
  const longo = tipos.reduce((a, t) => (COMPRIMENTO[t] > COMPRIMENTO[a] ? t : a), tipos[0]);
  return maisUsada(ia, (j) => longo !== undefined && j.tipo === longo);
}

// Janelas que não são uma lista, ou com usado fora de 0..1 (ou não numérico), invalidam só a IA delas: vale como erro dessa
// IA, e os outros papéis não sentem.
const invalida = (ia) => !Array.isArray(ia.janelas) || ia.janelas.some((j) => !faixaValida(j?.usado));

// A medição das IAs externas vale por 1 h, contada de lido_em, tanto a cota quanto o erro: vencida, sem data ou com data no
// futuro (relógio errado), não diz nada. O Claude não tem idade: o Maestro o lê no app e passa por flag, na hora.
function medicao(uso, fornecedor, agora) {
  const idade = agora.getTime() - Date.parse(uso?.lido_em);
  const vale = fornecedor === "claude" || (idade >= 0 && idade <= IDADE_MAXIMA_MS);
  return (vale && uso?.ias?.[fornecedor]) || null;
}
// Leitura utilizável de uma IA, ou null quando o uso dela é desconhecido (sem medição que valha, com erro ou inválida).
function leitura(uso, fornecedor, agora) {
  const ia = medicao(uso, fornecedor, agora);
  return !ia || ia.erro || invalida(ia) ? null : ia;
}

// Degraus da faixa: abaixo da primeira faixa, 0; entre a primeira e a segunda, 1; da segunda em diante, 2.
const degraus = (usado, faixas) => faixas.filter((f) => usado >= f).length;

// Um degrau = uma posição abaixo na escada do fornecedor, nunca abaixo de low. Só papel de base high ou acima desce.
export function esforcoNaFaixa(fornecedor, modelo, base, nDegraus) {
  const lista = ESFORCOS[fornecedor];
  if (base === null || base === undefined || !lista) return base ?? null;
  const i = lista.indexOf(base);
  if (i < lista.indexOf("high")) return base;
  let e = lista[Math.max(0, i - nDegraus)];
  const teto = ESFORCO_MAXIMO_MODELO[modelo];
  if (teto && lista.indexOf(e) > lista.indexOf(teto)) e = teto;
  return e;
}

const recusa = (papel, motivo) => ({ rodar: false, fornecedor: papel.fornecedor, modelo: papel.modelo, esforco: papel.esforco ?? null, motivo });

// uso: { lido_em, ias: { claude?, antigravity?, codex?, copilot? } }, cada IA com { erro, janelas: [{ nome, usado, tipo }] }.
// indisponivel: a IA externa que não respondeu agora (--externo-indisponivel); vale como erro dela, sem prazo.
// `agora` só existe para o teste fixar o relógio.
export function decidir({ memLivreGb, papel, uso, indisponivel = null, agora = new Date() }, politicas) {
  const { faixas_esforco: faixas, parada_claude: parada, memoria_minima_gb: piso } = politicas ?? {};
  // Comparar com undefined ou NaN dá sempre falso: sem estas conferências, a política que falta liberaria tudo.
  if (!Array.isArray(faixas) || faixas.length !== 2 || !faixas.every(Number.isFinite)) throw new Error("politicas.faixas_esforco ausente ou fora do formato [a, b] no manifesto.json");
  if (!Number.isFinite(parada)) throw new Error("politicas.parada_claude ausente ou sem número no manifesto.json");
  if (!Number.isFinite(piso)) throw new Error("politicas.memoria_minima_gb ausente ou sem número no manifesto.json");

  // 1. Memória livre. A medição que não é número também recusa.
  if (typeof memLivreGb !== "number" || !(memLivreGb >= piso)) return recusa(papel, "memoria");

  // 2. Janela semanal geral do Claude: no teto de parada_claude a empresa inteira para, qualquer que seja a IA do papel.
  const semana = janelaSemana(leitura(uso, "claude", agora));
  if (semana && semana.usado >= parada) return recusa(papel, "parada_claude");

  // Cadeia: a IA do papel e depois a lista `fallback`, cada uma com o esforço base dela (toda troca volta ao base).
  const cadeia = [{ fornecedor: papel.fornecedor, modelo: papel.modelo, esforco: papel.esforco ?? null }, ...(papel.fallback ?? [])];
  let motivoTroca = null; // por que a IA do papel foi trocada (o do primeiro desvio)
  for (const c of cadeia) {
    const { fornecedor } = c;
    let { modelo } = c;
    const esforco = c.esforco ?? null;
    const ia = leitura(uso, fornecedor, agora);
    const longa = janelaLonga(ia);
    const desconhecido = ia === null || longa === null;

    // 6 e 7. Janela de 5 h cheia, IA sem cota ou com erro: desvia para a próxima da lista. O Claude é a última camada:
    // sem cota nele, o papel não roda (8).
    // "Cheia" é o limite de troca da IA (politicas.troca_ia_externa); sem o valor, 1.
    const limite = politicas.troca_ia_externa?.[fornecedor] ?? 1;
    const cheia5h = !desconhecido && (janela5h(ia)?.usado ?? 0) >= limite;
    const semCota = !desconhecido && longa.usado >= limite;
    const medida = medicao(uso, fornecedor, agora);
    const comErro = fornecedor !== "claude" && (fornecedor === indisponivel || Boolean(medida && (medida.erro || invalida(medida))));
    if (cheia5h || semCota || comErro) {
      if (fornecedor === "claude") return recusa(papel, cheia5h ? "janela_5h" : "sem_cota");
      motivoTroca ??= cheia5h ? "janela_5h" : "reserva";
      continue;
    }

    // 3. Fable com a janela própria no teto roda como Opus, no esforço base.
    let trocouModelo = false;
    if (fornecedor === "claude" && modelo === "fable" && (janelaFable(ia)?.usado ?? 0) >= parada) {
      modelo = "opus";
      trocouModelo = true;
    }

    // 4 e 5. Faixas pela janela mais longa da IA; uso desconhecido tem o efeito da faixa do meio, nunca o de 0%.
    // Só a IA do papel desce: reserva e Opus-no-lugar-do-Fable usam o esforço como listado. O Maestro nunca desce.
    const trocou = trocouModelo || c !== cadeia[0];
    const n = trocou || papel.id === "maestro" ? 0 : desconhecido ? 1 : degraus(longa.usado, faixas);
    const final = fornecedor === "copilot" ? null : esforcoNaFaixa(fornecedor, modelo, esforco, n);
    const motivo = motivoTroca ?? (trocouModelo ? "reserva" : desconhecido ? "uso_desconhecido" : "ok");
    return { rodar: true, fornecedor, modelo, esforco: final, motivo };
  }
  // A cadeia de um papel externo termina em Claude, e o Claude sem cota já saiu acima; só uma cadeia sem Claude chega aqui.
  return recusa(papel, "sem_cota");
}

// A memória livre oscila (algumas centenas de MB entre leituras seguidas) e cai por alguns segundos quando um agente
// encerra; uma única leitura de freemem() recusaria por ruído. A medida é a mediana de 5 leituras em ~0,6 s, que resolve
// ruído e queda curta, mas não carga sustentada: nesse caso a recusa é o certo.
export const mediana = (v) => {
  const o = [...v].sort((a, b) => a - b), m = o.length >> 1;
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

const dorme = (ms) => { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

// SÓ PARA TESTE: CAPACIDADE_MEM_LIVRE_GB_SO_TESTE="1.8,1.9,2.3" substitui a medição (um valor por medição; o último
// se repete). A decisão sai marcada com memoriaSimulada:true, e quem chama o portão de verdade tem de apagar a variável antes,
// para a delegação real nunca usar memória simulada.
export function fonteMemoria(env = process.env) {
  const bruto = env.CAPACIDADE_MEM_LIVRE_GB_SO_TESTE;
  if (bruto === undefined || bruto === "") return { simulada: false, ler: () => freemem() / 1024 ** 3 };
  const valores = bruto.split(",").map((s) => Number(s.trim()));
  if (!valores.length || valores.some((n) => !Number.isFinite(n) || n < 0)) {
    throw new Error(`CAPACIDADE_MEM_LIVRE_GB_SO_TESTE inválida: ${bruto}`);
  }
  let i = 0;
  return { simulada: true, ler: () => valores[Math.min(i++, valores.length - 1)] };
}

export function medirMemoria(fonte, { amostras = 5, intervaloMs = 150 } = {}) {
  if (fonte.simulada) return fonte.ler();
  const v = [];
  for (let i = 0; i < amostras; i++) { if (i) dorme(intervaloMs); v.push(fonte.ler()); }
  return mediana(v);
}

export function medir(fonte = fonteMemoria(), opcoes) {
  const processos = { claude: 0, codex: 0, agy: 0 };
  // Memória simulada (só nos testes): sem tasklist, que leva segundos com a máquina carregada e tornava o tempo
  // dos testes imprevisível.
  if (fonte.simulada) return { memLivreGb: medirMemoria(fonte, opcoes), processos };
  try {
    // Com pouca memória o tasklist demora, e a contagem é só informativa: a decisão não fica esperando por ela.
    const saida = execFileSync("tasklist", ["/FO", "CSV", "/NH"], { encoding: "utf8", timeout: 10_000 });
    for (const linha of saida.split(/\r?\n/)) {
      const nome = (linha.split(",")[0] ?? "").replace(/"/g, "").toLowerCase();
      if (nome === "claude.exe") processos.claude++;
      else if (nome.startsWith("codex")) processos.codex++;
      else if (nome === "agy.exe") processos.agy++;
    }
  } catch { /* fora do Windows, ou sem resposta: a contagem fica como está */ }
  return { memLivreGb: medirMemoria(fonte, opcoes), processos };
}

// Referência de uma IA externa (politicas.referencias_ia): decide como um papel daquela IA, sem ser papel.
export function referenciaDaIA(manifesto, ia) {
  const refs = manifesto?.politicas?.referencias_ia ?? {};
  if (!Object.hasOwn(refs, ia)) throw new Error(`IA sem referência: ${ia || "(vazio)"} (use --ia ${Object.keys(refs).join(", ")})`);
  return { ...refs[ia], id: `referencia-${ia}`, fornecedor: ia };
}

const esteArquivo = fileURLToPath(import.meta.url);

// Monta `uso` a partir das flags (a IA sem flag fica ausente, ou seja, desconhecida).
const TIPO_LONGO = { antigravity: "semana", codex: "dia", copilot: "mes" };
export function usoDasFlags(valores, agora = new Date()) {
  const ias = {};
  const janelas = (ia) => (ias[ia] ??= { erro: null, janelas: [] }).janelas;
  const nova = (nome, usado, tipo) => ({ nome, usado, renova_em: null, renova_em_estimado: false, tipo });
  if (valores.claude !== null) janelas("claude").push(nova("semana", valores.claude, "semana"));
  if (valores["claude-5h"] !== null) janelas("claude").push(nova("5h", valores["claude-5h"], "5h"));
  if (valores.fable !== null) janelas("claude").push(nova("fable", valores.fable, "modelo"));
  for (const ia of Object.keys(TIPO_LONGO)) if (valores[ia] !== null) janelas(ia).push(nova(TIPO_LONGO[ia], valores[ia], TIPO_LONGO[ia]));
  return { lido_em: agora.toISOString(), ias };
}

// As flags aceitas, e se levam valor.
const FLAGS = new Map([
  ...["--papel", "--ambiente", "--ia", "--uso-arquivo", "--espera-memoria-s", "--intervalo-ms", ...COTAS.map((c) => `--uso-${c}`)].map((f) => [f, true]),
  ["--externo-indisponivel", false],
]);
// O primeiro argumento que o portão não conhece, com o motivo, ou null. Ignorado em silêncio, um --externo-indisponivel ou um
// --uso-* digitado errado faria a decisão sair como se a IA respondesse ou a cota estivesse livre.
function argumentoErrado(args) {
  const vistas = new Set();
  for (let i = 0; i < args.length; i += 1) {
    const levaValor = FLAGS.get(args[i]);
    if (levaValor === undefined) return `${args[i]}: flag não reconhecida; use ${[...FLAGS.keys()].join(", ")}, com o valor separado por espaço`;
    if (vistas.has(args[i])) return `${args[i]}: flag repetida`;
    vistas.add(args[i]);
    // A flag sem valor é acusada adiante, com a mensagem dela.
    if (levaValor && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) i += 1;
  }
  return null;
}

if (ehPrincipal(import.meta.url)) {
  const args = process.argv.slice(2);
  const errado = argumentoErrado(args);
  if (errado) {
    console.error(errado);
    process.exit(1);
  }
  const valor = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const numero = (flag) => {
    if (!args.includes(flag)) return null;
    const v = valor(flag);
    const n = v === undefined || v.trim() === "" || v.startsWith("--") ? NaN : Number(v);
    if (!Number.isFinite(n)) {
      console.error(`${flag}: informe uma fração entre 0 e 1`);
      process.exit(1);
    }
    // Uso fora de 0..1 (83 em vez de 0,83): erro na stderr e nenhuma decisão no stdout (o motivo da decisão é um conjunto fechado).
    if (n < 0 || n > 1) {
      console.error(`${flag}: uso inválido (${n}); informe uma fração entre 0 e 1`);
      process.exit(2);
    }
    return n;
  };
  const sede = join(dirname(esteArquivo), "..");
  const manifesto = JSON.parse(readFileSync(join(sede, "manifesto.json"), "utf8"));
  const { politicas } = manifesto;
  const ia = args.includes("--ia") ? valor("--ia") ?? "" : undefined;
  if (ia !== undefined && (args.includes("--papel") || args.includes("--ambiente"))) {
    console.error("--ia não se mistura com --papel nem com --ambiente");
    process.exit(1);
  }
  const id = valor("--papel");
  if (ia === undefined && !id) {
    console.error("informe --papel <id> ou --ia <ia>");
    process.exit(1);
  }
  // --ambiente <id> procura o papel na equipe do ambiente (par ambiente+id); sem ele, só o maestro.
  const ambiente = args.includes("--ambiente") ? valor("--ambiente") ?? "" : undefined;
  if (ambiente !== undefined && (ambiente.trim() === "" || ambiente.startsWith("--"))) {
    console.error("informe --ambiente <id>");
    process.exit(1);
  }
  let papel;
  try {
    papel = ia === undefined ? papelNoAmbiente(manifesto, id, ambiente) : referenciaDaIA(manifesto, ia);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  // --espera-memoria-s N: se a recusa for SÓ por memória (com memória folgada a decisão rodaria), remede a cada
  // --intervalo-ms até cruzar o piso ou esgotar N s (quedas curtas, como a de um agente que encerrou). O piso não muda;
  // sem cruzar, a recusa é mantida. Padrão 0 = sem espera. Duração real: N s + a medição em curso (~0,6 s cada) + uma
  // última medição. Recusa por cota ou uso inválido sai na hora.
  const numeroNaoNegativo = (flag, padrao) => {
    if (!args.includes(flag)) return padrao;
    const n = Number(valor(flag));
    if (!Number.isFinite(n) || n < 0 || valor(flag).trim() === "") { console.error(`${flag}: informe um número >= 0`); process.exit(1); }
    return n;
  };
  const esperaS = numeroNaoNegativo("--espera-memoria-s", 0);
  const intervaloMs = numeroNaoNegativo("--intervalo-ms", 2000);
  let fonte;
  try { fonte = fonteMemoria(); } catch (e) { console.error(e.message); process.exit(1); }
  const valores = Object.fromEntries(COTAS.map((c) => [c, numero(`--uso-${c}`)]));
  const indisponivel = args.includes("--externo-indisponivel") ? papel.fornecedor : null;
  let uso = usoDasFlags(valores);
  if (args.includes("--uso-arquivo")) {
    const externas = ["antigravity", "codex", "copilot"].filter((c) => valores[c] !== null);
    if (externas.length) {
      console.error(`--uso-arquivo não se mistura com --uso-${externas.join(", --uso-")}: o arquivo já traz as outras IAs`);
      process.exit(1);
    }
    const caminho = valor("--uso-arquivo");
    if (caminho === undefined || caminho.trim() === "" || caminho.startsWith("--")) {
      console.error("--uso-arquivo: informe o caminho do uso.json (por exemplo estado/uso.json)");
      process.exit(1);
    }
    let doArquivo;
    try {
      doArquivo = JSON.parse(readFileSync(caminho, "utf8"));
      if (!doArquivo || typeof doArquivo !== "object" || typeof doArquivo.ias !== "object" || doArquivo.ias === null) throw new Error("sem ias");
    } catch {
      console.error(`--uso-arquivo: não consegui ler ${caminho} (rode node scripts/uso.mjs)`);
      process.exit(1);
    }
    // O Claude vem só das flags (a cota lida no app); o que o arquivo trouxer de Claude é ignorado.
    const { claude: _ignorado, ...externasDoArquivo } = doArquivo.ias;
    uso = { lido_em: doArquivo.lido_em, ias: { ...externasDoArquivo, ...(uso.ias.claude ? { claude: uso.ias.claude } : {}) } };
  }
  const decide = (memLivreGb) => decidir({ memLivreGb, papel, uso, indisponivel }, politicas);
  const detalheMemoria = (m) => `memória livre ${m.toFixed(1)} GB abaixo de ${politicas.memoria_minima_gb} GB`;
  const t0 = Date.now();
  let medido = medir(fonte);
  let medicoes = 1; // os testes contam medições em vez de cronometrar: o tasklist leva segundos com a máquina carregada
  let r = decide(medido.memLivreGb);
  // Memória baixa só justifica esperar se, com memória folgada, a decisão rodaria. Se cota ou uso inválido também
  // recusam, a recusa real sai na hora.
  if (r.motivo === "memoria") {
    const folgada = decide(Infinity);
    if (!folgada.rodar) r = { ...folgada, memoriaTambemAbaixo: true };
  }
  while (r.motivo === "memoria" && (Date.now() - t0) / 1000 < esperaS) {
    dorme(intervaloMs);
    medido = medir(fonte);
    medicoes++;
    r = decide(medido.memLivreGb);
  }
  if (r.motivo === "memoria") r = { ...r, detalhe: detalheMemoria(medido.memLivreGb), recusaPorMemoria: true };
  const esperouS = Math.round((Date.now() - t0) / 100) / 10;
  console.log(JSON.stringify({ ...r, ...medido, esperouS, medicoes, ...(fonte.simulada ? { memoriaSimulada: true } : {}) }));
  process.exit(r.rodar ? 0 : 1);
}
