// Escrita tudo ou nada da geração por ambiente, com diário de volta. Cada rodada anota em <ambiente>/.sede-volta/<carimbo>/
// diario.json o passo que vai dar antes de dar; com ele, uma falha volta sozinha e `ambientes desfazer` devolve o que estava
// lá, byte a byte. Nada é sobrescrito nem apagado sem conferir antes se ainda é o arquivo lido no pré-voo.
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync,
  renameSync, rmdirSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

const VOLTA = ".sede-volta";
const CARIMBO = /^\d{13}-[a-f0-9-]{36}$/;
const TEMPORARIO = /^\.sede-tmp-\d+-[a-f0-9-]{36}$/;
const ALVO = /^(?:AGENTS\.md|CLAUDE\.md|\.claude\/regras-do-pedido\.md|\.claude\/agents\/[^/\\:]+\.md)$/i;
const SHA256 = /^[a-f0-9]{64}$/;
export const REGRAS_PEDIDO = ".claude/regras-do-pedido.md";
// Nos agentes, a marca é a primeira linha depois da frontmatter. Nos demais arquivos, é a primeira linha.
export const MARCA = "<!-- gerado pela sede (scripts/gerar.mjs): não edite; refaça com node scripts/gerar.mjs ambientes -->";
// Só CLAUDE e AGENTS com o sufixo de preservado. Caixa indiferente: o Windows não distingue caixa no disco.
export const PRESERVADO = /^(?:CLAUDE|AGENTS)\.preservado(?:-\d+)?\.md$/i;
// Ganchos só de teste: antesDeOperacao pode lançar um erro de sistema antes da operação real.
export const ganchos = { antesDeOperacao: null };
const OCUPADO = ["EPERM", "EBUSY", "EACCES"];
const esperarMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Até 3 tentativas, com 100 ms de espera, para o que um antivírus ou um programa aberto segura por instantes.
export function comTentativas(caminho, operacao) {
  for (let t = 1; ; t += 1) {
    try {
      ganchos.antesDeOperacao?.(caminho);
      return operacao();
    } catch (e) {
      if (!OCUPADO.includes(e.code)) throw e;
      if (t === 3) throw new Error(`feche o programa que usa ${caminho} e rode de novo`, { cause: e });
      esperarMs(100);
    }
  }
}
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const mesmoCaminho = (a, b) => a.toLowerCase() === b.toLowerCase();

export function lstatOuNull(caminho) {
  try { return lstatSync(caminho); } catch (e) {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    throw e;
  }
}

export function pastaSegura(caminho) {
  const st = lstatOuNull(caminho);
  if (!st) return false;
  if (st.isSymbolicLink() || !mesmoCaminho(realpathSync.native(caminho), resolve(caminho))) {
    throw new Error(`link ou junção recusado: ${caminho}`);
  }
  if (!st.isDirectory()) throw new Error(`não é pasta: ${caminho}`);
  return true;
}

function arquivoComum(st, caminho) {
  if (st.isSymbolicLink() || !st.isFile() || st.nlink !== 1) {
    throw new Error(`link, link físico (hard link) ou arquivo irregular recusado: ${caminho}`);
  }
}

const dadosStat = ({ dev, ino, size, mtimeMs }) => ({ dev, ino, size, mtimeMs });
const mesmosDados = (a, b) => a && b && Object.keys(b).every((k) => a[k] === b[k]);

// O lstat recusa links antes de abrir. O fstat vincula os bytes lidos ao arquivo aberto.
export function instantaneo(caminho) {
  const antes = lstatOuNull(caminho);
  if (!antes) return null;
  arquivoComum(antes, caminho);
  const fd = openSync(caminho, "r");
  try {
    const st = fstatSync(fd);
    arquivoComum(st, caminho);
    const dados = dadosStat(st);
    const bytes = readFileSync(fd);
    const depois = lstatOuNull(caminho);
    if (!depois || !mesmosDados(antes, dados) || !mesmosDados(fstatSync(fd), dados) || !mesmosDados(depois, dados)) {
      throw new Error(`mudou durante a leitura: ${caminho}`);
    }
    return { ...dados, sha256: sha256(bytes), bytes };
  } finally {
    closeSync(fd);
  }
}

function conferir(caminho, esperado, marcado, posicao) {
  const atual = instantaneo(caminho);
  if (!mesmosDados(atual, esperado) || (posicao && !marcado(atual.bytes, posicao))) {
    throw new Error(`mudou depois do pré-voo: ${caminho}`);
  }
  return atual;
}

function conferirAusente(caminho) {
  if (lstatOuNull(caminho)) throw new Error(`mudou depois do pré-voo (surgiu um destino): ${caminho}`);
}

function pastaDosArquivos(dir, rel) {
  if (!pastaSegura(dir)) throw new Error(`pasta ausente: ${dir}`);
  if (/^\.claude\//i.test(rel)) {
    for (const trecho of [".claude", ".claude/agents"]) {
      if (!pastaSegura(join(dir, trecho))) throw new Error(`pasta ausente: ${join(dir, trecho)}`);
    }
  }
}

function pastaDoDiario(dir, pasta) {
  for (const p of [dir, dirname(pasta), pasta]) {
    if (!pastaSegura(p)) throw new Error(`pasta do diário ausente: ${p}`);
  }
}

function gravar(dir, pasta, diario) {
  pastaDoDiario(dir, pasta);
  const novo = join(pasta, "diario.novo");
  comTentativas(novo, () => writeFileSync(novo, JSON.stringify(diario, null, 2) + "\n", { flag: "wx", flush: true }));
  comTentativas(novo, () => renameSync(novo, join(pasta, "diario.json")));
}

export function diariosDoAmbiente(dir, id) {
  if (!pastaSegura(dir) || !pastaSegura(join(dir, VOLTA))) return [];
  const diarios = [];
  for (const nome of readdirSync(join(dir, VOLTA)).sort().reverse()) {
    if (!CARIMBO.test(nome)) continue;
    const pasta = join(dir, VOLTA, nome);
    pastaDoDiario(dir, pasta);
    const arquivo = instantaneo(join(pasta, "diario.json"));
    // Queda antes da primeira gravação só pode deixar o diretório e o diário provisório.
    if (!arquivo && readdirSync(pasta).some((arq) => arq !== "diario.novo")) {
      throw new Error(`diário ausente em ${pasta}; há arquivos de volta sem inventário`);
    }
    let diario;
    if (arquivo) {
      try { diario = JSON.parse(arquivo.bytes.toString("utf8")); } catch (e) { throw new Error(`diário corrompido (JSON inválido: ${e.message}): ${join(pasta, "diario.json")}`); }
    } else diario = {
      versao: 1, ambiente: id, concluido: false, desfeito: false, passos: [], pastasCriadas: [],
    };
    if (diario.versao !== 1 || diario.ambiente !== id || !Array.isArray(diario.passos)
        || !Array.isArray(diario.pastasCriadas) || typeof diario.concluido !== "boolean" || typeof diario.desfeito !== "boolean") {
      throw new Error(`diário inválido: ${pasta}`);
    }
    diarios.push({ dir, pasta, diario });
  }
  return diarios;
}

function caminhosDoPasso(dir, pasta, { tipo, rel, aux, assinatura, posicao }) {
  const preservavel = rel === "AGENTS.md" || rel === "CLAUDE.md";
  const raiz = preservavel || rel === REGRAS_PEDIDO;
  const originalSemMarca = preservavel && tipo === "mover" && posicao === undefined;
  if (!ALVO.test(rel) || !["temporario", "mover", "publicar"].includes(tipo)
    || !SHA256.test(assinatura?.sha256 ?? "") || (!originalSemMarca && posicao !== (raiz ? "raiz" : "agente"))) {
    throw new Error(`diário inválido (passo sem caminho, assinatura ou marca válida): ${pasta}`);
  }
  if (tipo === "mover") {
    if (/^arquivo-\d+$/.test(aux)) return [join(dir, rel), join(pasta, aux)];
    if (PRESERVADO.test(aux) && !rel.includes("/")) return [join(dir, rel), join(dir, aux)];
  } else if (TEMPORARIO.test(aux)) {
    return [join(dir, rel), join(dir, dirname(rel), aux)];
  }
  throw new Error(`destino inválido no diário: ${pasta}`);
}

function removerPastaVazia(pasta) {
  try { rmdirSync(pasta); } catch (e) { if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(e.code)) throw e; }
}

// Devolução: o destino é um link do arquivo guardado; a conferência do conteúdo é refeita antes de tirar o outro nome.
function desligarOriginal(aux, alvo, passo, marcado) {
  const a = lstatOuNull(aux);
  const b = lstatOuNull(alvo);
  if (!a || !b || a.dev !== b.dev || a.ino !== b.ino || a.nlink !== 2) throw new Error(`mudou durante a devolução: ${alvo}`);
  const bytes = readFileSync(alvo);
  if (sha256(bytes) !== passo.assinatura.sha256 || (passo.posicao && !marcado(bytes, passo.posicao))) {
    throw new Error(`mudou durante a devolução: ${alvo}`);
  }
  comTentativas(aux, () => unlinkSync(aux));
}

// O link para o destino foi feito e apagar o outro nome falhou. O diário prova que o estado é nosso quando os dois
// caminhos do passo são o mesmo arquivo (dev+ino), com exatamente dois nomes (nlink 2) e o conteúdo com a assinatura do passo.
// Só nesse caso o nome auxiliar é apagado aqui; qualquer outro link físico segue recusado por arquivoComum.
function terminarDoisNomes(alvo, aux, passo, marcado) {
  const a = lstatOuNull(alvo);
  const b = lstatOuNull(aux);
  if (!a || !b || a.isSymbolicLink() || b.isSymbolicLink() || !a.isFile() || !b.isFile()
    || a.dev !== b.dev || a.ino !== b.ino || a.nlink !== 2 || b.nlink !== 2) return;
  const bytes = readFileSync(alvo);
  if (sha256(bytes) !== passo.assinatura.sha256 || (passo.posicao && !marcado(bytes, passo.posicao))) return;
  comTentativas(aux, () => unlinkSync(aux));
}

// Cada pasta entre a do ambiente e o arquivo é conferida antes de qualquer passo: link ou junção é recusado.
function niveisSeguros(dir, rel) {
  let atual = dir;
  for (const parte of rel.split("/").slice(0, -1)) {
    atual = join(atual, parte);
    if (!pastaSegura(atual)) return;
  }
}

// Verifica toda a volta em memória, antes do primeiro passo: cada destino recuperado pode ocupar o lugar que um passo posterior
// vai liberar. A única escrita aqui é a de terminarDoisNomes, que apaga um nome auxiliar já provado nosso.
function planoDeVolta({ dir, pasta, diario }, marcado, avisos) {
  const estado = new Map();
  const ler = (caminho) => {
    if (!estado.has(caminho)) estado.set(caminho, instantaneo(caminho));
    return estado.get(caminho);
  };
  const verificar = (arquivo, caminho, passo, assinatura = passo.assinatura) => {
    if (!mesmosDados(arquivo, assinatura) || (passo.posicao && !marcado(arquivo.bytes, passo.posicao))) {
      throw new Error(`mudou ou falta arquivo do diário: ${caminho}`);
    }
  };
  const volta = [];
  const restantes = diario.restantes ?? diario.passos.length;
  if (!Number.isInteger(restantes) || restantes < 0 || restantes > diario.passos.length
    || diario.pastasCriadas.some((rel) => ![".claude", ".claude/agents"].includes(rel))) {
    throw new Error(`diário inválido: ${pasta}`);
  }
  for (let i = restantes - 1; i >= 0; i--) {
    const passo = diario.passos[i];
    const [alvo, aux] = caminhosDoPasso(dir, pasta, passo);
    niveisSeguros(dir, passo.rel);
    const incerto = i === restantes - 1 && (diario.restantes !== undefined || !diario.concluido);
    let acao;
    if (passo.tipo !== "temporario") terminarDoisNomes(alvo, aux, passo, marcado);
    if (passo.tipo === "mover") {
      const original = ler(aux);
      if (original) {
        verificar(original, aux, passo);
        if (ler(alvo)) throw new Error(`mudou o destino da restauração: ${alvo}`);
        estado.set(aux, null);
        estado.set(alvo, original);
        acao = () => {
          conferir(aux, passo.assinatura, marcado, passo.posicao);
          conferirAusente(alvo);
          comTentativas(aux, () => linkSync(aux, alvo));
          desligarOriginal(aux, alvo, passo, marcado);
        };
      } else if (incerto) verificar(ler(alvo), alvo, passo);
      else verificar(original, aux, passo);
    } else {
      const caminho = passo.tipo === "publicar" ? alvo : aux;
      const arquivo = ler(caminho);
      if (arquivo) {
        // Uma queda durante a escrita pode deixar um temporário incompleto, antes da publicação.
        const dono = passo.tipo === "temporario" && incerto
          ? passo.dono ?? (arquivo.size === 0 ? { dev: arquivo.dev, ino: arquivo.ino } : null)
          : null;
        if (dono) {
          if (!mesmosDados(arquivo, dono)) throw new Error(`mudou o temporário do diário: ${caminho}`);
        } else verificar(arquivo, caminho, passo);
        estado.set(caminho, null);
        acao = () => {
          conferir(caminho, dono ?? passo.assinatura, marcado, dono ? null : passo.posicao);
          comTentativas(caminho, () => unlinkSync(caminho));
        };
      } else if (!incerto && passo.tipo === "publicar") avisos.push(`publicação concluída que já não existe, nada a remover: ${caminho}`);
    }
    volta.push({ i, acao });
  }
  return volta;
}

export function desfazerDiario(item, marcado) {
  const { dir, pasta, diario } = item;
  const avisos = [];
  const volta = planoDeVolta(item, marcado, avisos);
  const provisorio = join(pasta, "diario.novo");
  if (instantaneo(provisorio)) unlinkSync(provisorio);
  for (const { i, acao } of volta) {
    diario.restantes = i + 1;
    gravar(dir, pasta, diario);
    acao?.();
  }
  diario.restantes = 0;
  for (const rel of [...diario.pastasCriadas].reverse()) {
    const caminho = join(dir, rel);
    if (pastaSegura(caminho)) removerPastaVazia(caminho);
  }
  diario.desfeito = true;
  gravar(dir, pasta, diario);
  return avisos;
}

function garantirPasta(caminho, criadas) {
  if (pastaSegura(caminho)) return;
  garantirPasta(dirname(caminho), criadas);
  mkdirSync(caminho);
  criadas.push(caminho);
  pastaSegura(caminho);
}

// O lote inteiro foi planejado sem escrita. Cada ambiente mantém seus próprios arquivos de volta.
export function transacionar(planos, marcado, passoDeTeste) {
  const criadas = [];
  const items = [];
  const movimentos = [];
  const publicacoes = [];
  try {
    for (const { amb, dir, arquivos, movidos, ultimoCarimbo } of planos) {
      const novos = arquivos.filter((a) => a.categoria !== "MANTIDO");
      if (!novos.length && !movidos.length) continue;
      const carimbo = `${Math.max(Date.now(), ultimoCarimbo + 1)}-${randomUUID()}`;
      const pasta = join(dir, VOLTA, carimbo);
      garantirPasta(pasta, criadas);
      const diario = {
        versao: 1, ambiente: amb.id, concluido: false, desfeito: false,
        pastasCriadas: [], passos: [],
      };
      items.push({ dir, pasta, diario });
      gravar(dir, pasta, diario);
      for (const rel of [".claude", ".claude/agents"]) {
        const destino = join(dir, rel);
        if (pastaSegura(destino)) continue;
        diario.pastasCriadas.push(rel);
        gravar(dir, pasta, diario);
        garantirPasta(destino, criadas);
      }
      const registrar = (evento, executar) => {
        pastaDosArquivos(dir, evento.rel);
        diario.passos.push(evento);
        gravar(dir, pasta, diario);
        let mudou = false;
        try {
          executar(() => { mudou = true; });
        } catch (e) {
          if (!mudou) {
            diario.passos.pop();
            try { gravar(dir, pasta, diario); } catch (g) { throw new AggregateError([e, g], `diário sem o passo não executado: ${g.message}`); }
            passoDeTeste?.({ tipo: "passo-desfeito", rel: evento.rel, dir });
          }
          throw e;
        }
      };
      const prontos = novos.map((a, i) => {
        const aux = `.sede-tmp-${i + 1}-${carimbo.slice(14)}`;
        const evento = { tipo: "temporario", rel: a.rel, aux, assinatura: { sha256: sha256(a.conteudo) }, posicao: a.posicao };
        registrar(evento, (mudou) => {
          const temporario = caminhosDoPasso(dir, pasta, evento)[1];
          const fd = openSync(temporario, "wx");
          mudou();
          try {
            const { dev, ino } = fstatSync(fd);
            evento.dono = { dev, ino };
            gravar(dir, pasta, diario);
            writeFileSync(fd, a.conteudo, { flush: true });
          } finally { closeSync(fd); }
        });
        return { ...evento, tipo: "publicar" };
      });
      for (const [i, a] of movidos.entries()) {
        const { bytes, ...assinatura } = a.original;
        const evento = { tipo: "mover", rel: a.rel, aux: a.preservado ?? `arquivo-${i + 1}`, assinatura, posicao: a.posicao };
        movimentos.push(() => {
          passoDeTeste?.({ tipo: evento.tipo, rel: evento.rel, dir });
          registrar(evento, (mudou) => {
            const [alvo, aux] = caminhosDoPasso(dir, pasta, evento);
            conferirAusente(aux);
            conferir(alvo, assinatura, marcado, evento.posicao);
            comTentativas(alvo, () => renameSync(alvo, aux));
            // Devolve o arquivo movido se ele mudou entre a última conferência e o rename.
            try {
              passoDeTeste?.({ tipo: "movido", rel: evento.rel, dir, destino: aux });
              conferir(aux, assinatura, marcado, evento.posicao);
            } catch (e) {
              try {
                conferirAusente(alvo);
                renameSync(aux, alvo);
              } catch (restaurar) {
                mudou();
                throw new AggregateError([e, restaurar], `falha ao devolver ${alvo}: ${restaurar.message}`);
              }
              throw e;
            }
            mudou();
          });
        });
      }
      for (const evento of prontos) {
        publicacoes.push(() => {
          registrar(evento, (mudou) => {
            const [alvo, aux] = caminhosDoPasso(dir, pasta, evento);
            conferir(aux, evento.assinatura, marcado, evento.posicao);
            conferirAusente(alvo);
            passoDeTeste?.({ tipo: "antes-do-rename", rel: evento.rel, dir });
            // linkSync falha com EEXIST se o destino apareceu; renameSync no Windows o substituiria.
            comTentativas(aux, () => linkSync(aux, alvo));
            mudou();
            comTentativas(aux, () => unlinkSync(aux));
          });
          passoDeTeste?.({ tipo: evento.tipo, rel: evento.rel, dir });
        });
      }
    }
    for (const mover of movimentos) mover();
    for (const publicar of publicacoes) publicar();
    for (const { dir, pasta, diario } of items) {
      diario.concluido = true;
      gravar(dir, pasta, diario);
    }
  } catch (e) {
    // Um ambiente que não consegue voltar não impede a volta dos outros: o diário dele fica, para `ambientes desfazer`.
    const falhas = [];
    const tentar = (acao) => { try { acao(); } catch (falha) { falhas.push(falha); } };
    for (const item of items.reverse()) {
      tentar(() => {
        desfazerDiario(item, marcado);
        if (readdirSync(item.pasta).length === 1) unlinkSync(join(item.pasta, "diario.json"));
      });
    }
    for (const pasta of criadas.reverse()) tentar(() => removerPastaVazia(pasta));
    if (falhas.length) throw new AggregateError([e, ...falhas], `${e.message}; compensação incompleta: ${falhas.map((f) => f.message).join("; ")}`);
    throw e;
  }
}
