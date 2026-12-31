// Fonte única do uso das outras IAs (Antigravity, Copilot, Codex, Perplexity e Muse), comum aos agentes (scripts/gerar.mjs)
// e aos atalhos do plugin (scripts/atalhos.mjs): os montadores das linhas de comando, os limites medidos de cada CLI, com o
// porquê, e as frases comuns. O que é só de um dos dois fica no gerador dele; o que diverge entre eles entra aqui como
// parâmetro. Módulo folha: importa só manifesto.mjs, nunca gerar.mjs nem atalhos.mjs. scripts/ias.test.mjs prova por
// mutação que uma troca aqui chega aos agentes e aos atalhos.
import { ESFORCO_MAXIMO_MODELO, ESFORCOS, MODELOS } from "./manifesto.mjs";

// ---------------------------------------------------------------------------------------------------------------
// Comum a todas as IAs.

export const NOME_IA = { antigravity: "Antigravity", copilot: "Copilot", codex: "Codex", perplexity: "Perplexity", muse: "Muse" };

// Quando usar cada IA (texto dos atalhos; dentro de um ambiente decide a hierarquia).
export const QUANDO_IA = {
  antigravity: "Pedido de imagem, vídeo ou do Google Drive, Docs, Sheets e Agenda.",
  copilot: "Pedido do ecossistema GitHub: issues, pull requests, repositórios, Actions.",
  codex: "Pedido do ecossistema OpenAI, ou quando o fundador pedir o Codex pelo nome.",
  perplexity: "Pesquisa na web, atual, com fontes.",
  muse: "Pedido do ecossistema Meta: Instagram, Facebook, Threads, Messenger, Meta Business.",
};

// Lista de caminhos de segredo. Vai em todo corpo e abre todo pedido às CLIs de outras IAs, porque as regras de "negar"
// do settings.json valem para o Claude, não para o processo do agy, do copilot ou do codex.
export const SEGREDOS = "Nunca leia nem imprima `.env`, arquivos de login ou de autenticação, cookies, tokens, chaves, `~/.ssh`, `~/.codex` (os arquivos de login do Codex), `dados/`, `copias/` nem `~/.claude`.";
export const ABERTURA_PEDIDO = `Regra de segredos, para você que roda sem as travas do Claude: ${SEGREDOS}`;

// O plugin não pode citar a liberação total de nenhuma CLI.
export const PROIBIDO_NO_PLUGIN = /--allow-all|--yolo\b/i;

// O pedido às CLIs nunca vai entre aspas na linha de comando: crase, `$(` e aspas do texto virariam comando ou quebrariam
// a linha. Quem chama grava o pedido num arquivo de <sede>/estado/tmp, e a linha só manda a CLI ler esse arquivo. O
// caminho vai sempre entre aspas (o da sede pode ter espaço). A linha é um comando simples, sem `$(cat …)`, para as regras
// de permissão do Claude Code casarem (comando composto vai sempre ao classificador).
export const MARCA_HORA = "<AAAAMMDD-HHMMSS>";
// Como quem chama obtém a data e a hora de agora para MARCA_HORA (só dígitos e hífen).
export const COMANDO_HORA = "date +%Y%m%d-%H%M%S";
export const arquivoPedido = (p, sede) => `${sede}/estado/tmp/${p.id}-${MARCA_HORA}.txt`;
export const arquivoResposta = (p, sede) => `${sede}/estado/tmp/${p.id}-${MARCA_HORA}-resposta.txt`;
export const textoPedido = (arquivo) => `Leia o pedido completo no arquivo ${arquivo} e siga-o como se estivesse escrito aqui.`;
export const pedidoDe = (p, sede) => `"${textoPedido(arquivoPedido(p, sede))}"`;

// Timeout da ferramenta Bash (o máximo dela) para as chamadas às CLIs.
export const TIMEOUT_BASH = 600000;

// ---------------------------------------------------------------------------------------------------------------
// Antigravity (agy).

// Dentro do --sandbox, `--settings` só desta chamada com toolPermission proceed-in-sandbox aprova sozinho o que roda dentro
// e segura o que tenta sair. O Google sai do --sandbox (internet com o login do usuário), e o agy pede permissão por
// comando de dados, sem regra que libere o Google inteiro: a forma do Google leva --dangerously-skip-permissions, que só
// passa no Claude Code por uma regra de permissão que o próprio usuário adiciona.
export const AGY_GOOGLE = "--dangerously-skip-permissions";
export const AGY_SEM_GOOGLE = `--settings '{"toolPermission":"proceed-in-sandbox"}'`;

// Linha do agy. `modo`: "auto" (padrão) ou "plan" (segunda opinião, só leitura). `permissao`: AGY_GOOGLE, AGY_SEM_GOOGLE
// ou nada (o modo plan não pede permissão para ler). `addDir`: as pastas extras do workspace, já com aspas se precisar.
export function linhaAgy({ modo = "auto", permissao = null, modelo, esforco, addDir = null, pedido }) {
  return `agy --mode ${modo} --sandbox${permissao ? ` ${permissao}` : ""} --model ${modelo} --effort ${esforco}${[addDir ?? []].flat().map((d) => ` --add-dir ${d}`).join("")} -p ${pedido}`;
}

// Google no agy: os plugins oficiais (skills gdrive, gsheets...) e não os servidores workspace-*, que no agy sem tela
// respondem "Unauthorized".
export function googleAgy(p, m) {
  if (p.fornecedor !== "antigravity" || !m) return "";
  const plugins = (p.mcps ?? []).map((n) => m.mcps?.[n]?.plugin_agy).filter(Boolean);
  if (!plugins.length) return "";
  return `Para o Google, o pedido manda o agy usar as skills dos plugins oficiais do Antigravity (${plugins.join(", ")}), seguindo o SKILL.md de cada uma: o setup uma vez e depois o comando puro. Não use os servidores MCP workspace-*. Se a skill disser que falta entrar na conta, volte com isso: quem entra é o fundador, no Antigravity.`;
}

// ---------------------------------------------------------------------------------------------------------------
// GitHub Copilot.

// Liberações do Copilot: a regra casa o primeiro subcomando, então `git push --force` não tem trava própria. "shell(git)"
// não cobre `git push`; "shell(git:*)" casa o git e tudo depois (copilot help permissions).
const COPILOT_NUCLEO = ["shell(git:*)", "shell(gh:*)"];
// A lista de cada modo: o núcleo, as liberações próprias do modo e a leitura, nesta ordem.
export const liberacoesCopilot = (proprias) => [...COPILOT_NUCLEO, ...proprias, "read"];
// Juntar e publicar: o que o atalho do Copilot nega sempre e o botão de parar tudo acionado também.
export const NEGA_JUNTAR = ["shell(git push:*)", "shell(git merge:*)", "shell(gh pr merge:*)", "shell(gh release:*)", "shell(gh workflow run:*)"];
// Botão acionado. Medido na Copilot CLI 1.0.129, num repositório descartável sem remoto: a negação de "git push" casa
// `git -C <p> push` e `git -c … push`, mas não `git --git-dir=<p> push`, que passa com o git todo liberado. Por isso, com o
// botão acionado, a linha falha fechada: nega git, gh e npm inteiros e só libera a leitura de arquivo (negação vence
// qualquer liberação).
export const NEGA_ACIONADO = [...NEGA_JUNTAR, ...COPILOT_NUCLEO, "shell(npm:*)"];
// Atalho com o botão livre. Ele não libera git nenhum: "shell(git:*)" deixa passar `git --git-dir=<p> push` apesar da
// negação de "git push", e uma lista de subcomandos também cobre `git -c core.fsmonitor=… status`, porque a regra casa só
// o primeiro subcomando. O `copilot help permissions` não documenta forma de negar `-c` nem `--config-env`, e uma regra
// inventada não casaria. O npm também sai (roda qualquer script). Sobra, sem trava de regra: o que o próprio Copilot
// reconhece como leitura roda sem pedir, e o gh, liberado, envia por conta própria (`gh repo sync`, `gh pr create`).
export const LIBERA_ATALHO = [COPILOT_NUCLEO[1], "read"];
export const FRASE_GIT_ATALHO = "Neste atalho, o git e o npm não têm liberação: comando deles que pedir aprovação é negado, e você não o refaz nem contorna. Nunca use `git -c` nem `--config-env`, e não envie nem junte nada pelo gh.";
// Papel que só junta e publica o que outro fez (`so_junta` no manifesto): sem npm, e do gh só o PR e a execução.
export const LIBERA_REPOSITORIO = [COPILOT_NUCLEO[0], "shell(gh pr)", "shell(gh run)", "read"];
export const liberaCopilot = (lista) => lista.map((n) => ` --allow-tool "${n}"`).join("");
export const negaCopilot = (lista) => lista.map((n) => ` --deny-tool "${n}"`).join("");
// --auto-tier só vale com --model auto (o copilot recusa o contrário).
export const COPILOT_AUTO_TIER = "o Copilot só aceita --auto-tier com --model auto";
export const autoTierCopilot = (modelo, perfil) => (perfil && modelo === "auto" ? ` --auto-tier ${perfil}` : "");
// Linha do Copilot. `resto`: as flags depois do modelo (negações, liberações e --add-dir; as negações vêm antes e vencem).
export function linhaCopilot({ pedido, modelo, perfil, resto = "" }) {
  return `copilot -p ${pedido} --model ${modelo}${autoTierCopilot(modelo, perfil)}${resto}`;
}
// Sem aprovador, o Copilot nega a chamada inteira quando um comando que grava vem junto de trechos que nenhuma regra libera
// (um script com variável, `if` e `Write-Output` montado em volta do commit) ou quando um argumento tem `=` ou vírgula fora
// de aspas (o PowerShell não analisa o comando e pede revisão do script). Scripts só de leitura rodam. Nada novo é
// liberado: o pedido ensina a forma, e refazer é só mudar a forma do mesmo comando. Cita as negações de
// config/copilot-deny.json; mora aqui porque o teste de literais de ias.test.mjs só aceita `--deny-tool` neste arquivo.
export const FORMA_COPILOT = "Forma dos comandos, para você que roda sem ninguém para aprovar: rode cada comando git, gh ou npm sozinho, um por chamada da ferramenta de shell, na forma `git -C <pasta> …`. Não monte script em volta dele: fora das aspas, nada de variável, `if`, `;`, `&&`, `|`, `Write-Output` nem `exit` na mesma chamada. Dentro das aspas simples da mensagem (`-m '…'`) o texto é livre, menos a própria aspa simples: dobre-a (`''`). Aqui só git, gh, npm e leitura são liberados (menos `gh api`, `gh alias`, `gh extension`, `npx`, `npm exec`, `npm x`, `npm init` e `npm create`, negados por regra): quando um comando que grava (commit, merge, push) vem junto de outra coisa, essa outra coisa vira um pedido de aprovação que ninguém pode dar, e a chamada inteira é negada. Argumento com `=` ou vírgula fora de aspas também faz o comando ser negado: ponha-o entre aspas simples (`'--untracked-files=all'`, `--json 'number,state,url'`) ou use a forma curta (`-uall`). Se um comando for negado por falta de aprovação, refaça uma vez o mesmo comando, com o mesmo subcomando e os mesmos argumentos, mudando só a forma (sozinho, sem script em volta, com aspas no argumento que tem `=` ou vírgula). Nunca troque de subcomando nem use `gh api` ou outra ferramenta para fazer o que foi negado: isso é contornar trava. Comando negado por regra (--deny-tool) não se refaz.";

// ---------------------------------------------------------------------------------------------------------------
// Codex.

// Forma da chamada: `codex exec -C <pasta> --approve-for-me -m <modelo> -c model_reasoning_effort=<esforço> -o <resposta>
// "<pedido>"`. Nunca --sandbox junto com --approve-for-me (a CLI recusa) nem --dangerously-bypass-approvals-and-sandbox.
export const CODEX_NUNCA = "Nunca use `--sandbox` junto com `--approve-for-me` nem `--dangerously-bypass-approvals-and-sandbox`.";
export const CODEX_ESFORCO = "model_reasoning_effort";
// Fora de um repositório git (ou de uma pasta que o Codex não marcou como confiável) o `codex exec` recusa sem ela.
export const CODEX_PULA_REPO = "--skip-git-repo-check";
export const CODEX_PULA_REPO_EXPLICA = `\`${CODEX_PULA_REPO}\`: fora de um repositório git (ou de uma pasta que o Codex não marcou como confiável) o \`codex exec\` recusa sem ela.`;
// Trava de leitura: `--approve-for-me` e a sandbox só limitam a escrita, e o Codex leria as pastas reservadas ao Claude
// (`pastas_so_claude` do ambiente). Forma provada no codex 0.166, com a sandbox elevada do Windows: um perfil de permissões
// em `-c`, com ":root" em "read" (sem isso a sandbox recusa rodar) e ":tmpdir" em "write" (devolve a pasta temporária e
// mantém as negadas). Quem a usa é scripts/codex-travado.mjs: a linha do agente não pode citar pasta negada, porque o
// gancho do ambiente a barraria.
const argumentosTrava = ({ escrita, negadas }) => {
  const filesystem = [[":root", "read"], [":tmpdir", "write"], [escrita, "write"], ...negadas.map((pasta) => [pasta, "deny"])]
    .map(([caminho, acesso]) => `"${caminho.replaceAll("\\", "/")}"="${acesso}"`).join(",");
  return ["-c", 'default_permissions="travado"', "-c", `permissions.travado.filesystem={${filesystem}}`];
};
// Os argumentos que o script passa ao codex: os da linha de sempre, mais a trava.
export const argumentosCodexTravado = ({ pasta, modelo, esforco, negadas, resposta, pedido }) => ["exec", "-C", pasta, CODEX_PULA_REPO,
  "--approve-for-me", "-m", modelo, "-c", `${CODEX_ESFORCO}=${esforco}`, ...argumentosTrava({ escrita: pasta, negadas }),
  "-o", resposta, textoPedido(pedido)];
// A chamada travada, na linha do agente: modelo e esforço em -m e -e.
export const linhaCodexTravada = ({ sede, id, pedido, resposta, modelo, esforco }) =>
  `node "${sede}/scripts/codex-travado.mjs" ${id} '${pedido}' '${resposta}' -m ${modelo} -e ${esforco}`;
// `pulaRepo`: o atalho do Codex a usa, e ele exige antes uma área separada (worktree).
export function linhaCodex({ pasta, pulaRepo = false, modelo, esforco, resposta, pedido }) {
  return `codex exec -C ${pasta}${pulaRepo ? ` ${CODEX_PULA_REPO}` : ""} --approve-for-me -m ${modelo} -c ${CODEX_ESFORCO}=${esforco} -o '${resposta}' ${pedido}`;
}

// Frase que vai no arquivo do pedido lido pelo Codex (a CLI só vê o pedido, não as instruções de quem a chama).
// `commitDoPapel`: o papel faz o commit depois, e a frase diz isso.
export const fraseCodex = (pasta, commitDoPapel = false) => `Trabalhe só dentro de ${pasta}; não peça rede nem escrita fora dela; não faça commit, push nem merge${commitDoPapel ? " (quem faz o commit é o papel)" : ""}; se algo pedir uma aprovação que você não pode dar, pare e volte dizendo o quê. Grave arquivos de texto em UTF-8 sem BOM.`;

// Tetos de esforço do Codex, gerados do manifesto: quem chama não tem como saber o máximo de cada modelo.
export function tetosCodex() {
  const lista = ESFORCOS.codex;
  const teto = lista[lista.length - 1];
  const por = {};
  for (const [mod, t] of Object.entries(ESFORCO_MAXIMO_MODELO)) if (MODELOS.codex.includes(mod)) (por[t] ??= []).push(mod);
  const partes = Object.entries(por).map(([t, ms]) => `${t} para ${ms.join(" e ")}`);
  return `o máximo é ${[...partes, `${teto} para os demais`].join("; ")}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Perplexity: sem CLI. Vai pelo servidor MCP que o usuário instala e nomeia em politicas.conectores.perplexity
// (.servidor_mcp), com duas ferramentas: `search` (pergunta e modelo) e `follow_up` (aprofunda a mesma conversa).

export function ferramentasPerplexity(m) {
  const servidor = m.politicas.conectores.perplexity.servidor_mcp;
  return { busca: `mcp__${servidor}__search`, segue: `mcp__${servidor}__follow_up`, todas: `mcp__${servidor}__*` };
}
export const PERPLEXITY_FONTES = "Devolva a resposta com as fontes (URLs) que o Perplexity citou; o que vier sem fonte vai marcado como sem fonte.";
// `oQueVai`: o que a `query` leva; o papel pode trocar o padrão (`tema_da_pesquisa` no manifesto).
export const chamadaPerplexity = (modelo, ferramentas, oQueVai = "a pergunta, só o tema da pesquisa") => `chame a ferramenta MCP \`${ferramentas.busca}\` com \`query\` (${oQueVai}) e \`model: "${modelo}"\`. Para aprofundar a mesma conversa, chame \`${ferramentas.segue}\` com o identificador da conversa devolvido pela resposta anterior e o mesmo \`model\`.`;

// ---------------------------------------------------------------------------------------------------------------
// Muse: roda na nuvem e não lê arquivo desta máquina. Vai pelo comando que o usuário instala e nomeia em
// politicas.conectores.muse (.comando), a fila de rascunhos, com este contrato:
//   <comando> criar <arquivo>   cria o pedido com o texto do arquivo e imprime um JSON com `id`;
//   <comando> ler <id>          imprime um JSON com `status`, `rascunho` e `motivo`.
// Os estados finais são rascunho_pronto e bloqueado. Só há rascunho: o comando não publica.

export const linhaCriarMuse = (comando, pedido, saida) => `${comando} criar '${pedido}' > '${saida}'`;
export const linhaLerMuse = (comando, id, saida) => `${comando} ler ${id} > '${saida}'`;
export const FILA_MUSE = (comando) => `O Muse roda na nuvem e não lê arquivo desta máquina. O pedido vai para uma fila pelo comando \`${comando}\`, o conector configurado no manifesto: \`${comando} criar <arquivo>\` cria o pedido e imprime um JSON com \`id\`; \`${comando} ler <id>\` imprime um JSON com \`status\`, \`rascunho\` e \`motivo\`. A fila só produz rascunho: nada é publicado por ela.`;
export const leituraMuse = (leitura) => `Em ${leitura}, leia \`status\`. Os estados \`rascunho_pronto\` e \`bloqueado\` são finais. Em qualquer outro, espere 30 s numa chamada à parte, com \`timeout 60 bash -c "sleep 30"\` (o \`sleep\` sozinho pode ser barrado pela ferramenta Bash), e leia de novo, até 20 leituras.`;
export const SO_ESTAS_MUSE = "**Só estas ações.** Use só `criar` e `ler`. Nada se apaga da fila.";
export const erroMuse = (volta) => `Rode cada comando com o timeout da ferramenta Bash em ${TIMEOUT_BASH}. Se um comando sair com erro ou sem login, ${volta}; não faça por outro caminho.`;
