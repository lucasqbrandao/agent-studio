// Carrega e valida manifesto.json. O formato está em manifesto.schema.json; aqui ficam as regras que um schema não
// expressa: hierarquia, modelos de cada fornecedor, pastas que se cruzam entre agentes e arquivos que precisam existir.
// validarComSchema aplica os dois; nada é gerado a partir de um manifesto com erro.
// Uso: node scripts/manifesto.mjs validar
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ehPrincipal } from "./principal.mjs";
import { papeisDoAmbiente, paradosDoAmbiente } from "./papeis-ambiente.mjs";
import { validarSchema } from "./handoff.mjs";

// Modelos aceitos por fornecedor. O nível de raciocínio vai no campo `esforco`, nunca no nome do modelo.
export const MODELOS = {
  claude: ["fable", "opus", "sonnet", "haiku"],
  codex: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra", "gpt-6-sol", "gpt-6-luna", "gpt-5.6-luna"],
  antigravity: ["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen"],
  copilot: ["auto"], // o Copilot escolhe o modelo; o perfil vai em `perfil_copilot`
  perplexity: ["research-pro", "research-deep"], // o argumento `model` do conector configurado
  muse: ["muse"],
};
export const ESFORCOS = {
  claude: ["low", "medium", "high", "xhigh", "max"],
  codex: ["low", "medium", "high", "xhigh", "max", "ultra"],
  antigravity: ["low", "medium", "high", "xhigh"],
  copilot: [null], // sem esforço: o Copilot não aceita
  perplexity: [null],
  muse: [null],
};
// Teto de esforço por modelo, na ordem de ESFORCOS do fornecedor.
export const ESFORCO_MAXIMO_MODELO = { "gemini-4-carbon": "high", "gpt-6-luna": "max", "gpt-5.6-luna": "max" };
export const PERFIS_COPILOT = ["balance"];
// A reserva de qualquer papel é o Claude, a última camada: papel Claude só troca de modelo (o Fable cai para o Opus);
// papel de outra IA vai direto ao Claude.
export const FORNECEDORES_RESERVA = ["claude"];

// Reserva Claude de um papel (primeiro item da lista `fallback` com fornecedor claude), ou null.
export const reservaClaude = (p) => (p.fallback ?? []).find((f) => f.fornecedor === "claude") ?? null;
export const PODEM_DELEGAR = ["maestro"];
// Modo rápido gasta mais cota pelo mesmo trabalho: nenhuma chave dele entra no manifesto.
const CHAVES_RAPIDO = ["fast", "fastMode", "service_tier"];

// Uma IA só entra num papel como o fornecedor dele; nas listas de skills, MCPs e leitura_mcp de outro papel ela é recusada.
export const REGRA_IA = "Toda IA é um papel, não uma ferramenta";
const escaparRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Como cada IA se apresenta numa lista. As IAs com conector configurável também são reconhecidas pelo nome dele. O texto é
// comparado com "_" como espaço: "_" conta como letra, e sem isso `mcp__codex__x` não teria fronteira antes de "codex".
function padroesDeIa(conectores) {
  const com = (base, nome) => (typeof nome === "string" && nome ? new RegExp(`${base.source}|${escaparRegex(nome)}`, "i") : base);
  return {
    perplexity: com(/perplexity/i, conectores?.perplexity?.servidor_mcp),
    muse: com(/\bmuse\b/i, conectores?.muse?.comando),
    codex: /\bcodex\b|\bopenai\b|\bchatgpt\b/i,
    antigravity: /\bagy\b|antigravity|gemini/i,
    copilot: /\bcopilot\b/i,
  };
}
// O Claude só é reconhecido pelo nome do servidor MCP: "claude" no meio de um nome é o de um conector do claude.ai ou de uma
// extensão do navegador, não outra IA.
const SERVIDOR_CLAUDE = /^(?:mcp__)?(?:claude|claude[-_]code|anthropic)(?:__|$)/i;
// O conector `perplexity` cobra por uso na API: vale só o conector da sua assinatura, nomeado em politicas.conectores.
const PERPLEXITY_POR_USO = /^mcp__perplexity__/;

// Ambientes. Cada um é uma pasta de caminhos.ambientes, com equipe própria (o maestro é o único papel da sede).
export const ID_AMBIENTE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// data inteira contém data/raw, em qualquer nível. Os caracteres de shell são proibidos também entre aspas duplas.
const CARACTERES_DE_SHELL = /[$`!"%]/;
export const PASTA_PROIBIDA = /^(?:[a-z]:|[/\\])|(?:^|[/\\])data(?:[/\\]raw(?:[/\\]|$)|[/\\]?$)|(?:^|[/\\])\.|[$`!"%]/i;
// Nomes que o Windows reserva (com ou sem extensão) e caracteres que ele não aceita num nome de pasta.
const RESERVADOS_WINDOWS = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
const PROIBIDOS_NO_NOME = /[<>:"/\\|?*\u0000-\u001f]/;
const NOME_CURTO_WINDOWS = /~\d/;
// Nome que o Windows guarda como foi escrito: espaço ou ponto no fim ele tira em silêncio, e o nome passaria a ser outro.
const nomeQueFica = (s) => s !== "" && !/[ .]$/.test(s) && !PROIBIDOS_NO_NOME.test(s) && !RESERVADOS_WINDOWS.test(s);
// Um segmento só de caminho, relativo à pasta de cima: além disso, sem ponto nem espaço no começo, caractere de shell ou
// nome curto 8.3.
export function segmentoValido(s) {
  return typeof s === "string" && nomeQueFica(s) && !/^[\s.]|\s$/.test(s) && !CARACTERES_DE_SHELL.test(s) && !NOME_CURTO_WINDOWS.test(s);
}

export { papeisDoAmbiente, paradosDoAmbiente };

const REPETIDO = { id: "id repetido", nome: "nome repetido", pasta: "pasta repetida" };
function validarCaminhos(c) {
  if (!c || typeof c !== "object") return ["caminhos precisa ser um objeto com sede e ambientes (caminhos absolutos com /)"];
  const erros = [];
  for (const k of ["sede", "ambientes"]) {
    const v = c[k];
    const [unidade, ...segmentos] = typeof v === "string" ? v.split("/") : [];
    // Uma pasta, nunca a raiz da unidade. "." e ".." caem em nomeQueFica (ponto no fim).
    if (!/^[A-Za-z]:$/.test(unidade ?? "") || !segmentos.length || !segmentos.every(nomeQueFica) || CARACTERES_DE_SHELL.test(v) || v.includes("'")) {
      erros.push(`caminhos.${k} precisa ser o caminho absoluto de uma pasta: com "/", sem barra no fim, sem "." nem "..", sem apóstrofo nem caractere de shell, e só com nomes que o Windows aceita (${JSON.stringify(v) ?? "ausente"})`);
    } else if (segmentos.some((x) => NOME_CURTO_WINDOWS.test(x))) {
      erros.push(`caminhos.${k} não aceita nome curto 8.3 (${JSON.stringify(v)})`);
    }
  }
  return erros;
}

const textoNaoVazio = (valor) => typeof valor === "string" && Boolean(valor.trim());
const listaDeTextos = (valor) => Array.isArray(valor) && valor.every(textoNaoVazio);
// O id vira nome de arquivo (.claude/agents/<id>.md, produtos/<id>.md): um nome que o Windows reserva não serve.
const idValido = (valor) => typeof valor === "string" && ID_AMBIENTE.test(valor) && !RESERVADOS_WINDOWS.test(valor);
const FORMATO_ID = "id precisa ser minúsculo, com letras, números e hífens, e não ser nome reservado do Windows";
const caminhoMarkdown = (valor, prefixo) => typeof valor === "string" && valor.startsWith(prefixo)
  && valor.endsWith(".md") && valor.split("/").every(segmentoValido);
const arquivoExiste = (raiz, caminho) => statSync(join(raiz, caminho), { throwIfNoEntry: false })?.isFile();
const segmentosValidos = (pasta) => typeof pasta === "string" && pasta.split(/[/\\]/).every(segmentoValido);
const pastaRelativaValida = (pasta) => segmentosValidos(pasta) && !PASTA_PROIBIDA.test(pasta);
export const normalizarPasta = (pasta) => pasta.toLowerCase().replaceAll("\\", "/").replace(/\/+$/, "");
export const pastaIgualOuDentro = (pasta, base) => pasta === base || pasta.startsWith(`${base}/`);

function validarPastasMembro(p, rotulo) {
  const exigePastas = p.fornecedor === "codex" || p.fornecedor === "antigravity";
  if (!exigePastas) return p.pastas === undefined ? [] : [`${rotulo}: pastas só vale para Codex e Antigravity`];
  if (p.parado !== undefined && p.pastas === undefined) return [];
  if (!Array.isArray(p.pastas) || !p.pastas.length || (p.fornecedor === "codex" && p.pastas.length !== 1)) {
    if (p.modo_agy === "area") return [`${rotulo}: modo_agy "area" exige pastas`];
    return [`${rotulo}: pastas precisa ter exatamente uma pasta no Codex, ou uma ou mais no Antigravity`];
  }
  const erros = [];
  for (const pasta of p.pastas) {
    // O Codex edita e copia a pasta dele: nada sob data/ para ele.
    if (!pastaRelativaValida(pasta) || (p.fornecedor === "codex" && /(?:^|[/\\])data(?:[/\\]|$)/i.test(pasta))) {
      erros.push(`${rotulo}: pastas contém caminho inválido (${pasta})`);
    }
  }
  return erros;
}

// Onde cada agente escreve não pode se cruzar: pastas só do Claude ficam fora das outras IAs, o agente com acesso ao
// Google não enxerga o que é de outro e dois agentes do Codex não dividem pasta.
function validarPastasEquipe(membros, pastasSoClaude) {
  const erros = [];
  const exclusivas = pastasSoClaude.map((pasta) => [pasta, normalizarPasta(pasta)]);
  const membrosComPastas = [...membros.values()]
    .filter((p) => Array.isArray(p.pastas))
    .map((p) => [p, p.pastas.filter((pasta) => typeof pasta === "string")
      .map((pasta) => [pasta, normalizarPasta(pasta)])]);
  const pastasCodex = [];
  for (const [p, entradas] of membrosComPastas) {
    if (p.fornecedor === "claude") continue;
    const pastas = entradas.map(([, normalizada]) => normalizada);
    for (const [original, base] of exclusivas) {
      if (pastas.some((pasta) => pastaIgualOuDentro(pasta, base))) {
        erros.push(`membro ${p.id}: pastas dentro de ${original}, que é só do Claude`);
      } else if (pastas.some((pasta) => pastaIgualOuDentro(base, pasta))) {
        erros.push(`membro ${p.id}: pastas contêm ${original}, que é só do Claude`);
      }
    }
    if (p.modo_agy === "google") {
      const pastasRestritas = exclusivas.map(([original, base]) => [original, base, true]);
      const outrasPastas = membrosComPastas.filter(([outro]) => outro !== p).flatMap(([outro, outras]) =>
        outras.map(([original, base]) => [original, base, outro.git === true || outro.fornecedor === "codex"]));
      const conflito = [...pastasRestritas, ...outrasPastas].find(([, base, bloqueiaSubpasta]) =>
        pastas.some((pasta) => pastaIgualOuDentro(base, pasta) || (bloqueiaSubpasta && pastaIgualOuDentro(pasta, base))));
      if (conflito) {
        const [original, , bloqueiaSubpasta] = conflito;
        erros.push(`membro ${p.id}: modo_agy "google" não pode ter pasta igual a ${original} nem que a contenha${bloqueiaSubpasta ? " nem que esteja dentro dela" : ""}`);
      }
    }
    if (p.fornecedor === "codex") pastasCodex.push([p.id, pastas]);
  }

  const conflitos = new Set();
  for (const [i, [id, pastas]] of pastasCodex.entries()) {
    for (const [outroId, outras] of pastasCodex.slice(i + 1)) {
      if (pastas.some((pasta) => outras.some((outra) => pastaIgualOuDentro(pasta, outra) || pastaIgualOuDentro(outra, pasta)))) {
        conflitos.add(id);
        conflitos.add(outroId);
      }
    }
  }
  for (const id of conflitos) erros.push(`membro ${id}: pasta do Codex igual ou dentro da de outro membro do Codex`);
  return erros;
}

function validarEquipe(a, globais, m, raiz, pastasSoClaude) {
  const rotulo = `ambiente ${a.id}`;
  if (!Array.isArray(a.equipe) || !a.equipe.length) return [`${rotulo}: equipe precisa ser uma lista não vazia`];
  const erros = [];
  const departamentos = Array.isArray(a.departamentos) ? a.departamentos : [];
  const produtos = Array.isArray(a.produtos) ? a.produtos.map((p) => p?.id).filter(idValido) : [];
  const membros = new Map();
  const paradosComAtivos = new Set();
  const lideres = new Set(a.equipe.map((p) => p?.reports_to).filter((id) => id !== "maestro"));
  for (const p of a.equipe) {
    const rp = `membro ${p?.id}`;
    if (!idValido(p?.id)) erros.push(`${rp}: ${FORMATO_ID}`);
    if (!p || typeof p !== "object") continue;
    if (membros.has(p.id)) erros.push(`${rp}: id repetido`);
    membros.set(p.id, p);
    if (p.id === "maestro") erros.push(`${rp}: maestro é reservado`);
    else if (globais.has(p.id)) erros.push(`${rp}: colide com papel global`);
  }
  for (const p of membros.values()) {
    const rp = `membro ${p.id}`;
    const lider = lideres.has(p.id);
    // O que conta como "o tema" num papel do Perplexity (por exemplo, destino, datas e teto numa pesquisa de viagem).
    if (p.tema_da_pesquisa !== undefined && (typeof p.tema_da_pesquisa !== "string" || !p.tema_da_pesquisa.trim() || p.fornecedor !== "perplexity")) {
      erros.push(`${rp}: tema_da_pesquisa só vale como texto, em papel do Perplexity`);
    }
    const revisor = !lider && p.reports_to === "maestro";
    if (p.reports_to !== "maestro" && (lider || !membros.has(p.reports_to))) {
      erros.push(`${rp}: reports_to precisa apontar para o maestro (líder ou revisor) ou para um líder da equipe`);
    }
    if (lider && p.fornecedor !== "claude") erros.push(`${rp}: líder precisa ser do Claude`);
    if (lider && p.delega !== true) erros.push(`${rp}: delega precisa ser true para líder`);
    if (!lider && p.delega !== undefined && p.delega !== false) erros.push(`${rp}: delega só para líder`);
    const departamentoValido = idValido(p.departamento) && departamentos.includes(p.departamento);
    const chefe = membros.get(p.reports_to);
    if (revisor ? p.departamento !== null : !departamentoValido || (chefe && chefe.departamento !== p.departamento)) {
      erros.push(`${rp}: departamento precisa pertencer à lista e coincidir com o do líder; para revisor use null`);
    }
    const chamadosValidos = Array.isArray(p.chamado_por) && p.chamado_por.length
      && p.chamado_por.every((id) => membros.has(id) && lideres.has(id));
    if (p.parado !== undefined && !textoNaoVazio(p.parado)) erros.push(`${rp}: parado precisa ser texto não vazio`);
    if (p.parado === undefined) {
      if (chefe?.parado !== undefined) {
        paradosComAtivos.add(chefe.id);
        erros.push(`${rp}: reports_to aponta para líder parado`);
      }
      if (revisor && Array.isArray(p.chamado_por)) {
        const lideresParados = p.chamado_por.filter((id) => membros.get(id)?.parado !== undefined);
        for (const id of lideresParados) paradosComAtivos.add(id);
        if (lideresParados.length) erros.push(`${rp}: chamado_por com líder parado`);
      }
    }
    if (p.git !== undefined && (p.git !== true || p.fornecedor !== "codex")) {
      erros.push(`${rp}: git só aceita true em membro do Codex`);
    }
    if (p.git === true && idValido(p.id)) {
      const produto = produtos.find((id) => p.id.startsWith(`${id}-`));
      if (produto) erros.push(`${rp}: membro git não pode usar o prefixo ${produto}- (reservado às áreas .areas/${produto}-<assunto>)`);
    }
    // Exceções do ambiente que administra, declaradas no próprio membro: o líder que muda a configuração pode fazer commit
    // na área de trabalho da sede, e o membro do Copilot só junta e publica.
    if (p.commit_na_sede !== undefined && (p.commit_na_sede !== true || a.administra !== true || !lider)) {
      erros.push(`${rp}: commit_na_sede só aceita true, em líder do ambiente que administra`);
    }
    if (p.so_junta !== undefined && (p.so_junta !== true || a.administra !== true || p.fornecedor !== "copilot")) {
      erros.push(`${rp}: so_junta só aceita true, em membro do Copilot do ambiente que administra`);
    }
    // O revisor só lê (so_leitura e modo plan) e é do Antigravity, outra IA que a de quem escreveu.
    if (revisor && p.fornecedor !== "antigravity") erros.push(`${rp}: revisor precisa ser do Antigravity, outra IA que a de quem escreve`);
    if (p.fornecedor === "antigravity" && !["plan", "google", "area"].includes(p.modo_agy)) {
      erros.push(`${rp}: modo_agy precisa ser "plan", "google" ou "area" em membro do Antigravity`);
    }
    if (p.modo_agy !== undefined && p.fornecedor !== "antigravity") {
      erros.push(`${rp}: modo_agy só vale em membro do Antigravity`);
    }
    if (p.modo_agy === "area" && (revisor || p.chamado_por !== undefined || p.so_leitura === true)) {
      erros.push(`${rp}: modo_agy "area" não vale em revisor nem em so_leitura`);
    }
    // O membro de área roda sem os plugins do Google; um MCP do Google travaria.
    if (p.modo_agy === "area" && p.mcps !== undefined && (!Array.isArray(p.mcps) || p.mcps.length)) {
      erros.push(`${rp}: modo_agy "area" não aceita mcps`);
    }
    if (p.modo_agy === "google" && (revisor || !Array.isArray(p.mcps) || !p.mcps.length
      || !p.mcps.every((nome) => typeof nome === "string" && Object.hasOwn(m.mcps ?? {}, nome) && textoNaoVazio(m.mcps[nome]?.plugin_agy)))) {
      erros.push(`${rp}: modo_agy "google" exige mcps só do Google`);
    }
    if (revisor && (p.so_leitura !== true || (p.fornecedor === "antigravity" && p.modo_agy !== "plan"))) {
      erros.push(`${rp}: revisor precisa de so_leitura true e, no Antigravity, modo_agy "plan"`);
    }
    if (revisor ? !chamadosValidos : p.chamado_por !== undefined) {
      erros.push(`${rp}: chamado_por é uma lista não vazia de líderes, só para revisores`);
    }
    if (!textoNaoVazio(p.nome)) erros.push(`${rp}: nome vazio`);
    if (!textoNaoVazio(p.restricoes)) erros.push(`${rp}: restricoes precisa ser texto não vazio`);
    if (p.so_leitura !== undefined && p.so_leitura !== true) erros.push(`${rp}: so_leitura só aceita true`);
    if (p.pendencias !== undefined && !listaDeTextos(p.pendencias)) erros.push(`${rp}: pendencias precisa ser uma lista de textos não vazios`);
    for (const campo of ["skills", "leitura_mcp"]) {
      if (!listaDeTextos(p[campo])) erros.push(`${rp}: ${campo} precisa ser uma lista de textos (pode ser vazia)`);
    }
    if (!caminhoMarkdown(p.perfil, "papeis/ambientes/")) erros.push(`${rp}: perfil precisa ser um caminho .md em papeis/ambientes/`);
    else if (raiz && !arquivoExiste(raiz, p.perfil)) erros.push(`${rp}: perfil inexistente (${p.perfil})`);
    const papel = { ...p, id: rp };
    if (papel.fallback === undefined && p.fornecedor !== "claude") papel.fallback = [];
    erros.push(...validarPastasMembro(p, rp), ...validarFornecedorModelo(papel), ...validarMcpsPapel(papel, m.mcps),
      ...validarListasIA(papel, m.politicas?.conectores), ...validarFallback(papel));
  }
  for (const id of paradosComAtivos) erros.push(`membro ${id}: líder parado com membro ativo`);
  return [...erros, ...validarPastasEquipe(membros, pastasSoClaude)];
}

// Trava de leitura do Codex: a lista negada é pastas_so_claude. scripts/codex-travado.mjs atende um papel do Codex sem
// git, com uma pasta.
function validarTravaCodex(a, rotulo, pastasSoClaude) {
  const erros = [];
  const equipe = Array.isArray(a?.equipe) ? a.equipe : [];
  const ligada = a?.trava_leitura_codex === true;
  if (a?.trava_leitura_codex !== undefined) {
    if (!ligada || !pastasSoClaude) erros.push(`${rotulo}: trava_leitura_codex só aceita true, em ambiente com pastas_so_claude`);
    const doCodex = equipe.filter((p) => p?.fornecedor === "codex").flatMap((p) => (Array.isArray(p.pastas) ? p.pastas : []));
    if ([a.pasta, ...(pastasSoClaude ?? []), ...doCodex].some((pasta) => String(pasta).includes("'"))) {
      erros.push(`${rotulo}: trava_leitura_codex não aceita apóstrofo nas pastas`);
    }
  }
  for (const p of equipe) {
    if (ligada && p?.fornecedor === "codex" && p.git !== undefined) erros.push(`membro ${p.id}: trava_leitura_codex não atende membro com git`);
  }
  return erros;
}

export function validarAmbientes(m, tiposJson, raiz) {
  const erros = [...validarCaminhos(m.caminhos)];
  const lista = m.ambientes;
  if (!Array.isArray(lista)) return [...erros, "ambientes precisa ser uma lista"];
  const porId = new Map((m.papeis ?? []).map((p) => [p.id, p]));
  const tipos = new Set((tiposJson?.tipos ?? []).map((t) => t.id));
  const vistos = { id: new Set(), nome: new Set(), pasta: new Set() };
  const ondeProduto = new Map(); // id do produto -> [[ambiente, produto]]
  for (const a of lista) {
    const rotulo = `ambiente ${a?.id}`;
    if (!idValido(a?.id)) erros.push(`${rotulo}: ${FORMATO_ID}`);
    if (typeof a?.nome !== "string" || !a.nome.trim()) erros.push(`${rotulo}: nome vazio`);
    if (!segmentoValido(a?.pasta)) erros.push(`${rotulo}: pasta precisa ser um nome de pasta só, relativo a caminhos.ambientes (sem /, \\, :, .., ponto no começo) (${a?.pasta})`);
    for (const [campo, valor] of [["id", a?.id], ["nome", String(a?.nome).toLowerCase()], ["pasta", String(a?.pasta).toLowerCase()]]) {
      if (vistos[campo].has(valor)) erros.push(`${rotulo}: ${REPETIDO[campo]} entre ambientes (${valor})`);
      vistos[campo].add(valor);
    }
    if (!("tipo" in (a ?? {}))) erros.push(`${rotulo}: tipo ausente (use null para ambiente sem tipo)`);
    else if (a.tipo !== null && !tipos.has(a.tipo)) erros.push(`${rotulo}: tipo desconhecido (${a.tipo})`);
    const temEquipe = a?.equipe !== undefined;
    if (!temEquipe) erros.push(`${rotulo}: equipe ausente (todo ambiente tem equipe própria)`);
    // sem_git: ambiente em que nenhum produto é repositório git (o AGENTS.md não manda criar área de trabalho git).
    if (a?.sem_git !== undefined && a.sem_git !== true) erros.push(`${rotulo}: sem_git só aceita true`);
    // raiz_real_liberada: o gerador só escreve na raiz real dos ambientes que a declaram.
    if (a?.raiz_real_liberada !== undefined && a.raiz_real_liberada !== true) erros.push(`${rotulo}: raiz_real_liberada só aceita true`);
    // pastas_so_claude é a lista de pastas vedadas às outras IAs: data/raw é legítimo ali; vale só a checagem dos segmentos.
    const pastasSoClaude = a?.pastas_so_claude;
    const pastasSoClaudeValidas = Array.isArray(pastasSoClaude) && pastasSoClaude.length > 0 && pastasSoClaude.every(segmentosValidos);
    if (pastasSoClaude !== undefined && (!temEquipe || !pastasSoClaudeValidas)) {
      erros.push(`${rotulo}: pastas_so_claude só vale com equipe e precisa ser uma lista não vazia de pastas relativas válidas`);
    }
    erros.push(...validarTravaCodex(a, rotulo, pastasSoClaudeValidas ? pastasSoClaude : null));
    if (temEquipe) {
      if (!porId.has("maestro")) erros.push(`${rotulo}: papel inexistente (maestro)`);
      erros.push(...validarEquipe(a, porId, m, raiz, pastasSoClaudeValidas ? pastasSoClaude : []));
    }
    if (a?.regras !== undefined && (!temEquipe || !listaDeTextos(a.regras))) {
      erros.push(`${rotulo}: regras só vale com equipe e precisa ser uma lista de textos não vazios`);
    }
    // As regras e o nome vão copiados, entre aspas, no texto dos agentes e no pedido ao Muse.
    if ([a?.nome, ...(Array.isArray(a?.regras) ? a.regras : [])].some((t) => typeof t === "string" && /[`\r\n]/.test(t))) {
      erros.push(`${rotulo}: regras e nome não aceitam crase nem quebra de linha`);
    }
    // O ambiente que administra muda as equipes dos outros e tem texto próprio no gerador.
    if (a?.administra !== undefined && (a.administra !== true || !temEquipe)) {
      erros.push(`${rotulo}: administra só aceita true, em ambiente com equipe`);
    }
    // Ele não atende produto: o único produto dele é a sede.
    if (a?.administra === true && Array.isArray(a.produtos)
      && a.produtos.some((pr) => !(m.produtos ?? []).some((x) => x.id === pr?.id && x.sede === true))) {
      erros.push(`${rotulo}: administra só aceita o produto da sede em produtos`);
    }
    if (a?.departamentos !== undefined && (!temEquipe || !Array.isArray(a.departamentos) || !a.departamentos.every(idValido))) {
      erros.push(`${rotulo}: departamentos só vale com equipe e precisa ser uma lista de ids válidos`);
    }
    if (!Array.isArray(a?.produtos) || !a.produtos.length) { erros.push(`${rotulo}: produtos precisa ser uma lista não vazia`); continue; }
    const doAmbiente = { nome: new Set(), pasta: new Set() };
    for (const pr of a.produtos) {
      const rp = `${rotulo}, produto ${pr?.id}`;
      if (!idValido(pr?.id)) erros.push(`${rp}: ${FORMATO_ID}`);
      if (typeof pr?.nome !== "string" || !pr.nome.trim()) erros.push(`${rp}: nome vazio`);
      const naRaiz = pr?.na_raiz === true;
      if (naRaiz) {
        if (pr.pasta !== undefined || a.produtos.length !== 1) erros.push(`${rp}: na_raiz exige produto único no ambiente e sem pasta`);
        if (!caminhoMarkdown(pr.desenho, "docs/") || (raiz && !arquivoExiste(raiz, pr.desenho))) {
          erros.push(`${rp}: desenho precisa ser um arquivo .md existente em docs/`);
        }
      } else {
        if (pr?.na_raiz !== undefined) erros.push(`${rp}: na_raiz só aceita true`);
        if (!segmentoValido(pr?.pasta)) erros.push(`${rp}: pasta precisa ser um nome de pasta só, relativo à pasta do ambiente (${pr?.pasta})`);
        if (pr?.desenho !== undefined) erros.push(`${rp}: desenho só vale para produto na raiz`);
      }
      const camposUnicos = [["nome", String(pr?.nome).toLowerCase()]];
      if (!naRaiz) camposUnicos.push(["pasta", String(pr?.pasta).toLowerCase()]);
      for (const [campo, valor] of camposUnicos) {
        if (doAmbiente[campo].has(valor)) erros.push(`${rotulo}: ${REPETIDO[campo]} entre produtos (${valor})`);
        doAmbiente[campo].add(valor);
      }
      if (!ondeProduto.has(pr?.id)) ondeProduto.set(pr?.id, []);
      ondeProduto.get(pr?.id).push([a, pr]);
    }
  }
  const queAdministram = lista.filter((a) => a?.administra === true).map((a) => a.id);
  if (queAdministram.length > 1) erros.push(`só um ambiente pode ter administra (${queAdministram.join(", ")})`);
  for (const [id, onde] of ondeProduto) {
    if (onde.length > 1) erros.push(`produto ${id}: aparece em mais de um ambiente (${onde.map(([a]) => a.id).join(", ")})`);
  }
  // Produtos ativos aparecem em exatamente um ambiente, com o mesmo nome e um tipo compatível.
  const cadastrados = new Set();
  for (const pr of m.produtos ?? []) {
    if (!idValido(pr.id)) erros.push(`produto ${pr.id}: ${FORMATO_ID}`);
    if (cadastrados.has(pr.id)) erros.push(`produto ${pr.id}: id repetido em produtos`);
    cadastrados.add(pr.id);
    const onde = ondeProduto.get(pr.id) ?? [];
    if (pr.parado !== undefined) {
      if (!textoNaoVazio(pr.parado)) erros.push(`produto ${pr.id}: parado precisa ser texto não vazio`);
      if (onde.length) erros.push(`produto ${pr.id}: parado não pode estar em um ambiente`);
      continue;
    }
    if (!onde.length) { erros.push(`produto ${pr.id}: não está em nenhum ambiente`); continue; }
    if (onde.length > 1) continue; // já acusado acima
    const [[a, noAmbiente]] = onde;
    if (noAmbiente.nome !== pr.nome) erros.push(`produto ${pr.id}: o nome no ambiente ${a.id} (${noAmbiente.nome}) difere do de produtos (${pr.nome})`);
    if (pr.tipo && a.tipo && pr.tipo !== a.tipo) erros.push(`produto ${pr.id}: tipo ${pr.tipo}, mas o ambiente ${a.id} é do tipo ${a.tipo}`);
  }
  // E o contrário: produto que só o ambiente conhece não teria tipo nem ficha conferidos.
  for (const [id, onde] of ondeProduto) if (!cadastrados.has(id)) erros.push(`produto ${id}: está no ambiente ${onde[0][0].id}, mas não está em produtos`);
  return erros;
}

// Tipos de produto: produtos/tipos.json é a fonte única. Dele saem os guias que os agentes leem, e a ficha de cada
// produto repete o tipo (e o modo, quando o tipo tem modos) para quem a lê.
export function validarTipos(tj, m, raiz) {
  if (!Array.isArray(tj?.tipos) || !tj.tipos.length) return ["produtos/tipos.json: tipos precisa ser uma lista não vazia"];
  const erros = [];
  const porId = new Map();
  for (const t of tj.tipos) {
    if (!idValido(t?.id)) erros.push(`tipo ${t?.id}: ${FORMATO_ID}`);
    if (porId.has(t?.id)) erros.push(`tipo ${t?.id}: id repetido`);
    porId.set(t?.id, t);
    for (const campo of ["nome", "o_que", "tecnologia"]) if (!textoNaoVazio(t?.[campo])) erros.push(`tipo ${t?.id}: ${campo} vazio`);
    if (!Array.isArray(t?.etapas) || !t.etapas.length) erros.push(`tipo ${t?.id}: etapas precisa ser uma lista não vazia`);
    else t.etapas.forEach((e, i) => {
      if (!textoNaoVazio(e?.nome) || !textoNaoVazio(e.entrega) || (e.parada !== undefined && !textoNaoVazio(e.parada))) {
        erros.push(`tipo ${t.id}: etapa ${i + 1} precisa de nome e entrega (e de parada com texto, se houver)`);
      }
    });
    if (!listaDeTextos(t?.so_o_fundador) || !t.so_o_fundador.length) erros.push(`tipo ${t?.id}: so_o_fundador precisa ser uma lista não vazia de textos`);
    const modos = t?.modos ?? [];
    if (!Array.isArray(modos) || new Set(modos.map((x) => x?.id)).size !== modos.length
      || !modos.every((x) => idValido(x?.id) && textoNaoVazio(x.nome) && listaDeTextos(x.etapas_extras))) {
      erros.push(`tipo ${t?.id}: cada modo precisa de id único, nome e etapas_extras (lista de textos)`);
    }
  }
  for (const pr of m.produtos ?? []) {
    if (!pr.tipo) { erros.push(`produto ${pr.id}: sem tipo`); continue; }
    const tipo = porId.get(pr.tipo);
    if (!tipo) { erros.push(`produto ${pr.id}: tipo desconhecido (${pr.tipo})`); continue; }
    const modos = Array.isArray(tipo.modos) ? tipo.modos.map((x) => x?.id) : [];
    if (pr.modo !== undefined && !modos.includes(pr.modo)) erros.push(`produto ${pr.id}: modo ${pr.modo} não vale para o tipo ${pr.tipo}`);
    if (modos.length && pr.modo === undefined) erros.push(`produto ${pr.id}: o tipo ${pr.tipo} exige modo (${modos.join(" ou ")})`);
    const ficha = join(raiz, "produtos", `${pr.id}.md`);
    const texto = existsSync(ficha) ? readFileSync(ficha, "utf8") : "";
    const linhasFicha = texto.split(/\r?\n/).map((l) => l.trim());
    if (!linhasFicha.includes(`- **Tipo:** ${pr.tipo}`)) erros.push(`produto ${pr.id}: a ficha produtos/${pr.id}.md precisa da linha "- **Tipo:** ${pr.tipo}"`);
    if (pr.modo !== undefined && !linhasFicha.includes(`- **Modo:** ${pr.modo}`)) erros.push(`produto ${pr.id}: a ficha produtos/${pr.id}.md precisa da linha "- **Modo:** ${pr.modo}"`);
  }
  return erros;
}

export function carregar(caminho) {
  return JSON.parse(readFileSync(caminho, "utf8"));
}

function chavesRapido(obj, caminho, erros) {
  if (!obj || typeof obj !== "object") return;
  for (const [k, v] of Object.entries(obj)) {
    if (CHAVES_RAPIDO.includes(k)) erros.push(`${caminho}: chave de modo rápido proibida (${k})`);
    chavesRapido(v, `${caminho}.${k}`, erros);
  }
}

// `fallback`: lista ordenada de reservas {fornecedor, modelo, esforco}. Papel Claude: vazia, ou só a reserva de modelo.
// Papel de outra IA: exatamente uma, do Claude.
function validarFallback(p) {
  const fb = p.fallback;
  if (!Array.isArray(fb)) return [`${p.id}: fallback precisa ser uma lista`];
  const erros = [];
  fb.forEach((r, i) => {
    if (!FORNECEDORES_RESERVA.includes(r?.fornecedor)) return erros.push(`${p.id}: fallback[${i}] com fornecedor inválido (${r?.fornecedor})`);
    if (!MODELOS[r.fornecedor].includes(r.modelo)) erros.push(`${p.id}: fallback[${i}] com modelo fora da tabela de ${r.fornecedor} (${r.modelo})`);
    if (!ESFORCOS[r.fornecedor].includes(r.esforco)) erros.push(`${p.id}: fallback[${i}] com esforco fora da lista de ${r.fornecedor} (${r.esforco})`);
    if (r.fornecedor === p.fornecedor && p.fornecedor !== "claude") erros.push(`${p.id}: fallback[${i}] repete o fornecedor do papel (${r.fornecedor}); a reserva é outra IA`);
  });
  if (p.fornecedor === "claude") {
    if (fb.length > 1) erros.push(`${p.id}: fallback de papel Claude tem no máximo uma reserva (de modelo)`);
    if (fb.some((r) => r?.fornecedor !== "claude")) erros.push(`${p.id}: fallback de papel Claude só tem reserva Claude (o Claude é a última camada)`);
  } else {
    if (fb.at(-1)?.fornecedor !== "claude") erros.push(`${p.id}: fornecedor externo exige fallback terminando em Claude (modelo e esforço válidos)`);
    else if (fb.length !== 1) erros.push(`${p.id}: reserva de papel de outra IA é só o Claude`);
  }
  return erros;
}

function validarFornecedorModelo(p) {
  const erros = [];
  if (!Object.hasOwn(MODELOS, p.fornecedor)) erros.push(`${p.id}: fornecedor desconhecido (${p.fornecedor})`);
  else {
    if (!MODELOS[p.fornecedor].includes(p.modelo)) erros.push(`${p.id}: modelo fora da tabela de ${p.fornecedor} (${p.modelo})`);
    if (!ESFORCOS[p.fornecedor].includes(p.esforco ?? null)) erros.push(`${p.id}: esforco fora da lista de ${p.fornecedor} (${p.esforco})`);
    const teto = ESFORCO_MAXIMO_MODELO[p.modelo];
    if (teto && ESFORCOS[p.fornecedor].indexOf(p.esforco) > ESFORCOS[p.fornecedor].indexOf(teto)) erros.push(`${p.id}: esforco acima do máximo de ${p.modelo} (${teto})`);
    if (p.fornecedor === "copilot" && !PERFIS_COPILOT.includes(p.perfil_copilot)) erros.push(`${p.id}: papel copilot exige perfil_copilot (${PERFIS_COPILOT.join(", ")})`);
    if (p.fornecedor !== "copilot" && p.perfil_copilot !== undefined) erros.push(`${p.id}: perfil_copilot só vale para papel copilot`);
  }
  return erros;
}

function validarMcpsPapel(p, mcps) {
  const erros = [];
  if (p.mcps !== undefined) {
    if (!Array.isArray(p.mcps)) erros.push(`${p.id}: mcps precisa ser uma lista`);
    else {
      for (const nome of p.mcps) {
        if (!Object.hasOwn(mcps ?? {}, nome)) erros.push(`${p.id}: MCP fora do catálogo (${nome})`);
        else if (p.fornecedor === "antigravity" && mcps[nome]?.fora_do_agy === true) erros.push(`${p.id}: ${nome} fica fora dos papéis do Antigravity`);
      }
    }
  }
  return erros;
}

function validarListasIA(p, conectores) {
  const erros = [];
  const padroes = padroesDeIa(conectores);
  for (const campo of ["skills", "mcps", "leitura_mcp"]) {
    for (const x of Array.isArray(p[campo]) ? p[campo] : []) {
      if (typeof x !== "string") continue;
      if (PERPLEXITY_POR_USO.test(x)) erros.push(`${p.id}: ${campo} com o conector perplexity, que cobra por uso na API (${x}); use o conector de politicas.conectores.perplexity`);
      const palavras = x.replaceAll("_", " ");
      for (const [ia, re] of Object.entries(padroes)) if (ia !== p.fornecedor && re.test(palavras)) erros.push(`${p.id}: ${campo} com a IA ${ia} (${x}): ${REGRA_IA}`);
      if (p.fornecedor !== "claude" && SERVIDOR_CLAUDE.test(x)) erros.push(`${p.id}: ${campo} com a IA claude (${x}): ${REGRA_IA}`);
    }
  }
  return erros;
}

// Fração de uso em que o portão troca de IA, por IA externa (capacidade.mjs, decidir). O Claude tem regra própria
// (parada_claude e janela cheia) e não entra aqui.
function validarTrocaIaExterna(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) return ["politicas.troca_ia_externa precisa ser um objeto IA → fração"];
  const erros = [];
  for (const [ia, v] of Object.entries(t)) {
    if (ia === "claude" || !Object.hasOwn(MODELOS, ia)) erros.push(`politicas.troca_ia_externa: IA externa desconhecida (${ia})`);
    else if (!(typeof v === "number" && v > 0 && v <= 1)) erros.push(`politicas.troca_ia_externa.${ia} precisa ser uma fração maior que 0 e até 1`);
  }
  return erros;
}

// Os conectores de Perplexity e Muse são do usuário: o manifesto só guarda o nome do servidor MCP e o do comando, que o
// gerador escreve nos agentes. O nome vai para linhas de comando, por isso a lista de caracteres é curta.
function validarConectores(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return ["politicas.conectores precisa ser um objeto com perplexity e muse"];
  const erros = [];
  const valido = (v) => typeof v === "string" && ID_AMBIENTE.test(v);
  for (const chave of Object.keys(c)) if (!["perplexity", "muse"].includes(chave)) erros.push(`politicas.conectores: conector desconhecido (${chave})`);
  const servidor = c.perplexity?.servidor_mcp;
  if (!valido(servidor)) erros.push("politicas.conectores.perplexity.servidor_mcp precisa ser o nome de um servidor MCP (minúsculas, números e hífens)");
  else if (servidor === "perplexity") erros.push('politicas.conectores.perplexity.servidor_mcp: "perplexity" é o conector que cobra por uso na API');
  if (!valido(c.muse?.comando)) erros.push("politicas.conectores.muse.comando precisa ser o nome de um comando (minúsculas, números e hífens)");
  return erros;
}

// Referência de cada IA externa (modelo, esforço e reserva para quando não há papel). Não é papel: não entra na
// hierarquia, não tem perfil e não é delegável.
export const IAS_COM_REFERENCIA = ["antigravity", "copilot", "codex", "perplexity", "muse"];
function validarReferenciasIA(refs, mcps) {
  if (!refs || typeof refs !== "object" || Array.isArray(refs)) return ["politicas.referencias_ia precisa ser um objeto"];
  const erros = [];
  for (const f of IAS_COM_REFERENCIA) if (!Object.hasOwn(refs, f)) erros.push(`politicas.referencias_ia: falta ${f}`);
  for (const [f, r] of Object.entries(refs)) {
    if (!IAS_COM_REFERENCIA.includes(f)) { erros.push(`politicas.referencias_ia: IA desconhecida (${f})`); continue; }
    const papel = { ...r, id: `politicas.referencias_ia.${f}`, fornecedor: f };
    erros.push(...validarFornecedorModelo(papel), ...validarMcpsPapel(papel, mcps), ...validarFallback(papel));
    // O atalho do Antigravity tira daqui os plugins do Google e, com eles, a proibição dos MCP do Google.
    if (f === "antigravity" && !(Array.isArray(r?.mcps) && r.mcps.some((n) => mcps?.[n]?.plugin_agy))) {
      erros.push(`${papel.id}: mcps precisa listar ao menos um MCP do catálogo com plugin_agy`);
    }
  }
  return erros;
}

// Papéis retirados: histórico, só para o registro conferir linhas antigas. A tabela nunca autoriza nada.
const CAMPOS_RETIRADO = ["id", "nome", "reports_to", "fornecedor"];
const KEBAB = /^[a-z][a-z0-9-]*$/;
const FORMATO_RETIRADO = {
  id: (v) => typeof v === "string" && KEBAB.test(v),
  nome: (v) => typeof v === "string" && v.trim() !== "",
  reports_to: (v) => v === null || (typeof v === "string" && KEBAB.test(v)),
  fornecedor: (v) => Object.hasOwn(MODELOS, v),
};
function validarRetirados(m) {
  if (m.papeis_retirados === undefined) return [];
  if (!Array.isArray(m.papeis_retirados)) return ["papeis_retirados precisa ser uma lista"];
  const erros = [];
  const vivos = new Set((m.papeis ?? []).map((p) => p.id));
  const porId = new Map();
  for (const p of m.papeis_retirados) {
    const rotulo = `papeis_retirados ${p?.id}`;
    const chaves = Object.keys(p ?? {});
    if (chaves.length !== CAMPOS_RETIRADO.length || !CAMPOS_RETIRADO.every((k) => chaves.includes(k))) erros.push(`${rotulo}: os campos são só ${CAMPOS_RETIRADO.join(", ")}`);
    for (const campo of CAMPOS_RETIRADO) if (!FORMATO_RETIRADO[campo](p?.[campo])) erros.push(`${rotulo}: ${campo} inválido (${JSON.stringify(p?.[campo])})`);
    if (vivos.has(p?.id)) erros.push(`${rotulo}: o id é de um papel em uso`);
    if (porId.has(p?.id)) erros.push(`${rotulo}: id repetido`);
    porId.set(p?.id, p);
  }
  for (const p of porId.values()) {
    if (p?.reports_to !== null && !vivos.has(p?.reports_to) && !porId.has(p?.reports_to)) erros.push(`papeis_retirados ${p?.id}: reports_to desconhecido (${p?.reports_to})`);
    const vistos = new Set([p?.id]);
    for (let atual = porId.get(p?.reports_to); atual; atual = porId.get(atual.reports_to)) {
      if (vistos.has(atual.id)) { erros.push(`papeis_retirados ${p?.id}: ciclo na hierarquia`); break; }
      vistos.add(atual.id);
    }
  }
  return erros;
}

// `raiz` é a pasta do manifesto: perfis, fichas e tipos são conferidos nela.
export function validar(m, raiz) {
  const erros = [];
  const papeis = m.papeis ?? [];
  const ids = new Set();
  for (const p of papeis) {
    if (!idValido(p.id)) erros.push(`${p.id}: ${FORMATO_ID}`);
    if (ids.has(p.id)) erros.push(`${p.id}: id repetido`);
    ids.add(p.id);
  }
  chavesRapido(m, "manifesto", erros);
  erros.push(...validarRetirados(m));

  const raizes = papeis.filter((p) => p.reports_to === null);
  if (raizes.length !== 1 || raizes[0].id !== "maestro") {
    erros.push(`a raiz da hierarquia tem de ser só o maestro (encontradas: ${raizes.map((p) => p.id).join(", ") || "nenhuma"})`);
  }

  const porId = new Map(papeis.map((p) => [p.id, p]));
  for (const p of papeis) {
    if (p.reports_to !== null && !porId.has(p.reports_to)) {
      erros.push(`${p.id}: reports_to aponta para papel inexistente (${p.reports_to})`);
    }
    // Ciclo: subir a cadeia até a raiz sem repetir papel.
    const vistos = new Set([p.id]);
    for (let atual = porId.get(p.reports_to); atual; atual = porId.get(atual.reports_to)) {
      if (vistos.has(atual.id)) { erros.push(`${p.id}: ciclo na hierarquia`); break; }
      vistos.add(atual.id);
    }
    if (p.delega && !PODEM_DELEGAR.includes(p.id)) erros.push(`${p.id}: delega não é permitido a este papel`);
    erros.push(...validarFornecedorModelo(p));
    if (!caminhoMarkdown(p.perfil, "papeis/")) erros.push(`${p.id}: perfil precisa ser um caminho .md em papeis/ (${p.perfil})`);
    else if (!arquivoExiste(raiz, p.perfil)) erros.push(`${p.id}: perfil inexistente (${p.perfil})`);
    erros.push(...validarMcpsPapel(p, m.mcps), ...validarListasIA(p, m.politicas?.conectores));
    erros.push(...validarFallback(p));
    for (const campo of ["skills", "leitura_mcp"]) {
      const v = p[campo];
      if (!Array.isArray(v) || !v.every((x) => typeof x === "string" && x)) erros.push(`${p.id}: ${campo} precisa ser uma lista de strings (pode ser vazia)`);
    }
  }

  const pol = m.politicas ?? {};
  if (pol.faixas_esforco !== undefined) {
    const f = pol.faixas_esforco;
    const ok = Array.isArray(f) && f.length === 2 && f.every((x) => typeof x === "number" && x > 0 && x < 1) && f[0] < f[1];
    if (!ok) erros.push("politicas.faixas_esforco precisa de duas frações crescentes entre 0 e 1");
  }
  if (pol.parada_claude !== undefined && !(typeof pol.parada_claude === "number" && pol.parada_claude > 0 && pol.parada_claude <= 1)) {
    erros.push("politicas.parada_claude precisa ser uma fração entre 0 e 1");
  }
  if (pol.troca_ia_externa !== undefined) erros.push(...validarTrocaIaExterna(pol.troca_ia_externa));
  // Obrigatórios no manifesto com ambientes; os manifestos mínimos dos testes podem não trazer.
  if (pol.conectores !== undefined || m.ambientes !== undefined) erros.push(...validarConectores(pol.conectores));
  if (pol.referencias_ia !== undefined || m.ambientes !== undefined) erros.push(...validarReferenciasIA(pol.referencias_ia, m.mcps));
  for (const [nome, mcp] of Object.entries(m.mcps ?? {})) {
    if (!["oficial", "nao_oficial"].includes(mcp?.tipo)) erros.push(`mcps.${nome}: tipo precisa ser oficial ou nao_oficial`);
    if (mcp?.plugin_agy !== undefined && !/^[a-z][a-z0-9-]*$/.test(mcp.plugin_agy)) erros.push(`mcps.${nome}: plugin_agy precisa ser o nome de um plugin`);
    if (mcp?.fora_do_agy !== undefined && mcp.fora_do_agy !== true) erros.push(`mcps.${nome}: fora_do_agy só aceita true`);
  }

  const tiposJson = join(raiz, "produtos", "tipos.json");
  const tj = existsSync(tiposJson) ? JSON.parse(readFileSync(tiposJson, "utf8")) : null;
  if (tj) erros.push(...validarTipos(tj, m, raiz));
  // Ambientes e caminhos: só quando o manifesto os traz.
  if (m.ambientes !== undefined || m.caminhos !== undefined) erros.push(...validarAmbientes(m, tj, raiz));
  return erros;
}

// O schema recusa campo com nome errado, que sem isto desligaria uma proteção em silêncio (`pasta_so_claude` no lugar de
// `pastas_so_claude`); só com o formato certo as regras rodam. O manifesto.schema.json fica na raiz do repositório deste código.
export function validarComSchema(m, raiz) {
  const schema = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "manifesto.schema.json"), "utf8"));
  const erros = validarSchema(m, schema).map((e) => `manifesto.schema.json: ${e}`);
  return erros.length ? erros : validar(m, raiz);
}

if (ehPrincipal(import.meta.url)) {
  if (process.argv.length !== 3 || process.argv[2] !== "validar") {
    console.error("uso: node scripts/manifesto.mjs validar");
    process.exit(2);
  }
  const sede = join(dirname(fileURLToPath(import.meta.url)), "..");
  const erros = validarComSchema(carregar(join(sede, "manifesto.json")), sede);
  for (const e of erros) console.error(e);
  console.log(erros.length ? `${erros.length} erro(s)` : "manifesto válido");
  process.exit(erros.length ? 1 : 0);
}
