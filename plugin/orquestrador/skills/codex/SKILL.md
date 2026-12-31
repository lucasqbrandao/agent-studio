---
name: "codex"
description: "Atalho do Orquestrador para o Codex (ecossistema OpenAI); escreve só na pasta da sessão e não faz commit. Dentro de um ambiente, atalho é a última opção: primeiro um papel do ambiente (pela skill orquestrador:maestro), e o fundador é avisado de que ele foi usado e por quê; fora de ambiente, pode usar direto."
---

# Codex (atalho do Orquestrador)

**Quando usar.** Pedido do ecossistema OpenAI, ou quando o fundador pedir o Codex pelo nome. **Atalho, última opção dentro de um ambiente:** primeiro um papel do ambiente, pelo ciclo da skill orquestrador:maestro; use este atalho só quando nenhum papel do ambiente cobre a chamada ao Codex. Fora de ambiente não há papéis: use direto, depois do portão de memória da skill orquestrador:maestro. Quem o usa é o Maestro, na sessão principal, sem delegação: você (o Claude) chama o Codex direto e devolve o resultado ao fundador. Ao usar, diga ao fundador, numa linha, que usou o atalho e por quê (que chamada nenhum papel do ambiente cobria).

**Ambiente.** Dentro de um ambiente, o pedido é de um produto dele (ficha em C:/agent-studio/hq/produtos/<produto>.md). Pedido de produto de outro ambiente: não chame o Codex; diga ao fundador em qual pasta abrir a sessão. Nenhum dado de cliente vai ao Codex (POLITICAS-GERAIS, item 18). **Botão de parar tudo.** Antes de chamar, confira se existe o arquivo C:/agent-studio/hq/estado/parar-tudo; se existir, não peça ao Codex nada que publique, poste, envie ou vá ao ar.

**Cota.** Antes da chamada, rode o portão de memória e cota da empresa (capacidade.mjs) com `--ia codex`, como a seção 2 da skill orquestrador:maestro mostra. Chame o Codex só se a decisão trouxer `rodar: true` e `fornecedor: "codex"`, com o modelo e o esforço da decisão no lugar dos da linha; senão, faça o que a mesma seção manda. Se o Codex responder que está sem cota ou no limite, não tente de novo: faça você mesmo e diga ao fundador que fez no lugar dele.

**Segredos e envio em nome do fundador.** Nunca leia nem digite senha, token, chave ou código de login, e nunca pague, transfira ou compre; nada disso vai ao Codex. E-mail, mensagem, convite, comentário, resposta, compartilhamento e publicação em nome do fundador só com o ok do fundador no chat, dado antes da chamada para aquela ação. Sem esse ok, o pedido manda o Codex devolver o rascunho, sem enviar.

**Como passar o pedido.** Nunca ponha o texto do pedido entre aspas na linha de comando. Grave o pedido inteiro em C:/agent-studio/hq/estado/tmp/atalho-codex-<AAAAMMDD-HHMMSS>.txt com a ferramenta Write (não com o Bash); `<AAAAMMDD-HHMMSS>` é a data e a hora de agora (obtenha com `date +%Y%m%d-%H%M%S`; só dígitos e hífen). O pedido tem sempre esta ordem. Primeiro este parágrafo, copiado sem mudar: "Regra de segredos, para você que roda sem as travas do Claude: Nunca leia nem imprima `.env`, arquivos de login ou de autenticação, cookies, tokens, chaves, `~/.ssh`, `~/.codex` (os arquivos de login do Codex), `dados/`, `copias/` nem `~/.claude`.". Logo depois, esta frase, copiada sem mudar: "Não pague, não compre e não transfira nada, e não digite senha nem código de login. Não mande e-mail, mensagem, convite, comentário ou resposta, não compartilhe e não publique em nome do fundador, a não ser que este pedido diga que ele autorizou aquela ação." Depois, esta frase para o Codex, copiada sem mudar: "Trabalhe só dentro de <PASTA_DA_SESSAO>; não peça rede nem escrita fora dela; não faça commit, push nem merge; se algo pedir uma aprovação que você não pode dar, pare e volte dizendo o quê. Grave arquivos de texto em UTF-8 sem BOM." No pedido, troque <PASTA_DA_SESSAO> pelo caminho real. Depois vem a tarefa do fundador, dizendo o que ele autorizou (ou não) enviar em nome dele. A linha de comando só manda o Codex ler esse arquivo. Depois da chamada, tenha ela dado certo ou não, apague o arquivo numa chamada à parte: `rm -f 'C:/agent-studio/hq/estado/tmp/atalho-codex-<AAAAMMDD-HHMMSS>.txt'`.

`<PASTA_DA_SESSAO>` é a pasta da sessão (a saída de `pwd -W`).

**Área separada.** Num produto (ou na sede), o Codex escreve só numa área de trabalho separada (uma git worktree), nunca na sede nem no repositório do produto em que o fundador edita. Antes, crie a área com `git -C <repositório> worktree add <pasta nova ao lado do repositório> -b atalho/<assunto-curto>` e use essa pasta como <PASTA_DA_SESSAO>. Se não der para criar a área, não chame o Codex: diga isso ao fundador. Depois de o fundador conferir o resultado (e juntar, se quiser), remova a área com `git -C <repositório> worktree remove <pasta>`; o ramo fica.

**Antes.** Rode `git -C '<PASTA_DA_SESSAO>' rev-parse --is-inside-work-tree`. Se a pasta for um repositório git, rode `git -C '<PASTA_DA_SESSAO>' status --short` e, se já houver mudança, mostre ao fundador antes de chamar. Se não for, diga ao fundador que não haverá diff para conferir.

**Chamada.** Rode com `run_in_background` da ferramenta Bash e espere o aviso de fim:

```bash
codex exec -C '<PASTA_DA_SESSAO>' --skip-git-repo-check --approve-for-me -m gpt-6.2-sol -c model_reasoning_effort=high -o 'C:/agent-studio/hq/estado/tmp/atalho-codex-<AAAAMMDD-HHMMSS>-resposta.txt' "Leia o pedido completo no arquivo C:/agent-studio/hq/estado/tmp/atalho-codex-<AAAAMMDD-HHMMSS>.txt e siga-o como se estivesse escrito aqui." < /dev/null
```

`--skip-git-repo-check`: fora de um repositório git (ou de uma pasta que o Codex não marcou como confiável) o `codex exec` recusa sem ela. Nunca use `--sandbox` junto com `--approve-for-me` nem `--dangerously-bypass-approvals-and-sandbox`. Se o fundador pedir outro modelo ou esforço, troque o -m e o model_reasoning_effort; o esforço não passa do máximo do modelo (o máximo é max para gpt-6-luna e gpt-5.6-luna; ultra para os demais).

**Depois.** Confira com `test -s 'C:/agent-studio/hq/estado/tmp/atalho-codex-<AAAAMMDD-HHMMSS>-resposta.txt'` que a resposta existe; se faltar, leia o fim da saída da tarefa. Mostre ao fundador o que mudou: no repositório, `git -C '<PASTA_DA_SESSAO>' status --short` e `git -C '<PASTA_DA_SESSAO>' diff --stat`; fora dele, `find '<PASTA_DA_SESSAO>' -newer 'C:/agent-studio/hq/estado/tmp/atalho-codex-<AAAAMMDD-HHMMSS>.txt' -type f` (antes de apagar o pedido). O Codex não faz commit, e você também não: commit, push e merge ficam com o fundador. Apague a resposta junto com o pedido: `rm -f 'C:/agent-studio/hq/estado/tmp/atalho-codex-<AAAAMMDD-HHMMSS>-resposta.txt'`.

Devolva ao fundador a resposta do Codex, dizendo que veio dele; se fez no lugar dele, diga isso.
