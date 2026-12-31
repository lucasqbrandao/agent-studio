// Checagem antes de delegar: recusa se o ambiente puder driblar as regras de bloqueio de comandos git por configuração.
// Recusa quando:
//  - existe alguma chave alias.*, include.*, includeIf.* ou core.fsmonitor em qualquer escopo (repositório, global ou system);
//  - existe, em qualquer escopo, alguma chave que manda o git rodar um programa (CHAVES_DE_EXECUCAO, abaixo);
//  - core.hooksPath tem valor fora da lista fechada (.husky/_ e .husky, comparação exata) em qualquer escopo;
//  - existe no ambiente alguma variável GIT_CONFIG*, outra com que o git rode um programa ou troque de repositório, ou uma
//    que injete código ou configuração no shell (ver verificar).
// Confere só a EXISTÊNCIA: o git roda com --name-only (só nomes saem, nunca valores) e as variáveis são lidas pelo nome.
// Exceções, em que o valor é lido só para comparar e nunca exibido: core.hooksPath, as poucas chaves que a instalação padrão
// do git e do git-lfs traz (lista fechada abaixo), HOME e os dois editores do git.
// Ficam de fora, de propósito: credential.* (nunca é nem lido) e PAGER, EDITOR e VISUAL, que valem para o shell inteiro.
// Uso: node scripts/checar-git-config.mjs <diretório do produto>   (código 0 = passa; 1 = recusa, motivo em stderr)
import { spawnSync } from "node:child_process";
import { ehPrincipal } from "./principal.mjs";

// Chaves que recebem um comando ou o caminho de um programa, pela documentação do git-config (git 2.55), mais as que liberam
// o transporte ext::, que roda o comando escrito na URL. Vale a existência: em pager.* e submodule.*.update, por exemplo, o
// valor pode ser um comando. Ancoradas com $ para não casar nomes parecidos (core.pagerx, diff.tool, remote.x.url).
const CHAVES_DE_EXECUCAO = [
  "core\\.(sshcommand|pager|editor|askpass|gitproxy|alternaterefscommand)$",
  "(sequence\\.editor|diff\\.external|interactive\\.difffilter|init\\.templatedir|imap\\.tunnel|instaweb\\.httpd)$",
  "(uploadpack\\.packobjectshook|gc\\.recentobjectshook)$",
  "(pager|filter|hook)\\.",
  "gpg\\.(.*\\.)?(program|defaultkeycommand)$",
  "diff\\..*\\.(command|textconv)$",
  "merge\\..*\\.driver$",
  "(trailer|tar)\\..*\\.(command|cmd)$",
  "(difftool|mergetool|guitool|browser|man)\\..*\\.(cmd|path)$",
  "remote\\..*\\.(uploadpack|receivepack|vcs)$",
  "submodule\\..*\\.update$",
  "sendemail\\.(.*\\.)?(smtpserver|sendmailcmd|tocmd|cccmd|headercmd)$",
  "protocol\\.(ext\\.)?allow$",
];
// Em minúsculas porque o git normaliza seção e variável (a subseção mantém a caixa). core.hooksPath não está aqui: tem
// chamada própria (argsHooksPath), porque o VALOR dele é comparado. Sintaxe comum ao RegExp e ao --get-regexp do git (ERE).
export const PADRAO_CHAVES = `^(alias\\.|include\\.|includeif\\.|core\\.fsmonitor|${CHAVES_DE_EXECUCAO.join("|")})`;

// Lista fechada por NOME + ESCOPO + VALOR das chaves de execução que a instalação padrão traz de fábrica: o gitconfig de
// sistema do Git for Windows (textconv do astextplain e as 4 do LFS) e o global criado por `git lfs install` (as 4 do LFS).
// Qualquer outro nome, escopo ou valor recusa (local, worktree, linha de comando, valor alterado, nome a mais).
const LFS = { "filter.lfs.clean": "git-lfs clean -- %f", "filter.lfs.smudge": "git-lfs smudge -- %f", "filter.lfs.process": "git-lfs filter-process", "filter.lfs.required": "true" };
export const FECHADA_POR_ESCOPO = {
  system: { "diff.astextplain.textconv": "astextplain", ...LFS },
  global: { ...LFS },
};
// nomes da lista fechada (união dos escopos), para pedir o valor só destes ao git
export const NOMES_FECHADA = [...new Set(Object.values(FECHADA_POR_ESCOPO).flatMap((o) => Object.keys(o)))];
export const PADRAO_FECHADA = `^(${NOMES_FECHADA.map((n) => n.replace(/\./g, "\\.")).join("|")})$`;
// Toda chamada ao git usa -z: cada campo termina em NUL, então um valor com quebra de linha não vira outro registro, e o
// caminho da origem vem cru, sem as aspas e os escapes que o git põe em nome com acento
// (https://git-scm.com/docs/git-config, opção -z).
// Chamada própria que pede o valor SÓ dos nomes da lista fechada (só comparado, nunca exibido).
export const argsFechada = (dir) => ["-C", dir, "config", "--show-origin", "-z", "--get-regexp", PADRAO_FECHADA];
const caminhoDe = (origem) => /^file:(.*)$/is.exec(origem)?.[1].replace(/[\\/]+/g, "/") ?? null;
// system = etc/gitconfig da instalação do git; global = ~/.gitconfig ou ~/.config/git/config (caminho absoluto, nunca o .git/config local)
export const escopoFechada = (origem) => {
  const f = caminhoDe(origem);
  if (f === null) return null;
  if (/(^|\/)etc\/gitconfig$/.test(f)) return "system";
  if (/^([A-Za-z]:)?\//.test(f) && (/\/\.gitconfig$/.test(f) || /\/\.config\/git\/config$/.test(f)) && !/(^|\/)\.git\/config(\.worktree)?$/.test(f)) return "global";
  return null;
};
// Os registros de uma saída com --show-origin -z: pares [origem, resto]. Falha fechada: se algum pedaço não se deixa ler
// (saída vazia com o git dizendo que achou, falta do NUL final, número ímpar de campos, origem vazia), devolve null e quem
// chama recusa; nada é descartado.
export function lerPares(saida) {
  const partes = saida.split("\0");
  if (partes.pop() !== "" || !partes.length || partes.length % 2) return null;
  const pares = [];
  for (let k = 0; k < partes.length; k += 2) {
    if (partes[k] === "") return null;
    pares.push([partes[k], partes[k + 1]]);
  }
  return pares;
}
// Com --get-regexp e sem --name-only, o resto é "<chave>\n<valor>". Só a PRIMEIRA quebra de linha separa os dois: outra
// fica no valor, que então deixa de ser igual ao canônico.
const lerComValor = (saida) => {
  const registros = lerPares(saida)?.map(([origem, resto]) => {
    const i = resto.indexOf("\n");
    return i < 1 ? null : { origem, chave: resto.slice(0, i), valor: resto.slice(i + 1) };
  });
  return registros?.every(Boolean) ? registros : null;
};

// Caminho do perfil em uma só grafia, para comparar HOME com USERPROFILE: barras normais, "C:" vira "/c", sem barra final,
// sem diferenciar caixa.
export const normalizaPerfil = (p) => p.replace(/\\+/g, "/").replace(/^([A-Za-z]):(?=\/|$)/, (_, d) => `/${d}`).replace(/\/+$/, "").toLowerCase();

// Argumentos do git, sem o executável. --name-only: nenhum valor sai. --show-origin: diz o escopo/arquivo de cada nome.
export const argsGit = (dir) => ["-C", dir, "config", "--name-only", "--show-origin", "-z", "--get-regexp", PADRAO_CHAVES];

// Lista fechada de valores de core.hooksPath (caminhos relativos do husky, dentro do repositório), comparação exata.
// O valor nunca vai para motivo, nota nem saída; só o escopo.
export const HOOKSPATH_PERMITIDOS = new Set([".husky/_", ".husky"]);
// Chamada própria do git que pede SÓ core.hooksPath (valor e origem). Nunca pede credential.*.
export const argsHooksPath = (dir) => ["-C", dir, "config", "--show-origin", "-z", "--get-all", "core.hooksPath"];

// Variáveis com que o git roda outro programa ou passa a usar outro repositório que não o conferido.
const VARIAVEIS_DO_GIT = /^GIT_(SSH|SSH_COMMAND|PAGER|EDITOR|SEQUENCE_EDITOR|ASKPASS|EXTERNAL_DIFF|PROXY_COMMAND|EXEC_PATH|TEMPLATE_DIR|ALLOW_PROTOCOL|DIR|COMMON_DIR|WORK_TREE)$/i;
// O Claude Code define GIT_EDITOR=true em todo comando Bash, para nenhum editor abrir: nos dois editores, os comandos que não
// fazem nada passam (comparação exata).
const EDITOR_QUE_NAO_FAZ_NADA = new Set(["true", ":"]);
const editorInofensivo = (nome, valor) => /^GIT_(SEQUENCE_)?EDITOR$/i.test(nome) && EDITOR_QUE_NAO_FAZ_NADA.has(valor);

// Origem = "file:<caminho>", "command line:" ou "standard input:".
const escopoDe = (origem) => {
  if (/^command line/i.test(origem)) return "linha de comando";
  if (/^standard input/i.test(origem)) return "entrada padrão";
  const f = caminhoDe(origem);
  if (f === null) return origem;
  // o git mostra o arquivo local como caminho relativo (".git/config"); o global e o system, como caminho absoluto
  if (/(^|\/)\.git\/config(\.worktree)?$/.test(f)) return `local do repositório (${f})`;
  if (/\.gitconfig$/.test(f) || /\/\.config\/git\/config$/.test(f)) return `global (${f})`;
  return `system ou outro (${f})`;
};

/**
 * @param {string} dir diretório do produto
 * @param {{ env?: Record<string,string|undefined>, envGit?: Record<string,string|undefined>, exec?: Function }} [op]
 *   env: ambiente cujos NOMES são conferidos (padrão process.env); envGit: ambiente do processo git (padrão env);
 *   exec: substituto de spawnSync (testes)
 * @returns {{ ok: boolean, motivos: string[], notas: string[] }}
 */
export function verificar(dir, { env = process.env, envGit, exec = spawnSync } = {}) {
  const motivos = [];
  const notas = [];
  // variáveis: só o nome
  for (const nome of Object.keys(env).filter((n) => /^GIT_CONFIG/i.test(n)).sort()) {
    motivos.push(`variável de ambiente ${nome} presente (escopo: ambiente); qualquer GIT_CONFIG* recusa a delegação`);
  }
  for (const nome of Object.keys(env).filter((n) => VARIAVEIS_DO_GIT.test(n) && !editorInofensivo(n, env[n])).sort()) {
    motivos.push(`variável de ambiente ${nome} presente (escopo: ambiente); variável com que o git roda outro programa ou troca de repositório recusa a delegação`);
  }
  // Código antes de todo bash não interativo (BASH_ENV, ENV), funções exportadas que redefinem comandos (BASH_FUNC_*),
  // config global fora do lugar (XDG_CONFIG_HOME) e script que o Claude Code carrega em todo comando Bash
  // (CLAUDE_ENV_FILE): só pelo nome, sem diferenciar caixa, como GIT_CONFIG*.
  for (const nome of Object.keys(env).filter((n) => /^(BASH_ENV|ENV|XDG_CONFIG_HOME|CLAUDE_ENV_FILE)$/i.test(n) || /^BASH_FUNC_/i.test(n)).sort()) {
    motivos.push(`variável de ambiente ${nome} presente (escopo: ambiente); BASH_ENV, ENV, BASH_FUNC_*, XDG_CONFIG_HOME e CLAUDE_ENV_FILE recusam a delegação`);
  }
  // HOME diferente do perfil do usuário: config global fabricada herdada. O VALOR é comparado e nunca exibido (nem o do HOME nem o do perfil).
  const nomeEnv = (alvo) => Object.keys(env).find((n) => n.toUpperCase() === alvo);
  const home = env[nomeEnv("HOME")], perfil = env[nomeEnv("USERPROFILE")];
  if (home !== undefined && home !== "") {
    if (perfil === undefined || perfil === "") motivos.push("variável de ambiente HOME definida sem USERPROFILE para comparar (escopo: ambiente); o valor não é exibido e a delegação é recusada");
    else if (normalizaPerfil(home) !== normalizaPerfil(perfil)) motivos.push("variável de ambiente HOME diferente do perfil do usuário (escopo: ambiente); o valor não é exibido e a delegação é recusada");
  }
  const r = exec("git", argsGit(dir), { encoding: "utf8", env: envGit ?? env });
  if (r.error) {
    motivos.push(`não consegui rodar o git para checar a configuração: ${r.error.message}`);
  } else if (r.status === 0) {
    const nomes = lerPares(r.stdout ?? "");
    if (!nomes) motivos.push("a saída do git ao checar a configuração não se deixou ler; sem checagem não delego");
    let comValor; // lido sob demanda, só se algum nome da lista fechada aparecer
    for (const [origem, chave] of nomes ?? []) {
      const escopo = escopoFechada(origem);
      if (escopo && Object.hasOwn(FECHADA_POR_ESCOPO[escopo], chave)) {
        if (comValor === undefined) {
          const v = exec("git", argsFechada(dir), { encoding: "utf8", env: envGit ?? env });
          comValor = v.error || v.status !== 0 ? null : lerComValor(v.stdout ?? "");
        }
        if (comValor === null) {
          motivos.push(`chave de configuração ${chave} existe (escopo: ${escopoDe(origem)}), mas o valor não se deixou ler; sem comparar com a lista fechada, a delegação é recusada`);
          continue;
        }
        const linhas = comValor.filter((x) => x.origem === origem && x.chave === chave);
        if (linhas.length > 0 && linhas.every((x) => x.valor === FECHADA_POR_ESCOPO[escopo][chave])) { notas.push(`${chave} na lista fechada (escopo: ${escopo}; nome e valor conferidos, valor não exibido)`); continue; }
        motivos.push(`chave de configuração ${chave} existe (escopo: ${escopoDe(origem)}) com valor fora da lista fechada; o valor não é exibido e a delegação é recusada`);
        continue;
      }
      motivos.push(`chave de configuração ${chave} existe (escopo: ${escopoDe(origem)}); alias.*, include.*, includeIf.*, core.fsmonitor e as chaves de execução, que mandam o git rodar um programa, recusam a delegação`);
    }
  } else if (r.status !== 1) {
    // 1 = nenhuma chave casou (é o caminho feliz). Qualquer outro código: não deu para checar, recusa por segurança.
    motivos.push(`o git saiu com código ${r.status} ao checar a configuração; sem checagem não delego`);
  }
  // core.hooksPath: chamada própria; só o valor é comparado, com a lista fechada, e nunca sai.
  const h = exec("git", argsHooksPath(dir), { encoding: "utf8", env: envGit ?? env });
  if (h.error) {
    motivos.push(`não consegui rodar o git para checar core.hooksPath: ${h.error.message}`);
  } else if (h.status === 0) {
    const valores = lerPares(h.stdout ?? "");
    if (!valores) motivos.push("a saída do git ao checar core.hooksPath não se deixou ler; sem checagem não delego");
    for (const [origem, valor] of valores ?? []) {
      const escopo = escopoDe(origem);
      if (HOOKSPATH_PERMITIDOS.has(valor)) notas.push(`core.hooksPath na lista (escopo: ${escopo})`);
      else motivos.push(`core.hooksPath fora da lista (escopo: ${escopo}); só a lista fechada passa e o valor não é exibido`);
    }
  } else if (h.status !== 1) {
    motivos.push(`o git saiu com código ${h.status} ao checar core.hooksPath; sem checagem não delego`);
  }
  return { ok: motivos.length === 0, motivos, notas };
}

if (ehPrincipal(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error("uso: node scripts/checar-git-config.mjs <diretório do produto>"); process.exit(2); }
  const { ok, motivos, notas } = verificar(dir);
  for (const n of notas) console.error(`aviso: ${n}`);
  if (!ok) { for (const m of motivos) console.error(`FALHA: ${m}`); process.exit(1); }
}
