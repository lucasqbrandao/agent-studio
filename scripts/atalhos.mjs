// Os cinco atalhos de IA (última opção) do plugin orquestrador. A linha de comando de cada IA, os limites medidos e as frases
// comuns saem de ias.mjs; modelo e esforço vêm da referência de cada IA no manifesto (politicas.referencias_ia). Este módulo
// não importa gerar.mjs (sem ciclo ESM).
import {
  NOME_IA, QUANDO_IA, ABERTURA_PEDIDO, MARCA_HORA, COMANDO_HORA, PROIBIDO_NO_PLUGIN, AGY_GOOGLE, AGY_SEM_GOOGLE, linhaAgy,
  pedidoDe, arquivoPedido, arquivoResposta, googleAgy, tetosCodex, TIMEOUT_BASH, liberaCopilot, negaCopilot, linhaCopilot,
  linhaCodex, fraseCodex, CODEX_NUNCA, CODEX_ESFORCO, CODEX_PULA_REPO_EXPLICA, FRASE_GIT_ATALHO, chamadaPerplexity,
  ferramentasPerplexity, PERPLEXITY_FONTES, linhaCriarMuse, linhaLerMuse, FILA_MUSE, leituraMuse, SO_ESTAS_MUSE, erroMuse,
} from "./ias.mjs";
import { SEDE_PADRAO } from "./sede.mjs";

// fornecedor do manifesto -> nome da skill
export const SKILLS_ATALHOS = { antigravity: "antigravity", copilot: "github-copilot", codex: "codex", perplexity: "perplexity", muse: "muse" };

// Nos atalhos o Copilot leva o nome inteiro.
const NOME = { ...NOME_IA, copilot: "GitHub Copilot" };
// Atalho, última opção: dentro de um ambiente, primeiro um papel do ambiente; fora, pode usar direto.
const ULTIMA_OPCAO = " Dentro de um ambiente, atalho é a última opção: primeiro um papel do ambiente (pela skill orquestrador:maestro), e o fundador é avisado de que ele foi usado e por quê; fora de ambiente, pode usar direto.";
const DESCRICAO = {
  antigravity: "Atalho do Orquestrador para o Antigravity (Gemini): imagem, vídeo e o Google Drive, Docs, Sheets e Agenda.",
  copilot: "Atalho do Orquestrador para o GitHub Copilot (issues, PRs, repositórios, Actions), com a lista de negações dos papéis da empresa; juntar e publicar nunca vão por aqui.",
  codex: "Atalho do Orquestrador para o Codex (ecossistema OpenAI); escreve só na pasta da sessão e não faz commit.",
  perplexity: "Atalho do Orquestrador para o Perplexity (assinatura): pesquisa na web, atual, com fontes; só o tema, sem dado de cliente.",
  muse: "Atalho do Orquestrador para o Muse (Instagram, Facebook, Threads, Messenger, Meta Business): só rascunho; não posta, não comenta e não manda mensagem.",
};
const PASTA = "<PASTA_DA_SESSAO>";
const PASTA_Q = `'${PASTA}'`; // entre aspas simples nos comandos: caminho com espaço não quebra a linha
// Vai em todo pedido às CLIs, logo depois do parágrafo de segredos e antes da frase própria da IA (uma posição só).
export const FRASE_PEDIDO_ATALHO = "Não pague, não compre e não transfira nada, e não digite senha nem código de login. Não mande e-mail, mensagem, convite, comentário ou resposta, não compartilhe e não publique em nome do fundador, a não ser que este pedido diga que ele autorizou aquela ação.";

const bloco = (cmd) => ["```bash", cmd, "```"].join("\n");

// O atalho não tem trava de pasta; recusa produto de outro ambiente e dado de cliente.
function travaAmbiente(ia, sede) {
  return `**Ambiente.** Dentro de um ambiente, o pedido é de um produto dele (ficha em ${sede}/produtos/<produto>.md). Pedido de produto de outro ambiente: não chame o ${ia}; diga ao fundador em qual pasta abrir a sessão. Nenhum dado de cliente vai ao ${ia} (POLITICAS-GERAIS, item 18). **Botão de parar tudo.** Antes de chamar, confira se existe o arquivo ${sede}/estado/parar-tudo; se existir, não peça ao ${ia} nada que publique, poste, envie ou vá ao ar.`;
}

// O que fazer quando a própria IA diz que não pode. Muse: a saída vai ao fundador antes de qualquer reserva.
const SEM_COTA = {
  perplexity: "Se ele disser que está sem login, sem cota ou no limite, não tente de novo: pesquise você mesmo com a sua busca (WebSearch), com as fontes (URLs), e diga ao fundador que fez no lugar do Perplexity.",
  muse: "Se a fila ou o Muse disser que está sem login, sem cota ou no limite, não tente de novo: mostre as últimas linhas da saída ao fundador e ofereça preparar você mesmo o texto como rascunho, sem ler nem publicar nada na Meta; só faça no lugar do Muse se ele aceitar, e diga que fez no lugar dele.",
};
// O limite de cada IA, a parada da semana do Claude e o piso de memória são do manifesto, e quem os aplica é capacidade.mjs:
// aqui não vai número nenhum.
function cota(f, ia, ref) {
  const semCota = SEM_COTA[f] ?? `Se o ${ia} responder que está sem cota ou no limite, não tente de novo: faça você mesmo e diga ao fundador que fez no lugar dele.`;
  return `**Cota.** Antes da chamada, rode o portão de memória e cota da empresa (capacidade.mjs) com \`--ia ${f}\`, como a seção 2 da skill orquestrador:maestro mostra. Chame o ${ia} só se a decisão trouxer \`rodar: true\` e \`fornecedor: "${f}"\`${ref.esforco === null ? "" : ", com o modelo e o esforço da decisão no lugar dos da linha"}; senão, faça o que a mesma seção manda. ${semCota}`;
}

// O atalho do Muse não envia nada em nome do fundador, nem com o ok.
const ENVIO_MUSE = "**Segredos e envio em nome do fundador.** Nunca leia nem digite senha, token, chave ou código de login, e nunca pague, transfira ou compre; nada disso vai ao Muse. Este atalho não envia nada em nome do fundador, nem com o ok do fundador: e-mail, mensagem, convite, comentário, resposta, compartilhamento e publicação não vão por ele; o rascunho volta ao fundador.";

function envio(ia) {
  return `**Segredos e envio em nome do fundador.** Nunca leia nem digite senha, token, chave ou código de login, e nunca pague, transfira ou compre; nada disso vai ao ${ia}. E-mail, mensagem, convite, comentário, resposta, compartilhamento e publicação em nome do fundador só com o ok do fundador no chat, dado antes da chamada para aquela ação. Sem esse ok, o pedido manda o ${ia} devolver o rascunho, sem enviar.`;
}

// A frase própria do Codex vem depois da frase do pedido e antes da tarefa. O Muse não passa por aqui (fila própria) e o
// Copilot leva só a frase do git do atalho (FORMA_COPILOT, dos papéis, diria o contrário sobre git e npm).
const FRASE_CODEX_PEDIDO = [fraseCodex(PASTA), `No pedido, troque ${PASTA} pelo caminho real.`];
const idAtalho = (f) => ({ id: `atalho-${f}` });
function gravacao(f, ia, sede) {
  const arq = arquivoPedido(idAtalho(f), sede);
  const extra = f === "copilot"
    ? ` Depois, esta frase para o ${ia}, copiada sem mudar: "${FRASE_GIT_ATALHO}"`
    : f === "codex" ? ` Depois, esta frase para o ${ia}, copiada sem mudar: "${FRASE_CODEX_PEDIDO[0]}" ${FRASE_CODEX_PEDIDO[1]}` : "";
  return `**Como passar o pedido.** Nunca ponha o texto do pedido entre aspas na linha de comando. Grave o pedido inteiro em ${arq} com a ferramenta Write (não com o Bash); \`${MARCA_HORA}\` é a data e a hora de agora (obtenha com \`${COMANDO_HORA}\`; só dígitos e hífen). O pedido tem sempre esta ordem. Primeiro este parágrafo, copiado sem mudar: "${ABERTURA_PEDIDO}". Logo depois, esta frase, copiada sem mudar: "${FRASE_PEDIDO_ATALHO}"${extra} Depois vem a tarefa do fundador, dizendo o que ele autorizou (ou não) enviar em nome dele. A linha de comando só manda o ${ia} ler esse arquivo. Depois da chamada, tenha ela dado certo ou não, apague o arquivo numa chamada à parte: \`rm -f '${arq}'\`.`;
}

const PASTA_EXPLICA = `\`${PASTA}\` é a pasta da sessão (a saída de \`pwd -W\`).`;

// Ação sem volta e envio em nome do fundador no Copilot.
const SEM_VOLTA_COPILOT = "**Ação sem volta: pergunte antes.** Antes de pedir ao Copilot algo sem volta (apagar repositório, branch, tag ou release; forçar push, com `--force` ou `--force-with-lease`; reescrever histórico já publicado; fechar em massa issues ou PRs), pergunte ao fundador no chat, dizendo o que vai ser feito e onde, e só siga com o sim dele para aquela ação. O pedido ao Copilot nomeia a ação autorizada e diz que ele não faz nenhuma outra ação sem volta.";
const EM_NOME_COPILOT = "**Em nome do fundador.** Comentar, responder, revisar ou publicar em nome dele segue a regra de envio acima: só com o ok do fundador no chat, para aquela ação; sem ele, o pedido manda o Copilot devolver o texto pronto, e o fundador publica.";

// Quem junta e publica: os papéis com `so_junta` no manifesto. Usado também pela skill do Maestro (orquestrador.mjs).
export function quemJunta(m) {
  const papeis = (m.ambientes ?? []).flatMap((a) => (a.equipe ?? []).filter((p) => p.so_junta === true && p.parado === undefined)
    .map((p) => `${p.id} (ambiente ${a.nome})`));
  return papeis.length
    ? `Juntar (merge) e publicar (push) só pela CLI do Copilot do papel ${papeis.join(" ou ")}, depois do ok do Maestro, com os testes e a revisão anexados (alcadas.md). Em ambiente sem esse papel, o Maestro leva o pedido ao fundador.`
    : "Nenhum papel junta (merge) nem publica (push): o Maestro leva o pedido ao fundador (alcadas.md).";
}

// Copilot: a linha dos papéis da empresa (negações de config/copilot-deny.json e as de juntar e publicar, que vêm antes e
// vencem; depois as liberações do atalho), com o pedido lido do arquivo.
function copilotAtalho(ref, m, sede, opcoes) {
  const { negacoesCopilot = null, liberacoes = [], negaSempre = [], acionado = null } = opcoes;
  if (negacoesCopilot === null) {
    return [PASTA_EXPLICA, "Atenção: sem a lista de negações em config/copilot-deny.json, não chame o Copilot por este atalho: diga isso ao fundador."];
  }
  const pastas = ` --add-dir '${sede}/estado/tmp' --add-dir ${PASTA_Q}`;
  const resto = `${negaCopilot(negacoesCopilot)}${negaCopilot(negaSempre)}${liberaCopilot(liberacoes)}${pastas}`;
  const pedido = pedidoDe(idAtalho("copilot"), sede);
  const fechada = acionado && linhaCopilot({ pedido, modelo: ref.modelo, perfil: ref.perfil_copilot,
    resto: `${negaCopilot(negacoesCopilot)}${negaCopilot(acionado.negacoes)}${liberaCopilot(["read"])}${pastas}` });
  return [
    PASTA_EXPLICA,
    ...(acionado ? [`**Botão de parar tudo, antes da chamada.** Rode \`${acionado.conferir}\`. Só com a saída \`livre\` rode a linha da chamada. Com \`existe\`, \`acionado\`, qualquer outra coisa, negação ou erro, trate como acionado: acrescente ao arquivo do pedido este parágrafo, copiado sem mudar: "${acionado.frase}" Rode então, no lugar dela, a linha do botão acionado (abaixo) e diga ao fundador "parar-tudo acionado".`] : []),
    "**Chamada.** Rode, pela ferramenta Bash, esta linha (as negações dos papéis da empresa e as de juntar e publicar vêm antes e vencem; depois, as liberações do atalho):",
    bloco(linhaCopilot({ pedido, modelo: ref.modelo, perfil: ref.perfil_copilot, resto })),
    ...(fechada ? ["**Linha do Copilot com o botão acionado.** Nega git, gh e npm inteiros e só libera a leitura pela ferramenta de arquivo:", bloco(fechada)] : []),
    `${FRASE_GIT_ATALHO} O gh roda sem pedir permissão, menos o que a linha nega: comentar e revisar em nome do fundador, o \`gh api\`, o \`gh alias\`, o \`gh extension\`, o \`npx\`, o \`npm exec\`, o \`npm x\`, o \`npm init\` e o \`npm create\` (a lista dos papéis da empresa). Rode o comando do Copilot sozinho, numa chamada só dele, com \`git -C <pasta>\` ou caminhos completos no pedido.`,
    `**Juntar e publicar não vão por este atalho.** ${quemJunta(m)} Por isso a linha também nega \`git push\`, \`git merge\`, \`gh pr merge\`, \`gh release\` e \`gh workflow run\`.`,
    "**Risco que sobra.** A regra do Copilot casa só o primeiro subcomando e não há forma documentada de negar `git -c` nem `--config-env`: o que o Copilot reconhece como leitura roda sem pedir permissão, e um `git -c` numa leitura pode rodar outro programa. O gh, liberado, também envia ao GitHub por conta própria (`gh repo sync`, `gh pr create`). Essas duas vias só têm a instrução escrita no pedido.",
    SEM_VOLTA_COPILOT,
    EM_NOME_COPILOT,
  ];
}

// Muse: a fila de rascunhos, como o papel do Muse de um ambiente, pelas mesmas peças de ias.mjs; sempre rascunho.
const FRASE_MUSE = "Nenhum dado de cliente entra neste pedido. Não pague, não compre e não transfira nada, e não digite senha nem código de login. Não publique, não comente, não responda e não mande mensagem: devolva o texto pronto, como rascunho.";
function museAtalho(m, sede) {
  const comando = m.politicas.conectores.muse.comando;
  const arq = arquivoPedido(idAtalho("muse"), sede);
  const resposta = arquivoResposta(idAtalho("muse"), sede);
  const leitura = `${sede}/estado/tmp/atalho-muse-${MARCA_HORA}-pedido.json`;
  return [
    `**Fila de rascunhos.** Pelo Orquestrador o pedido não vai à conversa do Muse: vai à fila, como o do papel do Muse de um ambiente, e sempre como rascunho. Este atalho não publica, não comenta, não responde e não manda mensagem, nem com o ok do fundador. ${FILA_MUSE(comando)} \`${MARCA_HORA}\` é a data e a hora de agora (obtenha com \`${COMANDO_HORA}\`; só dígitos e hífen, sem aspas, sem espaço), a mesma em todos os arquivos desta rodada. Rode cada comando abaixo sozinho, pela ferramenta Bash, numa chamada só dele.`,
    `**1. Grave o pedido.** Nunca digite o texto do pedido na linha de comando: ele vai só no arquivo. Grave em ${arq}, com a ferramenta Write (não com o Bash). O pedido começa por este parágrafo, copiado sem mudar: "${ABERTURA_PEDIDO}". Logo depois vem esta frase, copiada sem mudar: "${FRASE_MUSE}", e depois a tarefa do fundador.`,
    "**2. Crie o pedido.**",
    bloco(linhaCriarMuse(comando, arq, resposta)),
    `Leia ${resposta}: se trouxer \`error\` ou não trouxer \`id\`, mostre-o ao fundador. O \`id\` só pode ter letras, números, hífen e sublinhado; se tiver outra coisa, não o ponha em comando nenhum.`,
    "**3. Leia o estado** (só lê), com o `id` da resposta no lugar de `<ID>`:",
    bloco(linhaLerMuse(comando, "<ID>", leitura)),
    `${leituraMuse(leitura)} Devolva ao fundador o \`status\` e o \`rascunho\`.`,
    SO_ESTAS_MUSE,
    `${erroMuse("mostre as últimas linhas da saída ao fundador (sem login ou sem cota, vale o que o parágrafo **Cota** diz, só se ele aceitar)")} Depois, tenha dado certo ou não, apague os arquivos temporários, numa chamada à parte: \`rm -f '${arq}' '${resposta}' '${leitura}'\`.`,
  ];
}

function comandos(f, ref, m, sede, opcoes = {}) {
  if (f === "copilot") return copilotAtalho(ref, m, sede, opcoes);
  if (f === "muse") return museAtalho(m, sede);
  const pedido = pedidoDe(idAtalho(f), sede);
  if (f === "antigravity") {
    const google = googleAgy(ref, m);
    return [
      PASTA_EXPLICA,
      `**Chamada.** Rode, pela ferramenta Bash, com o timeout em ${TIMEOUT_BASH}, uma das duas linhas abaixo. Rode o comando do agy sozinho, numa chamada só dele: não encadeie outro comando na mesma linha.`,
      "**Com Google** (o pedido precisa do Drive, Docs, Sheets ou Agenda): o agy roda sem pedir permissão, como nos papéis.",
      bloco(linhaAgy({ permissao: AGY_GOOGLE, modelo: ref.modelo, esforco: ref.esforco, addDir: PASTA_Q, pedido })),
      ...(google ? [google] : []),
      "Nesta forma o agy não pede permissão: por isso a trava de envio acima vai escrita no pedido, e e-mail, convite, mensagem, compartilhamento e publicação só saem com o ok do fundador no chat.",
      "**Sem Google** (imagem, vídeo ou outro pedido que não use o Google): a forma de sandbox (as ferramentas do agy rodam presas na sandbox), sem a flag que dispensa permissões.",
      bloco(linhaAgy({ permissao: AGY_SEM_GOOGLE, modelo: ref.modelo, esforco: ref.esforco, addDir: PASTA_Q, pedido })),
    ];
  }
  if (f === "codex") {
    const resposta = arquivoResposta(idAtalho("codex"), sede);
    const arq = arquivoPedido(idAtalho("codex"), sede);
    // A pasta da sessão costuma ser a sede ou o produto que o fundador edita.
    const area = `**Área separada.** Num produto (ou na sede), o Codex escreve só numa área de trabalho separada (uma git worktree), nunca na sede nem no repositório do produto em que o fundador edita. Antes, crie a área com \`git -C <repositório> worktree add <pasta nova ao lado do repositório> -b atalho/<assunto-curto>\` e use essa pasta como ${PASTA}. Se não der para criar a área, não chame o Codex: diga isso ao fundador. Depois de o fundador conferir o resultado (e juntar, se quiser), remova a área com \`git -C <repositório> worktree remove <pasta>\`; o ramo fica.`;
    return [
      PASTA_EXPLICA,
      area,
      `**Antes.** Rode \`git -C ${PASTA_Q} rev-parse --is-inside-work-tree\`. Se a pasta for um repositório git, rode \`git -C ${PASTA_Q} status --short\` e, se já houver mudança, mostre ao fundador antes de chamar. Se não for, diga ao fundador que não haverá diff para conferir.`,
      "**Chamada.** Rode com `run_in_background` da ferramenta Bash e espere o aviso de fim:",
      bloco(`${linhaCodex({ pasta: PASTA_Q, pulaRepo: true, modelo: ref.modelo, esforco: ref.esforco, resposta, pedido })} < /dev/null`),
      `${CODEX_PULA_REPO_EXPLICA} ${CODEX_NUNCA} Se o fundador pedir outro modelo ou esforço, troque o -m e o ${CODEX_ESFORCO}; o esforço não passa do máximo do modelo (${tetosCodex()}).`,
      `**Depois.** Confira com \`test -s '${resposta}'\` que a resposta existe; se faltar, leia o fim da saída da tarefa. Mostre ao fundador o que mudou: no repositório, \`git -C ${PASTA_Q} status --short\` e \`git -C ${PASTA_Q} diff --stat\`; fora dele, \`find ${PASTA_Q} -newer '${arq}' -type f\` (antes de apagar o pedido). O Codex não faz commit, e você também não: commit, push e merge ficam com o fundador. Apague a resposta junto com o pedido: \`rm -f '${resposta}'\`.`,
    ];
  }
  if (f === "perplexity") {
    const ferramentas = ferramentasPerplexity(m);
    return [
      `**Chamada.** Não há CLI nem arquivo de pedido: ${chamadaPerplexity(ref.modelo, ferramentas)}`,
      `**Só fontes públicas.** A pergunta leva só o tema: nenhum dado pessoal, da empresa ou de cliente. Vale para você aqui a regra que abre todo pedido às CLIs: "${ABERTURA_PEDIDO}" Perplexity só pela assinatura, pelo conector \`${m.politicas.conectores.perplexity.servidor_mcp}\`; conector que cobra por uso na API não é usado.`,
      `${PERPLEXITY_FONTES} Se as ferramentas \`${ferramentas.todas}\` não estiverem disponíveis, diga isso ao fundador e pesquise com a sua busca (WebSearch), com as fontes.`,
    ];
  }
  throw new Error(`atalhos: fornecedor sem skill (${f})`);
}

// Uma skill de atalho. `opcoes` (vindas de gerar.mjs): negacoesCopilot, liberacoes, negaSempre, acionado.
function skillDe(f, m, sede, opcoes) {
  // Modelo e esforço vêm da referência da IA no manifesto (politicas.referencias_ia), que não é um papel.
  const entrada = m.politicas?.referencias_ia?.[f];
  if (!entrada) throw new Error(`atalhos: falta politicas.referencias_ia.${f} no manifesto.json`);
  const ref = { ...entrada, fornecedor: f };
  const ia = NOME[f];
  const partes = [
    `# ${ia} (atalho do Orquestrador)`,
    `**Quando usar.** ${QUANDO_IA[f]} **Atalho, última opção dentro de um ambiente:** primeiro um papel do ambiente, pelo ciclo da skill orquestrador:maestro; use este atalho só quando nenhum papel do ambiente cobre a chamada ao ${ia}. Fora de ambiente não há papéis: use direto, depois do portão de memória da skill orquestrador:maestro. Quem o usa é o Maestro, na sessão principal, sem delegação: você (o Claude) chama o ${ia} direto e devolve o resultado ao fundador. Ao usar, diga ao fundador, numa linha, que usou o atalho e por quê (que chamada nenhum papel do ambiente cobria).`,
    travaAmbiente(ia, sede),
    cota(f, ia, ref),
    f === "muse" ? ENVIO_MUSE : envio(ia),
    ...(f === "perplexity" || f === "muse" || (f === "copilot" && opcoes.negacoesCopilot == null) ? [] : [gravacao(f, ia, sede)]),
    ...comandos(f, ref, m, sede, opcoes),
    `Devolva ao fundador a resposta do ${ia}, dizendo que veio dele; se fez no lugar dele, diga isso.`,
  ];
  return [
    "---",
    `name: ${JSON.stringify(SKILLS_ATALHOS[f])}`,
    `description: ${JSON.stringify(`${DESCRICAO[f]}${ULTIMA_OPCAO}`)}`,
    "---",
    "",
    partes.join("\n\n"),
    "",
  ].join("\n");
}

// Os 5 atalhos, em memória: [caminho relativo, conteúdo]. O texto usa SEDE_PADRAO. A lista de negações dos papéis
// (config/copilot-deny.json) vem de gerar.mjs em `opcoes` (este módulo não lê config/).
export function montarAtalhos(m, opcoes = {}) {
  return Object.entries(SKILLS_ATALHOS).map(([f, nome]) => {
    const rel = `plugin/orquestrador/skills/${nome}/SKILL.md`;
    const conteudo = skillDe(f, m, SEDE_PADRAO, opcoes);
    const proibido = conteudo.match(PROIBIDO_NO_PLUGIN);
    if (proibido) throw new Error(`${rel}: texto proibido no plugin (${proibido[0]})`);
    return [rel, conteudo];
  });
}
