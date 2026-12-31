// Registro de delegações: uma linha de CSV por delegação.
// Uso: node scripts/registro.mjs anotar --papel <id> --ia <ia> --modelo <m> --esforco <e> --resultado <ok|falhou|reserva|parado> --custo <texto|desconhecido; ver abaixo> --chamador <id de quem delegou> --sessao <rodada> [--ambiente <id>]
//      node scripts/registro.mjs conferir [AAAA-MM]   (lista as linhas fora do degrau; sai com 1 se houver)
// custo: partes separadas por ";" ou espaço. falhou, reserva e parado exigem motivo=<texto sem espaço nem ;, começando por
//      letra ou número>; --ia antigravity ou codex (agy, google e gemini* contam como antigravity; openai, gpt* e codex*
//      como codex; maiúsculas não importam) exige um, e só um, cota=<antes>><depois> ou cota=desconhecida, em qualquer resultado.
//      A cota é a da janela semanal, em porcentagem de 0 a 100 (uma casa); no Antigravity, a do grupo Gemini.
//      Ex.: --custo "39526 tokens; motivo=429-credito; cota=12,3>15,1". Entre aspas, para o shell não ler o ">".
// Grava em <sede>/registro/delegacoes/AAAA-MM.csv; a sede vem do caminho deste script, nunca do cwd.
import { appendFileSync, existsSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ehPrincipal } from "./principal.mjs";
import { papeisDoAmbiente, papelNoAmbiente } from "./papeis-ambiente.mjs";

// chamador e sessao fazem o registro provar os degraus da hierarquia e separar rodadas paralelas.
export const COLUNAS = ["data", "papel", "ia", "modelo", "esforco", "resultado", "custo", "chamador", "sessao"];
export const RESULTADOS = ["ok", "falhou", "reserva", "parado"];
const OBRIGATORIAS = ["papel", "ia", "modelo", "resultado", "custo", "chamador", "sessao"];

// O motivo de uma falha e o gasto de cota vão em custo, sem coluna própria.
const SEM_OK = ["falhou", "reserva", "parado"];
// Só para a exigência de cota (a linha grava o que veio): nome de fornecedor, de CLI ou de modelo vale pela IA.
const APELIDOS_IA = [["antigravity", /^(antigravity$|agy$|google$|gemini)/], ["codex", /^(openai$|codex|gpt)/]];
const MOTIVO = /(^|[;\s])motivo=[\p{L}\p{N}]/u;
const CHAVE_COTA = /(^|[;\s])cota=/g;
const PERCENTUAL = String.raw`(100([.,]0)?|\d{1,2}([.,]\d)?)`;
const COTA = new RegExp(String.raw`(^|[;\s])cota=(desconhecida|${PERCENTUAL}>${PERCENTUAL})(?=$|[;\s])`);

const esteArquivo = fileURLToPath(import.meta.url);
const SEDE = join(dirname(esteArquivo), "..");

export function escapar(v) {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function linhaCsv(campos) {
  return campos.map(escapar).join(",") + "\n";
}

const p2 = (n) => String(n).padStart(2, "0");
// Um arquivo por mês, na hora local (a mesma da coluna data).
export const mesDoArquivo = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;

// ISO local com offset, ex.: 2027-01-05T09:05:07-03:00
export function isoLocal(d) {
  const off = -d.getTimezoneOffset();
  const sinal = off < 0 ? "-" : "+";
  const a = Math.abs(off);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}${sinal}${p2(Math.floor(a / 60))}:${p2(a % 60)}`;
}

const FLAGS = ["papel", "ia", "modelo", "esforco", "resultado", "custo", "chamador", "sessao", "ambiente"];

// Planilhas leem =, +, - e @ no início como fórmula.
const contraFormula = (v) => (/^[=+\-@]/.test(v) ? "'" + v : v);

// Membro de equipe de ambiente: os ids se repetem entre ambientes, então papel e chamador da equipe vão para a linha como
// <ambiente>/<id>; o maestro fica sem prefixo. O manifesto vem da sede (ou do teste).
function lerJson(arquivo) {
  return existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : null;
}
function qualificar(v, raiz, contexto) {
  for (const k of ["papel", "chamador"]) if (v[k].includes("/")) throw new Error(`--${k} com "/": use --ambiente <id> e o id puro`);
  if (v.ambiente === undefined) {
    // Id que só existe numa equipe, sem --ambiente, é recusado, como no portão. Sem manifesto na raiz, nada a conferir.
    const manifesto = contexto.manifesto ?? lerJson(join(raiz, "manifesto.json"));
    if (manifesto && !(manifesto.papeis ?? []).some((p) => p.id === v.papel)) papelNoAmbiente(manifesto, v.papel);
    return v;
  }
  if (typeof v.ambiente !== "string" || v.ambiente === "") throw new Error("informe --ambiente <id>");
  const manifesto = contexto.manifesto ?? lerJson(join(raiz, "manifesto.json"));
  if (!manifesto) throw new Error("--ambiente: manifesto.json da sede não encontrado");
  papelNoAmbiente(manifesto, v.papel, v.ambiente);
  const amb = manifesto.ambientes.find((a) => a.id === v.ambiente);
  if (!papeisDoAmbiente(amb).includes(v.chamador)) throw new Error(`chamador ${v.chamador} não é do ambiente ${v.ambiente} nem o maestro`);
  const q = (id) => (id === "maestro" ? id : `${v.ambiente}/${id}`);
  return { ...v, papel: q(v.papel), chamador: q(v.chamador) };
}

// Diz de uma vez tudo o que falta em --custo; o exemplo traz tudo o que aquela ia e aquele resultado exigem.
function checarCusto({ ia, resultado, custo }) {
  const nome = ia.toLowerCase();
  const exigencias = [
    { chave: "motivo=", vale: SEM_OK.includes(resultado), tem: MOTIVO, exemplo: "motivo=429-credito",
      regra: `resultado ${resultado} exige motivo=<texto sem espaço nem ;, começando por letra ou número>` },
    { chave: "cota=", vale: APELIDOS_IA.some(([, grafia]) => grafia.test(nome)), tem: COTA, exemplo: "cota=12,3>15,1",
      regra: `ia ${ia} exige cota=<antes>><depois> (0 a 100, uma casa) ou cota=desconhecida` },
  ].filter((e) => e.vale);
  const faltam = exigencias.filter((e) => !e.tem.test(custo));
  if (!faltam.length) return;
  const exemplo = ["39526 tokens", ...exigencias.map((e) => e.exemplo)].join("; ");
  throw new Error(`--custo sem ${faltam.map((e) => e.chave).join(" e sem ")}: ${faltam.map((e) => e.regra).join("; ")} (ex.: --custo "${exemplo}")`);
}

export function anotar(opcoes, raiz = SEDE, agora = new Date(), contexto = {}) {
  const o = opcoes ?? {};
  for (const k of Object.keys(o)) {
    if (!FLAGS.includes(k)) throw new Error(`flag desconhecida: --${k}`);
  }
  const v = {};
  for (const k of FLAGS) v[k] = typeof o[k] === "string" ? o[k].trim() : o[k];
  for (const k of OBRIGATORIAS) {
    if (typeof v[k] !== "string" || v[k] === "") throw new Error(`falta --${k}`);
  }
  if (!RESULTADOS.includes(v.resultado)) {
    throw new Error(`--resultado inválido: "${v.resultado}" (use ${RESULTADOS.join("|")})`);
  }
  // Quebra de linha ou controle numa flag forjaria linhas do CSV (o conferir lê por linha).
  for (const k of FLAGS) {
    if (typeof v[k] === "string" && /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(v[k])) throw new Error(`--${k} com caractere de controle ou quebra de linha`);
  }
  if ((v.custo.match(CHAVE_COTA) ?? []).length > 1) throw new Error("--custo com mais de um cota=: informe um só");
  checarCusto(v);
  const esforco = v.esforco === undefined || v.esforco === "-" ? "" : v.esforco;
  Object.assign(v, qualificar(v, raiz, contexto));
  const dir = join(raiz, "registro", "delegacoes");
  const arquivo = join(dir, `${mesDoArquivo(agora)}.csv`);
  mkdirSync(dir, { recursive: true });
  // Cabeçalho atômico: arquivo temporário completo + link duro. O arquivo do mês nasce já com o cabeçalho.
  const tmp = join(dir, `.cabecalho-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  try {
    writeFileSync(tmp, linhaCsv(COLUNAS), { flag: "wx", encoding: "utf8" });
    try {
      linkSync(tmp, arquivo);
    } catch (e) {
      if (e.code !== "EEXIST") throw e; // outro processo já criou o arquivo, com cabeçalho
    }
  } finally {
    try { unlinkSync(tmp); } catch {}
  }
  const linha = linhaCsv([isoLocal(agora), ...[v.papel, v.ia, v.modelo, esforco, v.resultado, v.custo, v.chamador, v.sessao].map(contraFormula)]);
  appendFileSync(arquivo, linha, "utf8");
  return { arquivo, linha };
}

// Lê um CSV simples (aspas duplas com "" dentro).
function campos(linha) {
  const out = []; let cur = ""; let q = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (q) { if (c === '"' && linha[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out;
}

// Linhas fora do degrau: o chamador tem de ser o superior direto (reports_to) do papel. Papel retirado (papeis_retirados)
// só é lido aqui, para o histórico. O Maestro é chamado pelo fundador. Linha sem chamador não prova nada e entra na lista.
export function conferir(arquivo, manifesto) {
  const sup = Object.fromEntries([...(manifesto.papeis_retirados ?? []), ...manifesto.papeis].map((p) => [p.id, p.reports_to ?? "fundador"]));
  const [cab, ...linhas] = readFileSync(arquivo, "utf8").split(/\r?\n/).filter((l) => l !== "");
  const ix = Object.fromEntries(campos(cab ?? "").map((c, i) => [c, i]));
  if (ix.data === undefined || ix.papel === undefined) throw new Error(`${arquivo}: sem o cabeçalho do registro`);
  const fora = [];
  for (const l of linhas) {
    const c = campos(l);
    const papel = c[ix.papel]; const chamador = ix.chamador === undefined ? "" : (c[ix.chamador] ?? "");
    if (!chamador) { fora.push(`${c[ix.data]} ${papel}: sem chamador (linha não prova o degrau)`); continue; }
    if (papel.includes("/")) {
      const erro = degrauDaEquipe(papel, chamador, manifesto);
      if (erro) fora.push(`${c[ix.data]} ${erro}`);
      continue;
    }
    if (sup[papel] !== chamador) fora.push(`${c[ix.data]} ${papel} chamado por ${chamador}; o degrau de cima é ${sup[papel] ?? "desconhecido"}`);
  }
  return fora;
}

// Linha de membro de equipe (<ambiente>/<id>): o degrau de cima é o reports_to dele e, no revisor, também os líderes
// de chamado_por, todos do mesmo ambiente (o maestro fica sem prefixo).
function degrauDaEquipe(papel, chamador, manifesto) {
  const partes = papel.split("/");
  if (partes.length !== 2 || !partes[0] || !partes[1]) return `${papel}: formato ambiente/id inválido`;
  const [ambId, id] = partes;
  const amb = (manifesto.ambientes ?? []).find((a) => a.id === ambId);
  if (!amb) return `${papel}: ambiente desconhecido: ${ambId}`;
  const membro = (amb.equipe ?? []).find((x) => x.id === id);
  if (!membro) return `${papel}: papel ${id} não é do ambiente ${ambId}`;
  const q = (x) => (x === "maestro" ? x : `${ambId}/${x}`);
  const acima = [membro.reports_to, ...(membro.chamado_por ?? [])].map(q);
  return acima.includes(chamador) ? null : `${papel} chamado por ${chamador}; o degrau de cima é ${acima.join(" ou ")}`;
}

function lerFlags(args) {
  const o = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith("--")) throw new Error(`argumento inesperado: ${a}`);
    const k = a.slice(2);
    const v = args[i + 1];
    if (v === undefined || (v.startsWith("--") && v.length > 2)) o[k] = "";
    else { o[k] = v; i++; }
  }
  return o;
}

if (ehPrincipal(import.meta.url)) {
  const [cmd, ...resto] = process.argv.slice(2);
  try {
    if (cmd === "conferir") {
      const mes = resto[0] ?? mesDoArquivo(new Date());
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Error(`conferir pede o mês no formato AAAA-MM (${mes})`);
      const arq = join(SEDE, "registro", "delegacoes", `${mes}.csv`);
      if (!existsSync(arq)) throw new Error(`sem registro para ${mes}`);
      const fora = conferir(arq, JSON.parse(readFileSync(join(SEDE, "manifesto.json"), "utf8")));
      for (const f of fora) console.log(f);
      console.log(fora.length ? `${fora.length} linha(s) fora do degrau ou sem prova` : "todas as linhas no degrau");
      process.exit(fora.length ? 1 : 0);
    }
    if (cmd !== "anotar") throw new Error("uso: node scripts/registro.mjs anotar --papel <id> --ia <ia> --modelo <m> --esforco <e> --resultado <ok|falhou|reserva|parado> --custo <texto|desconhecido> --chamador <id de quem delegou> --sessao <rodada>. Em --custo, entre aspas: motivo=<texto> em falhou|reserva|parado; cota=<antes>><depois> ou cota=desconhecida em antigravity|codex (ex.: \"motivo=429; cota=12,3>15,1\")");
    const f = lerFlags(resto);
    const { arquivo } = anotar(f);
    console.log(`anotado em ${arquivo}`);
  } catch (e) {
    console.error(`registro: ${e.message}`);
    process.exit(2);
  }
}
