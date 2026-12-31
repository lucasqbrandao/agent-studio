---
name: "muse"
description: "Atalho do Orquestrador para o Muse (Instagram, Facebook, Threads, Messenger, Meta Business): só rascunho; não posta, não comenta e não manda mensagem. Dentro de um ambiente, atalho é a última opção: primeiro um papel do ambiente (pela skill orquestrador:maestro), e o fundador é avisado de que ele foi usado e por quê; fora de ambiente, pode usar direto."
---

# Muse (atalho do Orquestrador)

**Quando usar.** Pedido do ecossistema Meta: Instagram, Facebook, Threads, Messenger, Meta Business. **Atalho, última opção dentro de um ambiente:** primeiro um papel do ambiente, pelo ciclo da skill orquestrador:maestro; use este atalho só quando nenhum papel do ambiente cobre a chamada ao Muse. Fora de ambiente não há papéis: use direto, depois do portão de memória da skill orquestrador:maestro. Quem o usa é o Maestro, na sessão principal, sem delegação: você (o Claude) chama o Muse direto e devolve o resultado ao fundador. Ao usar, diga ao fundador, numa linha, que usou o atalho e por quê (que chamada nenhum papel do ambiente cobria).

**Ambiente.** Dentro de um ambiente, o pedido é de um produto dele (ficha em C:/agent-studio/hq/produtos/<produto>.md). Pedido de produto de outro ambiente: não chame o Muse; diga ao fundador em qual pasta abrir a sessão. Nenhum dado de cliente vai ao Muse (POLITICAS-GERAIS, item 18). **Botão de parar tudo.** Antes de chamar, confira se existe o arquivo C:/agent-studio/hq/estado/parar-tudo; se existir, não peça ao Muse nada que publique, poste, envie ou vá ao ar.

**Cota.** Antes da chamada, rode o portão de memória e cota da empresa (capacidade.mjs) com `--ia muse`, como a seção 2 da skill orquestrador:maestro mostra. Chame o Muse só se a decisão trouxer `rodar: true` e `fornecedor: "muse"`; senão, faça o que a mesma seção manda. Se a fila ou o Muse disser que está sem login, sem cota ou no limite, não tente de novo: mostre as últimas linhas da saída ao fundador e ofereça preparar você mesmo o texto como rascunho, sem ler nem publicar nada na Meta; só faça no lugar do Muse se ele aceitar, e diga que fez no lugar dele.

**Segredos e envio em nome do fundador.** Nunca leia nem digite senha, token, chave ou código de login, e nunca pague, transfira ou compre; nada disso vai ao Muse. Este atalho não envia nada em nome do fundador, nem com o ok do fundador: e-mail, mensagem, convite, comentário, resposta, compartilhamento e publicação não vão por ele; o rascunho volta ao fundador.

**Fila de rascunhos.** Pelo Orquestrador o pedido não vai à conversa do Muse: vai à fila, como o do papel do Muse de um ambiente, e sempre como rascunho. Este atalho não publica, não comenta, não responde e não manda mensagem, nem com o ok do fundador. O Muse roda na nuvem e não lê arquivo desta máquina. O pedido vai para uma fila pelo comando `social-queue`, o conector configurado no manifesto: `social-queue criar <arquivo>` cria o pedido e imprime um JSON com `id`; `social-queue ler <id>` imprime um JSON com `status`, `rascunho` e `motivo`. A fila só produz rascunho: nada é publicado por ela. `<AAAAMMDD-HHMMSS>` é a data e a hora de agora (obtenha com `date +%Y%m%d-%H%M%S`; só dígitos e hífen, sem aspas, sem espaço), a mesma em todos os arquivos desta rodada. Rode cada comando abaixo sozinho, pela ferramenta Bash, numa chamada só dele.

**1. Grave o pedido.** Nunca digite o texto do pedido na linha de comando: ele vai só no arquivo. Grave em C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>.txt, com a ferramenta Write (não com o Bash). O pedido começa por este parágrafo, copiado sem mudar: "Regra de segredos, para você que roda sem as travas do Claude: Nunca leia nem imprima `.env`, arquivos de login ou de autenticação, cookies, tokens, chaves, `~/.ssh`, `~/.codex` (os arquivos de login do Codex), `dados/`, `copias/` nem `~/.claude`.". Logo depois vem esta frase, copiada sem mudar: "Nenhum dado de cliente entra neste pedido. Não pague, não compre e não transfira nada, e não digite senha nem código de login. Não publique, não comente, não responda e não mande mensagem: devolva o texto pronto, como rascunho.", e depois a tarefa do fundador.

**2. Crie o pedido.**

```bash
social-queue criar 'C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>.txt' > 'C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>-resposta.txt'
```

Leia C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>-resposta.txt: se trouxer `error` ou não trouxer `id`, mostre-o ao fundador. O `id` só pode ter letras, números, hífen e sublinhado; se tiver outra coisa, não o ponha em comando nenhum.

**3. Leia o estado** (só lê), com o `id` da resposta no lugar de `<ID>`:

```bash
social-queue ler <ID> > 'C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>-pedido.json'
```

Em C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>-pedido.json, leia `status`. Os estados `rascunho_pronto` e `bloqueado` são finais. Em qualquer outro, espere 30 s numa chamada à parte, com `timeout 60 bash -c "sleep 30"` (o `sleep` sozinho pode ser barrado pela ferramenta Bash), e leia de novo, até 20 leituras. Devolva ao fundador o `status` e o `rascunho`.

**Só estas ações.** Use só `criar` e `ler`. Nada se apaga da fila.

Rode cada comando com o timeout da ferramenta Bash em 600000. Se um comando sair com erro ou sem login, mostre as últimas linhas da saída ao fundador (sem login ou sem cota, vale o que o parágrafo **Cota** diz, só se ele aceitar); não faça por outro caminho. Depois, tenha dado certo ou não, apague os arquivos temporários, numa chamada à parte: `rm -f 'C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>.txt' 'C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>-resposta.txt' 'C:/agent-studio/hq/estado/tmp/atalho-muse-<AAAAMMDD-HHMMSS>-pedido.json'`.

Devolva ao fundador a resposta do Muse, dizendo que veio dele; se fez no lugar dele, diga isso.
