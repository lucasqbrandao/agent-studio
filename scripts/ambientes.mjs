// Gerador por ambiente. Para cada ambiente de manifesto.json escreve, em <raiz>/<pasta do ambiente>/:
// .claude/agents/<papel>.md (um por papel da lista, menos o maestro, que é skill do plugin orquestrador), as regras do pedido
// às CLIs, AGENTS.md e CLAUDE.md. Aqui ficam a lógica e a escrita protegida (pré-voo antes de escrever, com diário por
// ambiente); a linha de comando é `node scripts/gerar.mjs ambientes --raiz <pasta>`. `node scripts/ambientes.mjs onde [pasta]`
// diz o ambiente da pasta (usado pela skill do Maestro).
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ehPrincipal } from "./principal.mjs";
import { papeisDoAmbiente, paradosDoAmbiente } from "./manifesto.mjs";
import { SEDE_PADRAO } from "./sede.mjs";
import { equipeEGuia, REGRAS_PEDIDO, agenteAmbiente, regrasDoPedido, textoAdministra } from "./gerar.mjs";
import { PROIBIDO_NO_PLUGIN } from "./ias.mjs";
import { ambienteDaPasta } from "../plugin/orquestrador/hooks/ambiente.ts";
import {
  MARCA, PRESERVADO, desfazerDiario, diariosDoAmbiente, instantaneo, lstatOuNull, mesmoCaminho, pastaSegura, transacionar,
} from "./ambientes-diario.mjs";

export { MARCA };
export const POSICOES = ["agente", "raiz"];
const linhasDe = (texto) => String(texto).replace(/^\uFEFF/, "").split("\n").map((l) => l.replace(/\r$/, ""));

export function marcado(texto, posicao) {
  const linhas = linhasDe(texto);
  if (posicao === "raiz") return linhas[0] === MARCA;
  if (posicao !== "agente" || linhas[0] !== "---") return false;
  const fecha = linhas.indexOf("---", 1);
  return fecha > 0 && linhas[fecha + 1] === MARCA;
}

function comMarcaAgente(texto) {
  const linhas = texto.split("\n");
  const fecha = linhas.indexOf("---", 1);
  if (linhas[0] !== "---" || fecha < 0) throw new Error("agente sem frontmatter");
  linhas.splice(fecha + 1, 0, MARCA);
  return linhas.join("\n");
}

// name: da frontmatter (sem aspas), para a colisão por nome.
function nomeDaFrontmatter(texto) {
  const linhas = linhasDe(texto);
  if (linhas[0] !== "---") return null;
  const fecha = linhas.indexOf("---", 1);
  for (const l of linhas.slice(1, fecha < 0 ? undefined : fecha)) {
    const g = /^name:\s*(.*?)\s*$/.exec(l);
    if (g) return g[1].replace(/^(["'])(.*)\1$/, "$2").trim().toLowerCase();
  }
  return null;
}

export const pastaDoAmbiente = (m, amb) => `${m.caminhos.ambientes}/${amb.pasta}`;
export const tabelaAmbientes = (m) => m.ambientes.map((a) => ({ id: a.id, nome: a.nome, pasta: pastaDoAmbiente(m, a) }));

// O contexto que o gerador dos textos (gerar.mjs) recebe de um ambiente.
// produtoNaRaiz: o produto que é a própria pasta do ambiente, ou null. administra: o ambiente que enxerga a configuração
// gerada de todos os ambientes e não atende produto. produtoSede: o id do produto da sede, usado no nome das áreas.
export function contextoAmbiente(m, tj, amb) {
  return {
    amb, lista: new Set(papeisDoAmbiente(amb)), pastaAbs: pastaDoAmbiente(m, amb), semTipo: amb.tipo === null,
    produtoNaRaiz: (amb.produtos ?? []).find((pr) => pr.na_raiz === true) ?? null,
    administra: amb.administra === true, raizAmbientes: m.caminhos.ambientes,
    produtoSede: (m.produtos ?? []).find((pr) => pr.sede === true)?.id ?? "sede",
  };
}

// Os papéis do ambiente não estão em m.papeis: a vista troca a lista de papéis pelo maestro e a equipe, para agenteAmbiente
// montar os textos sem saber da diferença.
export function vistaDoAmbiente(m, amb) {
  const maestro = m.papeis.find((p) => p.id === "maestro");
  return { ...m, papeis: [maestro, ...(amb.equipe ?? [])] };
}

const linhaPapel = (p) => {
  if (p.id === "maestro") return `- ${p.nome} (\`${p.id}\`): a skill \`orquestrador:maestro\`, na sessão principal`;
  if (p.chamado_por) return `- ${p.nome} (\`${p.id}\`): responde ao Maestro; chamado pelos líderes`;
  return p.departamento ? `- ${p.nome} (\`${p.id}\`): departamento ${p.departamento}` : `- ${p.nome} (\`${p.id}\`)`;
};
// No ambiente que administra, o produto da sede (sede: true em produtos) aponta para a sede.
const linhaProduto = (pr, pasta, ehSede = false) => (pr.na_raiz
  ? `- ${pr.nome}: a própria pasta (\`${pasta}\`); desenho: \`${SEDE_PADRAO}/${pr.desenho}\``
  : `- ${pr.nome}: \`${ehSede ? SEDE_PADRAO : `${pasta}/${pr.pasta}`}\` (ficha: \`${SEDE_PADRAO}/produtos/${pr.id}.md\`)`);

function agentesMd(m, tj, amb) {
  const ctx = contextoAmbiente(m, tj, amb);
  const adm = ctx.administra ? textoAdministra(ctx, (x) => `\`${x}\``) : null;
  const ehSede = (pr) => ctx.administra && (m.produtos ?? []).some((x) => x.id === pr.id && x.sede === true);
  const porId = new Map(vistaDoAmbiente(m, amb).papeis.map((p) => [p.id, p]));
  const naRaiz = amb.produtos.some((pr) => pr.na_raiz === true);
  const pasta = pastaDoAmbiente(m, amb);
  const papeis = papeisDoAmbiente(amb).map((id) => porId.get(id));
  const parados = paradosDoAmbiente(amb);
  const tipo = amb.tipo === null
    ? "sem tipo (os produtos deste ambiente não têm guia de tipo)"
    : `\`${amb.tipo}\` (guia: \`${SEDE_PADRAO}/produtos/guias/${amb.tipo}.md\`). ${equipeEGuia(ctx.administra)}`;
  return [
    MARCA,
    `# Ambiente ${amb.nome}`,
    "",
    `Gerado pela sede (\`${SEDE_PADRAO}\`) a partir de \`manifesto.json\`; não edite à mão. Para refazer, rode \`node "${SEDE_PADRAO}/scripts/gerar.mjs" ambientes --raiz "<pasta dos ambientes>" --ambiente ${amb.id}\` (na raiz real, acrescente \`--raiz-real\`, só em ambiente com \`raiz_real_liberada\`).`,
    "",
    `- **Pasta:** \`${pasta}\``,
    `- **Tipo:** ${tipo}`,
    "",
    "## Papéis deste ambiente",
    "",
    ...papeis.map(linhaPapel),
    "",
    ...(parados.length ? [
      "## Papéis parados",
      "",
      ...parados.map(({ nome, id, departamento, parado }) =>
        `- ${nome} (\`${id}\`): ${departamento ? `departamento ${departamento}` : "responde ao Maestro"}; parado: ${parado}`),
      "",
    ] : []),
    "## Produtos",
    "",
    ...amb.produtos.map((pr) => linhaProduto(pr, pasta, ehSede(pr))),
    "",
    ...(Array.isArray(amb.regras) ? ["## Regras do ambiente", "", ...amb.regras.map((r, i) => `${i + 1}. ${r}`), ""] : []),
    "## Regras",
    "",
    `1. Siga \`${SEDE_PADRAO}/alcadas.md\` e \`${SEDE_PADRAO}/POLITICAS-GERAIS.md\`, por caminho absoluto; eles prevalecem sobre este texto.`,
    "2. Só os papéis desta lista trabalham aqui. Papel de outro ambiente não existe nesta pasta: não o chame nem peça que o chamem.",
    adm
      ? `3. Esta equipe ${adm.quem}. Ela lê ${adm.le}. Pedido de produto: a sessão certa é a da pasta do ambiente dele. ${adm.muda}`
      : `3. Nenhum papel mexe fora desta pasta (\`${pasta}\`) e dos produtos dela. Da sede, só o que estas regras citam, por caminho absoluto. Pedido de produto de outro ambiente: a sessão certa é a da pasta daquele ambiente.`,
    `4. Continuam na sede, uma vez só: o portão de memória e cota (\`node "${SEDE_PADRAO}/scripts/capacidade.mjs"\`), o registro de delegações (\`${SEDE_PADRAO}/registro/delegacoes/\`, por \`node "${SEDE_PADRAO}/scripts/registro.mjs"\`) e o botão de parar tudo (\`${SEDE_PADRAO}/estado/parar-tudo\`).`,
    naRaiz
      ? "5. Esta pasta não é repositório git: ninguém cria área de trabalho (git worktree) nem repositório aqui."
      : amb.sem_git
      ? `5. Nenhum produto deste ambiente é repositório git: ninguém cria área de trabalho (git worktree) nem repositório aqui. \`${pasta}/.areas/<id>\` é só a área de escrita dos membros do Antigravity.`
      : `5. As áreas de trabalho (git worktree) ficam dentro desta pasta, para a sessão continuar enxergando a equipe: ${adm ? `a da sede, em \`${pasta}/.areas/${ctx.produtoSede}-<assunto>\`; ` : ""}a de um papel de código, em \`${pasta}/.areas/<id do papel>/<assunto-curto>\`.`,
    adm
      ? "6. Abra a sessão de trabalho na pasta do ambiente. O produto desta pasta é a sede: trabalhe nela pela área de trabalho de `.areas` (regra 5), não por uma subpasta."
      : naRaiz
      ? "6. Abra a sessão de trabalho na pasta do ambiente. Aqui o produto é a própria pasta."
      : amb.sem_git
      ? "6. Abra a sessão de trabalho na pasta do ambiente. O Maestro e os papéis acessam cada produto pela subpasta do ambiente."
      : "6. Abra a sessão de trabalho na pasta do ambiente. Se a sessão abrir dentro de um produto que é um repositório git próprio, a busca por `.claude/agents` para na raiz do repositório. O Maestro e os papéis acessam o produto pela subpasta do ambiente.",
    "",
  ].join("\n");
}

// A saída de um ambiente, em memória: [{ rel (relativo à pasta do ambiente, com /), conteudo, posicao }].
// `sede` é de onde se leem config/ e plugin-fontes/ (o repositório desta cópia); o texto usa SEDE_PADRAO.
export function montarAmbiente(m, tj, amb, sede) {
  const contexto = contextoAmbiente(m, tj, amb);
  const vista = vistaDoAmbiente(m, amb);
  const arquivos = [];
  for (const id of contexto.lista) {
    if (id === "maestro") continue;
    const p = vista.papeis.find((x) => x.id === id);
    if (!p) throw new Error(`ambiente ${amb.id}: papel inexistente (${id})`);
    arquivos.push({ rel: `.claude/agents/${id}.md`, conteudo: comMarcaAgente(agenteAmbiente(p, vista, sede, contexto)), posicao: "agente" });
  }
  arquivos.push({ rel: REGRAS_PEDIDO, conteudo: regrasDoPedido(m, amb), posicao: "raiz" });
  arquivos.push({ rel: "AGENTS.md", conteudo: agentesMd(m, tj, amb), posicao: "raiz" });
  arquivos.push({ rel: "CLAUDE.md", conteudo: `${MARCA}\n@AGENTS.md\n`, posicao: "raiz" });
  verificarSaida(m, contexto, arquivos);
  return arquivos;
}

const escaparRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Citações de papel fora da lista em um texto gerado. Devolve [{ id, linha, origem }]. Conta: Agent(...) em qualquer lugar;
// name: na frontmatter; id de papel como palavra inteira (vizinhos sem letra, dígito, "_" ou hífen; não conta `<id>:<algo>`
// nem `<algo>:<id>`, que são nomes de skill com prefixo); nome por extenso do papel.
export function citacoesForaDaLista(texto, lista, porId) {
  const achados = [];
  // Uma citação por papel e linha (a primeira origem vence).
  const achar = (id, origem, linha) => {
    if (lista.has(id) || achados.some((c) => c.id === id && c.linha === linha)) return;
    achados.push({ id, linha, origem });
  };
  const linhas = String(texto).replace(/^\uFEFF/, "").split("\n").map((l) => l.replace(/\r$/, ""));
  const fim = linhas[0] === "---" ? linhas.indexOf("---", 1) : -1;
  linhas.forEach((l, i) => {
    const linha = i + 1;
    for (const g of l.matchAll(/Agent\(([^)]*)\)/g)) {
      for (const x of g[1].split(",").map((s) => s.trim()).filter(Boolean)) achar(x.toLowerCase(), "Agent", linha);
    }
    if (fim > 0 && i > 0 && i < fim) {
      const g = /^name:\s*(.*?)\s*$/.exec(l);
      if (g) achar(g[1].replace(/^(["'])(.*)\1$/, "$2").trim().toLowerCase(), "name", linha);
    }
    for (const [id, nome] of porId) {
      if (lista.has(id)) continue;
      // Papel de fora entra com o próprio id como nome (verificarSaida): nele vale só a busca pelo id, abaixo.
      if (nome !== id && new RegExp(`(?<![\\p{L}\\p{N}_])${escaparRegex(nome)}(?![\\p{L}\\p{N}_])`, "u").test(l)) achar(id, `nome ${nome}`, linha);
      const re = new RegExp(`(?<![\\p{L}\\p{N}_-])${escaparRegex(id)}(?![\\p{L}\\p{N}_-])`, "giu");
      for (const mt of l.matchAll(re)) {
        if (/^:\p{L}/u.test(l.slice(mt.index + mt[0].length))) continue;
        if (/[\p{L}\p{N}_-]+:$/u.test(l.slice(0, mt.index))) continue;
        achar(id, "palavra", linha);
      }
    }
  });
  return achados;
}

// Citações de papel retirado (papeis_retirados), sem diferenciar maiúsculas. Id com hífen: palavra inteira. Id de uma
// palavra (design, research: palavras comuns): só onde é sem dúvida um papel: código isolado (`id`), linha PARA, perfil
// (papeis/id.md), agente (.claude/agents/id.md), --papel id e orquestrador:id. "Agent(...)" e "name:" já são pegos por
// citacoesForaDaLista. A tabela é lida aqui só para recusar, nunca para autorizar.
export function citacoesRetiradas(texto, lista, retirados) {
  const achados = [];
  const linhas = String(texto).split("\n");
  for (const id of retirados) {
    if (lista.has(id)) continue;
    const re = id.includes("-")
      ? new RegExp(`(?<![\\p{L}\\p{N}_-])${escaparRegex(id)}(?![\\p{L}\\p{N}_-])`, "iu")
      : new RegExp([
        `\`${escaparRegex(id)}\``,
        `(?<![\\p{L}\\p{N}_-])PARA\\s+${escaparRegex(id)}\\s*:`,
        `(?:papeis|\\.claude/agents)/${escaparRegex(id)}\\.md`,
        `(?:--papel[\\s=]+|(?<![\\p{L}\\p{N}_-])orquestrador:)${escaparRegex(id)}(?![\\p{L}\\p{N}_-])`,
      ].join("|"), "iu");
    linhas.forEach((l, i) => { if (re.test(l)) achados.push({ id, linha: i + 1, origem: "retirado" }); });
  }
  return achados;
}

// Varredura de saída: texto proibido e citação de papel fora da lista (citacoesForaDaLista).
// Conta como papel: o maestro, a equipe do ambiente (id e nome) e, das outras equipes, só o id com hífen, no lugar do nome:
// nomes e ids de uma palavra são palavras comuns e dariam falso positivo.
function verificarSaida(m, { amb, lista }, arquivos) {
  const deFora = m.ambientes.flatMap((a) => a.equipe ?? []).filter(({ id }) => id.includes("-")).map(({ id }) => [id, id]);
  const porId = new Map([...deFora, ...[...m.papeis, ...(amb.equipe ?? [])].map(({ id, nome }) => [id, nome])]);
  const listaAgentesMd = new Set([...lista, ...paradosDoAmbiente(amb).map(({ id }) => id)]);
  const retirados = (m.papeis_retirados ?? []).map(({ id }) => id);
  for (const a of arquivos) {
    const achado = a.conteudo.match(PROIBIDO_NO_PLUGIN);
    if (achado) throw new Error(`${amb.id}/${a.rel}: texto proibido (${achado[0]})`);
    const quem = a.rel === "AGENTS.md" ? listaAgentesMd : lista;
    const fora = [...citacoesForaDaLista(a.conteudo, quem, porId), ...citacoesRetiradas(a.conteudo, quem, retirados)];
    if (fora.length) {
      throw new Error(`${amb.id}/${a.rel}: papel fora do ambiente (${fora.map((c) => `${c.id}, ${c.origem}, linha ${c.linha}`).join("; ")})`);
    }
  }
}

// ------------------------------------------------------------------------------------------------ caminhos e links

const dentroOuIgual = (alvo, base) => {
  const rel = relative(base, alvo);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};
// Caminho real do maior trecho que existe (link, junção e nome curto resolvidos), mais o resto como está.
function realDoQueExiste(caminho, rotulo) {
  let atual = resolve(caminho);
  const resto = [];
  for (;;) {
    // lstat, não existsSync: um link ou junção pendente (alvo que não existe) também "existe" e é resolvido; se não der
    // para resolver, é recusado.
    if (lstatOuNull(atual)) {
      try {
        return join(realpathSync.native(atual), ...resto);
      } catch (e) {
        throw new Error(`${rotulo}: link ou junção pendente em ${atual} (${e.code})`);
      }
    }
    const acima = dirname(atual);
    if (acima === atual) return join(atual, ...resto);
    resto.unshift(basename(atual));
    atual = acima;
  }
}

const ERRO_RAIZ = "--raiz";
const ERRO_RAIZ_REAL = "--raiz-real";

// Recusa a raiz real dos ambientes (caminhos.ambientes) e o que fica dentro dela, pelo caminho pedido e pelo caminho real.
function recusarRaizReal(alvo, m) {
  const cadastrada = m.caminhos.ambientes;
  const bases = [resolve(cadastrada), realDoQueExiste(cadastrada, ERRO_RAIZ)];
  for (const caminho of [resolve(alvo), realDoQueExiste(alvo, ERRO_RAIZ)]) {
    if (bases.some((base) => dentroOuIgual(caminho, base))) {
      throw new Error(`${ERRO_RAIZ}: a raiz real dos ambientes (${cadastrada}) só com --raiz-real; recebida: ${alvo}`);
    }
  }
}

// Sem --raiz-real, a raiz é qualquer pasta, menos a raiz real dos ambientes e o que fica dentro dela (é o ensaio). Com
// --raiz-real, só caminhos.ambientes (que não seja link nem junção), num ambiente que declare raiz_real_liberada. Resolve
// ".." e devolve o caminho real.
export function raizPermitida(raiz, m, { raizReal = false, ambiente } = {}) {
  if (typeof raiz !== "string" || !raiz.trim()) throw new Error("--raiz é obrigatória (sem padrão)");
  if (!raizReal) {
    recusarRaizReal(raiz, m);
    return realDoQueExiste(raiz, ERRO_RAIZ);
  }
  if (!ambiente) throw new Error("--raiz-real exige --ambiente");
  if (m.ambientes.find((a) => a.id === ambiente)?.raiz_real_liberada !== true) {
    throw new Error(`ambiente ${ambiente} não liberado para a raiz real (raiz_real_liberada)`);
  }
  const real = realDoQueExiste(raiz, ERRO_RAIZ_REAL);
  const cadastrada = m.caminhos.ambientes;
  // A própria caminhos.ambientes não pode ser link nem junção, nem apontar para outro lugar.
  if (lstatOuNull(cadastrada)?.isSymbolicLink() || !mesmoCaminho(realDoQueExiste(cadastrada, ERRO_RAIZ_REAL), resolve(cadastrada))) {
    throw new Error(`--raiz-real recusa caminhos.ambientes que é link ou junção (${cadastrada})`);
  }
  const esperada = realDoQueExiste(cadastrada, ERRO_RAIZ_REAL);
  if (!mesmoCaminho(real, esperada)) throw new Error(`--raiz-real aceita somente caminhos.ambientes (${esperada}); recebida: ${real}`);
  return esperada;
}

function afirmarDentro(alvo, pasta) {
  const a = resolve(alvo);
  const p = resolve(pasta);
  if (!dentroOuIgual(a, p) || mesmoCaminho(a, p)) throw new Error(`escrita fora da pasta do ambiente recusada: ${a}`);
}

// ------------------------------------------------------------------------------------------------- pré-voo e escrita

function escolherPreservado(dir, rel, existentes, original) {
  const base = basename(rel, ".md");
  const familia = new RegExp(`^${escaparRegex(base)}\\.preservado(?:-\\d+)?\\.md$`, "i");
  for (const nome of [...existentes].sort()) {
    if (familia.test(nome) && instantaneo(join(dir, nome))?.bytes.equals(original.bytes)) {
      // O existente fica no lugar. O original vai ao diário por rename, para a volta recompor ambos.
      return { nome };
    }
  }
  for (let i = 1; ; i++) {
    const nome = `${base}.preservado${i === 1 ? "" : `-${i}`}.md`;
    const caminho = join(dir, nome);
    if (!lstatOuNull(caminho)) {
      existentes.add(nome);
      return { nome, destino: nome };
    }
  }
}

// Plano em memória, incluindo bytes e identidade dos arquivos que podem ser movidos.
function planejar(m, tj, amb, dir, arquivos, usuario, erros, ctx) {
  const diarios = diariosDoAmbiente(dir, amb.id);
  const pendente = diarios.find(({ diario }) => !diario.desfeito && (!diario.concluido || diario.restantes !== undefined));
  if (pendente) throw new Error(`diário incompleto em ${pendente.pasta}; rode ${comandoDesfazer(amb.id, ctx)}`);
  const agentes = join(dir, ".claude", "agents");
  pastaSegura(dirname(agentes));
  const temAgentes = pastaSegura(agentes);
  const gerar = new Set(arquivos.filter((a) => a.posicao === "agente").map((a) => basename(a.rel, ".md").toLowerCase()));
  const saida = new Set(arquivos.map((a) => a.rel.toLowerCase()));
  const originais = new Map();
  const preservados = new Set();
  const movidos = [];
  const mudancas = [];
  const colisao = (motivo) => erros.push(`colisão em ${amb.id}: ${motivo}`);
  if (pastaSegura(dir)) {
    for (const nome of readdirSync(dir).filter((n) => PRESERVADO.test(n))) {
      const st = lstatOuNull(join(dir, nome));
      if (st?.isSymbolicLink()) throw new Error(`link recusado no lugar de arquivo preservado: ${nome}`);
      if (st?.isFile()) preservados.add(nome);
    }
  }
  for (const a of arquivos) {
    const alvo = resolve(dir, a.rel);
    afirmarDentro(alvo, dir);
    const original = instantaneo(alvo);
    if (!original) continue;
    originais.set(a.rel, original);
    if (marcado(original.bytes, a.posicao)) continue;
    if (a.posicao !== "raiz" || a.rel.includes("/")) { colisao(`${alvo} (existe sem a marca)`); continue; }
    const { nome, destino } = escolherPreservado(dir, a.rel, preservados, original);
    movidos.push({ rel: a.rel, original, preservado: destino });
    mudancas.push({ categoria: "PRESERVADO", rel: nome });
  }
  const claude = arquivos.find((a) => a.rel === "CLAUDE.md");
  for (const nome of [...preservados].sort()) claude.conteudo += `@${nome}\n`;
  verificarSaida(m, contextoAmbiente(m, tj, amb), [claude]);
  for (const a of arquivos) {
    const original = originais.get(a.rel);
    a.categoria = !original ? "CRIADO" : original.bytes.equals(Buffer.from(a.conteudo)) ? "MANTIDO" : "SOBRESCRITO";
    mudancas.push({ categoria: a.categoria, rel: a.rel });
    if (a.categoria === "SOBRESCRITO" && marcado(original.bytes, a.posicao)) movidos.push({ ...a, original });
  }
  if (temAgentes) {
    for (const nome of readdirSync(agentes)) {
      const caminho = join(agentes, nome);
      const st = lstatOuNull(caminho);
      if (!st || !nome.toLowerCase().endsWith(".md")) continue;
      const rel = `.claude/agents/${nome}`;
      if (st.isSymbolicLink()) throw new Error(`link recusado em .claude/agents: ${caminho}`);
      if (!st.isFile() || saida.has(rel.toLowerCase())) continue;
      const original = instantaneo(caminho);
      if (marcado(original.bytes, "agente")) {
        movidos.push({ rel, original, posicao: "agente" });
        mudancas.push({ categoria: "APAGADO", rel });
      } else {
        const nomeFm = nomeDaFrontmatter(original.bytes);
        if (nomeFm && gerar.has(nomeFm)) colisao(`${caminho} (sem a marca, com name: ${nomeFm}, que é um papel a gerar)`);
      }
    }
  }
  const skills = join(dir, ".claude", "skills");
  const stSkills = lstatOuNull(skills);
  if (stSkills?.isSymbolicLink()) throw new Error("link recusado em .claude/skills");
  if (stSkills?.isDirectory()) {
    for (const nome of readdirSync(skills)) {
      if (gerar.has(nome.toLowerCase())) {
        colisao(`pasta de habilidade com o nome de um papel de ${amb.id}: ${nome}`);
      }
    }
  }
  for (const nome of usuario) {
    if (gerar.has(nome.replace(/\.md$/i, "").toLowerCase())) {
      colisao(`agente do usuário com o nome de um papel de ${amb.id}: ${nome}`);
    }
  }
  const ultimoCarimbo = Number(basename(diarios[0]?.pasta ?? "0").split("-")[0]);
  return { amb, dir, arquivos, movidos, mudancas, ultimoCarimbo };
}

// O comando inteiro, com --raiz-real quando a rodada é na raiz real.
const comandoDesfazer = (id, { base, raizReal }) => `node "${SEDE_PADRAO}/scripts/gerar.mjs" ambientes desfazer --raiz "${base}" --ambiente ${id}${raizReal ? " --raiz-real" : ""}`;

function ambientesSelecionados(m, id) {
  if (id === undefined) return m.ambientes;
  const selecionado = m.ambientes.find((amb) => amb.id === id);
  if (!selecionado) throw new Error(`ambiente desconhecido: ${id}`);
  return [selecionado];
}

export function gerarAmbientes({ m, tj, sede, raiz, ambiente, raizReal, mostrar, agentesUsuario, _passo }) {
  const selecionados = ambientesSelecionados(m, ambiente);
  const base = raizPermitida(raiz, m, { raizReal, ambiente });
  pastaSegura(base);
  let usuario = [];
  if (agentesUsuario !== undefined) {
    if (typeof agentesUsuario !== "string" || !lstatOuNull(agentesUsuario)?.isDirectory()) {
      throw new Error(`--agentes-usuario precisa ser uma pasta que existe (${agentesUsuario})`);
    }
    // Só os nomes dos arquivos: o conteúdo não é lido.
    usuario = readdirSync(agentesUsuario).filter((n) => n.toLowerCase().endsWith(".md"));
  }
  const erros = [];
  const planos = selecionados.map((amb) => {
    if (raizReal && amb.equipe?.some((membro) => membro.pendencias?.length)) {
      const pendencias = amb.equipe.filter((membro) => membro.pendencias?.length)
        .map((membro) => `${membro.id}: ${membro.pendencias.join(", ")}`);
      throw new Error(`pendências no ambiente ${amb.id}: ${pendencias.join("; ")}`);
    }
    const dir = resolve(base, amb.pasta);
    afirmarDentro(dir, base);
    if (!raizReal) recusarRaizReal(dir, m);
    const arquivos = montarAmbiente(m, tj, amb, sede);
    return planejar(m, tj, amb, dir, arquivos, usuario, erros, { base, raizReal });
  });
  if (erros.length) throw new Error(`nada foi escrito:\n- ${erros.join("\n- ")}`);
  if (!mostrar) transacionar(planos, marcado, _passo);
  return planos.map(({ amb, dir, mudancas }) => ({
    id: amb.id, pasta: dir, mudancas,
    escritos: mudancas.filter(({ categoria }) => categoria === "CRIADO" || categoria === "SOBRESCRITO").length,
    apagados: mudancas.filter(({ categoria }) => categoria === "APAGADO").map(({ rel }) => join(dir, rel)),
  }));
}

export function desfazerAmbiente({ m, raiz, ambiente, raizReal }) {
  if (!ambiente) throw new Error("ambientes desfazer exige --ambiente");
  const [amb] = ambientesSelecionados(m, ambiente);
  const base = raizPermitida(raiz, m, { raizReal, ambiente });
  const dir = resolve(base, amb.pasta);
  afirmarDentro(dir, base);
  if (!raizReal) recusarRaizReal(dir, m);
  const diarios = diariosDoAmbiente(dir, ambiente).filter(({ diario }) => !diario.desfeito);
  const item = diarios.find(({ diario }) => !diario.concluido || diario.restantes !== undefined) ?? diarios[0];
  if (!item) throw new Error(`nenhuma rodada para desfazer em ${ambiente}`);
  const avisos = desfazerDiario(item, marcado);
  return [`Desfeito ${ambiente}: ${join(item.pasta, "diario.json")}`, ...avisos.map((aviso) => `Aviso: ${aviso}`)].join("\n");
}

// ---------------------------------------------------------------------------------------------------- linha de comando

export function onde(m, pasta) {
  const a = ambienteDaPasta(pasta, tabelaAmbientes(m));
  return a ? `Ambiente desta sessão: ${a.nome} (${a.pasta})` : "Fora de ambiente: sem papéis";
}

const esteArquivo = fileURLToPath(import.meta.url);
if (ehPrincipal(import.meta.url)) {
  const [comando, pasta] = process.argv.slice(2);
  if (comando !== "onde") {
    console.error("uso: node scripts/ambientes.mjs onde [pasta]  (a geração é node scripts/gerar.mjs ambientes --raiz <pasta>)");
    process.exit(2);
  }
  const m = JSON.parse(readFileSync(join(dirname(esteArquivo), "..", "manifesto.json"), "utf8"));
  console.log(onde(m, pasta ?? process.cwd()));
}
