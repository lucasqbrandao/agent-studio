// Gerador por ambiente: marca, saída de cada equipe, raiz permitida, escrita tudo ou nada com diário, preservação do que o
// usuário já tinha, desfazer, recusa de link e de caminho fora da raiz. Só pastas temporárias; a "raiz real" dos testes é
// uma pasta temporária posta no lugar de caminhos.ambientes, nunca o caminho do manifesto.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, parse } from "node:path";
import { spawnSync } from "node:child_process";
import {
  MARCA, POSICOES, marcado, pastaDoAmbiente, tabelaAmbientes, montarAmbiente, citacoesForaDaLista, raizPermitida, onde,
} from "./ambientes.mjs";
import { papeisDoAmbiente, paradosDoAmbiente } from "./manifesto.mjs";
import { SEDE_PADRAO } from "./sede.mjs";
import {
  CLAUDE_DO_USUARIO, MANIFESTO, REPO, TIPOS, agenteComNome, ambiente, arvore, comRaizReal, desfazer, escrever, gerar, limpar, novaRaiz, somenteArquivos,
} from "./fixtures/ambientes.mjs";

const montar = (m, id) => montarAmbiente(m, TIPOS(), ambiente(m, id), REPO);
const doArquivo = (arquivos, rel) => arquivos.find((a) => a.rel === rel)?.conteudo;

after(limpar);
const equipeAtiva = (m, id) => papeisDoAmbiente(ambiente(m, id)).filter((x) => x !== "maestro");

// ---------------------------------------------------------------------------------------------------------- a saída

test("montarAmbiente: um agente por papel ativo e os três arquivos da raiz; parados e o maestro não têm agente", () => {
  const m = MANIFESTO();
  for (const amb of m.ambientes) {
    const rels = montar(m, amb.id).map((a) => a.rel).sort();
    const esperado = [...equipeAtiva(m, amb.id).map((id) => `.claude/agents/${id}.md`), ".claude/regras-do-pedido.md", "AGENTS.md", "CLAUDE.md"].sort();
    assert.deepEqual(rels, esperado, amb.id);
    for (const p of paradosDoAmbiente(amb)) assert.ok(!rels.includes(`.claude/agents/${p.id}.md`), p.id);
  }
});

test("marca: todo arquivo gerado a leva na posição dele, e a marca fora da posição não conta", () => {
  const m = MANIFESTO();
  for (const amb of m.ambientes) {
    for (const a of montar(m, amb.id)) {
      assert.ok(POSICOES.includes(a.posicao), a.rel);
      assert.ok(marcado(a.conteudo, a.posicao), `${amb.id}/${a.rel}`);
    }
  }
  assert.ok(marcado(`${MARCA}\n# x\n`, "raiz"));
  assert.ok(marcado(`\uFEFF${MARCA}\r\n# x\r\n`, "raiz"));
  assert.ok(marcado(`---\nname: a\n---\n${MARCA}\n`, "agente"));
  assert.ok(!marcado(`# x\n${MARCA}\n`, "raiz"));
  assert.ok(!marcado(`---\nname: a\n---\n\n${MARCA}\n`, "agente"));
  assert.ok(!marcado(`${MARCA}\n`, "agente"));
  assert.ok(!marcado(`${MARCA.slice(0, -5)}\n`, "raiz"));
});

test("AGENTS.md: nome, tipo, papéis ativos e parados, produtos com os caminhos da sede e as regras do ambiente", () => {
  const m = MANIFESTO();
  const texto = doArquivo(montar(m, "webshop"), "AGENTS.md");
  const amb = ambiente(m, "webshop");
  assert.ok(texto.startsWith(`${MARCA}\n# Ambiente ${amb.nome}\n`));
  assert.ok(texto.includes(`(guia: \`${SEDE_PADRAO}/produtos/guias/${amb.tipo}.md\`)`));
  const [antesDosParados, depois] = texto.split("## Papéis parados");
  for (const id of papeisDoAmbiente(amb)) assert.ok(antesDosParados.includes(`(\`${id}\`)`), id);
  for (const p of paradosDoAmbiente(amb)) {
    assert.ok(depois.includes(`(\`${p.id}\`): `) && depois.includes(`parado: ${p.parado}`), p.id);
    assert.ok(!antesDosParados.includes(`(\`${p.id}\`)`), p.id);
  }
  for (const pr of amb.produtos) assert.ok(texto.includes(`(ficha: \`${SEDE_PADRAO}/produtos/${pr.id}.md\`)`), pr.id);
  for (const regra of amb.regras) assert.ok(texto.includes(regra), regra);
  assert.ok(texto.includes(`${SEDE_PADRAO}/estado/parar-tudo`));
});

test("o ambiente que administra lê a sede e a configuração gerada dos outros; os demais não saem da própria pasta", () => {
  const m = MANIFESTO();
  const plataforma = doArquivo(montar(m, "platform"), "AGENTS.md");
  assert.match(plataforma, /O produto desta pasta é a sede/);
  assert.ok(plataforma.includes(`\`${SEDE_PADRAO}\` (ficha: \`${SEDE_PADRAO}/produtos/hq.md\`)`));
  assert.doesNotMatch(plataforma, /Nenhum papel mexe fora desta pasta/);
  for (const id of ["newsroom", "webshop"]) {
    const texto = doArquivo(montar(m, id), "AGENTS.md");
    assert.ok(texto.includes(`3. Nenhum papel mexe fora desta pasta (\`${pastaDoAmbiente(m, ambiente(m, id))}\`)`), id);
    assert.doesNotMatch(texto, /O produto desta pasta é a sede/, id);
  }
});

test("CLAUDE.md importa o AGENTS.md", () => {
  const m = MANIFESTO();
  assert.equal(doArquivo(montar(m, "newsroom"), "CLAUDE.md"), `${MARCA}\n@AGENTS.md\n`);
});

test("varredura: nenhum arquivo gerado cita papel de outro ambiente, e a citação injetada recusa a montagem", () => {
  const m = MANIFESTO();
  for (const amb of m.ambientes) assert.doesNotThrow(() => montar(m, amb.id), amb.id);
  const ruim = MANIFESTO();
  ambiente(ruim, "newsroom").regras.push("Peça ajuda ao `lider-da-plataforma` quando travar.");
  assert.throws(() => montar(ruim, "newsroom"), /papel fora do ambiente \(lider-da-plataforma/);
  const raiz = novaRaiz();
  assert.throws(() => gerar(raiz, { m: ruim }), /papel fora do ambiente/);
  assert.deepEqual(arvore(raiz), []);
});

test("citacoesForaDaLista: pega Agent(...) e id com hífen; papel da lista e palavra comum passam", () => {
  const porId = new Map([["editor-chefe", "Editor-chefe"], ["porteiro", "Porteiro"]]);
  const lista = new Set(["porteiro"]);
  assert.deepEqual(citacoesForaDaLista("Agent(editor-chefe)\n", lista, porId).map((c) => [c.id, c.origem]), [["editor-chefe", "Agent"]]);
  assert.deepEqual(citacoesForaDaLista("Chame editor-chefe.\n", lista, porId).map((c) => c.id), ["editor-chefe"]);
  assert.deepEqual(citacoesForaDaLista("Chame `porteiro`. O porteiro cuida.\n", lista, porId), []);
});

test("citacoesForaDaLista: nome de skill com prefixo não é citação; o id seguido de dois-pontos e espaço é", () => {
  // Papel de outra equipe entra com o próprio id no lugar do nome (verificarSaida).
  for (const nome of ["Editor-chefe", "editor-chefe"]) {
    const porId = new Map([["editor-chefe", nome]]);
    const ids = (texto) => citacoesForaDaLista(texto, new Set(), porId).map((c) => c.id);
    assert.deepEqual(ids("Use a skill acme:editor-chefe e a editor-chefe:resumo.\n"), [], nome);
    assert.deepEqual(ids("Pasta .areas/hq-editor-chefe e editor-chefe-2.\n"), [], nome);
    assert.deepEqual(ids("PARA editor-chefe: model=opus\n"), ["editor-chefe"], nome);
    assert.deepEqual(ids("Fale com o EDITOR-CHEFE.\n"), ["editor-chefe"], nome);
  }
});

test("varredura: papel retirado citado em regra, restrição ou nome de produto recusa a geração", () => {
  const onde_ = {
    regra: (amb, texto) => { amb.regras.push(texto); },
    restricao: (amb, texto) => { amb.equipe[0].restricoes += ` ${texto}`; },
    produto: (amb, texto) => { amb.produtos[0].nome += `. ${texto}`; },
  };
  const montarCom = (lugar, texto) => { const m = MANIFESTO(); onde_[lugar](ambiente(m, "webshop"), texto); return () => montar(m, "webshop"); };
  for (const lugar of Object.keys(onde_)) {
    for (const [texto, id] of [["Chame o editor-de-impressos.", "editor-de-impressos"], ["Passe pelo Editor-De-Impressos.", "editor-de-impressos"],
      ["Passe pelo `diagramador`.", "diagramador"], ["Escreva PARA Diagramador: model=x.", "diagramador"], ["Use Agent(diagramador).", "diagramador"],
      ["Rode com --papel=diagramador.", "diagramador"], ["Leia papeis/diagramador.md.", "diagramador"], ["Leia .claude/agents/diagramador.md.", "diagramador"],
      ["Use orquestrador:diagramador.", "diagramador"]]) {
      assert.throws(montarCom(lugar, texto), new RegExp(`papel fora do ambiente \\(.*\\b${id}\\b`), `${lugar}: ${texto}`);
    }
    // Palavra comum em prosa, ou parte de outro nome ou caminho, não é citação.
    assert.doesNotThrow(montarCom(lugar, "O diagramador é uma palavra comum; docs/diagramador.md, --papel diagramador-x e x-editor-de-impressos-y também."), lugar);
  }
});

// ------------------------------------------------------------------------------------------------- a raiz permitida

test("raizPermitida: sem --raiz-real aceita qualquer pasta, menos a raiz real e o que fica dentro dela", () => {
  const real = novaRaiz();
  const m = comRaizReal(real);
  const fora = novaRaiz();
  assert.doesNotThrow(() => raizPermitida(fora, m));
  assert.doesNotThrow(() => raizPermitida(join(fora, "ainda-não-existe"), m));
  for (const raiz of [real, join(real, "Newsroom"), join(fora, "..", basename(real))]) {
    assert.throws(() => raizPermitida(raiz, m), /só com --raiz-real/, raiz);
  }
  for (const vazia of [undefined, "", "   "]) assert.throws(() => raizPermitida(vazia, m), /--raiz é obrigatória/);
});

test("raizPermitida: com --raiz-real, só a raiz do manifesto e só em ambiente com raiz_real_liberada", () => {
  const real = novaRaiz();
  const m = comRaizReal(real);
  const opcoes = (ambienteId) => ({ raizReal: true, ambiente: ambienteId });
  assert.doesNotThrow(() => raizPermitida(real, m, opcoes("webshop")));
  assert.throws(() => raizPermitida(real, m, { raizReal: true }), /exige --ambiente/);
  assert.equal(ambiente(m, "newsroom").raiz_real_liberada, undefined);
  assert.throws(() => raizPermitida(real, m, opcoes("newsroom")), /não liberado para a raiz real/);
  assert.throws(() => raizPermitida(real, m, opcoes("nao-existe")), /não liberado/);
  assert.throws(() => raizPermitida(novaRaiz(), m, opcoes("webshop")), /somente caminhos\.ambientes/);
  assert.throws(() => raizPermitida(join(real, "WebShop"), m, opcoes("webshop")), /somente caminhos\.ambientes/);
});

test("raizPermitida: junção que leva à raiz real é recusada, e a raiz real que é junção também", () => {
  const real = novaRaiz();
  const m = comRaizReal(real);
  const fora = novaRaiz();
  symlinkSync(real, join(fora, "atalho"), "junction");
  assert.throws(() => raizPermitida(join(fora, "atalho"), m), /só com --raiz-real/);
  symlinkSync(join(fora, "sumiu"), join(fora, "pendente"), "junction");
  assert.throws(() => raizPermitida(join(fora, "pendente"), m), /link ou junção pendente/);
  const alvo = novaRaiz();
  const atalho = join(novaRaiz(), "ambientes");
  symlinkSync(alvo, atalho, "junction");
  assert.throws(() => raizPermitida(atalho, comRaizReal(atalho), { raizReal: true, ambiente: "webshop" }), /link ou junção/);
});

test("a raiz da unidade serve de raiz do ensaio (aqui, só --mostrar)", () => {
  const [r] = gerar(parse(REPO).root, { ambiente: "webshop", mostrar: true });
  assert.equal(r.pasta, join(parse(REPO).root, "WebShop"));
});

test("pendências: a raiz real recusa a equipe que tem alguma; o ensaio não", () => {
  const real = novaRaiz();
  const m = comRaizReal(real);
  ambiente(m, "webshop").equipe[0].pendencias = ["conferir a pasta"];
  assert.throws(() => gerar(real, { m, raizReal: true, ambiente: "webshop" }), /pendências no ambiente webshop: gerente-da-loja: conferir a pasta/);
  assert.deepEqual(arvore(real), []);
  assert.doesNotThrow(() => gerar(novaRaiz(), { m, ambiente: "webshop" }));
});

test("pasta de ambiente que sai da raiz, ou que é a própria raiz, é recusada, sem escrever nada", () => {
  // O validador já recusa estas pastas; aqui é a trava da escrita, sozinha.
  const base = novaRaiz();
  const raiz = join(base, "raiz");
  mkdirSync(raiz);
  for (const pasta of ["../fora", ".", "x/..", join(base, "fora")]) {
    const m = MANIFESTO();
    ambiente(m, "newsroom").pasta = pasta;
    assert.throws(() => gerar(raiz, { m }), /fora da pasta do ambiente/, pasta);
    assert.deepEqual(arvore(base), ["raiz/"], pasta);
  }
});

// ---------------------------------------------------------------------------------------- escrever, repetir, desfazer

test("gerar as três equipes, repetir sem mudar nada e desfazer cada uma devolve a raiz vazia", () => {
  const raiz = novaRaiz();
  const primeira = gerar(raiz);
  assert.deepEqual(primeira.map((r) => r.id), ["newsroom", "webshop", "platform"]);
  assert.deepEqual(primeira.map((r) => r.escritos), [8, 7, 6]);
  const depois = arvore(raiz);
  const tempos = () => somenteArquivos(raiz).map((l) => statSync(join(raiz, l.split(" ")[0])).mtimeMs);
  const antes = tempos();
  const segunda = gerar(raiz);
  assert.deepEqual(segunda.map((r) => [r.escritos, r.apagados.length]), [[0, 0], [0, 0], [0, 0]]);
  assert.deepEqual(arvore(raiz), depois);
  assert.deepEqual(tempos(), antes);
  for (const id of ["newsroom", "webshop", "platform"]) desfazer(raiz, id);
  // Sobra só a pasta de cada ambiente, onde fica o diário de volta.
  assert.deepEqual(arvore(raiz), ["Newsroom/", "Platform/", "WebShop/"]);
});

const AGENTS_DO_USUARIO = Buffer.from("# meus agentes\n");

test("CLAUDE.md e AGENTS.md do usuário são preservados, importados pelo novo CLAUDE.md e voltam byte a byte no desfazer", () => {
  const raiz = novaRaiz();
  const dir = join(raiz, "WebShop");
  escrever(join(dir, "CLAUDE.md"), CLAUDE_DO_USUARIO);
  escrever(join(dir, "AGENTS.md"), AGENTS_DO_USUARIO);
  escrever(join(dir, "loja", "pedido.txt"), "arquivo do produto");
  const antes = arvore(raiz);
  gerar(raiz, { ambiente: "webshop" });
  assert.deepEqual(readFileSync(join(dir, "CLAUDE.preservado.md")), CLAUDE_DO_USUARIO);
  assert.deepEqual(readFileSync(join(dir, "AGENTS.preservado.md")), AGENTS_DO_USUARIO);
  assert.equal(readFileSync(join(dir, "CLAUDE.md"), "utf8"), `${MARCA}\n@AGENTS.md\n@AGENTS.preservado.md\n@CLAUDE.preservado.md\n`);
  const gerado = arvore(raiz);
  gerar(raiz, { ambiente: "webshop" });
  assert.deepEqual(arvore(raiz), gerado);
  desfazer(raiz, "webshop");
  assert.deepEqual(arvore(raiz), antes);
});

test("preservado que já existe com outro conteúdo não é sobrescrito: o novo ganha um número", () => {
  const raiz = novaRaiz();
  const dir = join(raiz, "WebShop");
  escrever(join(dir, "CLAUDE.md"), CLAUDE_DO_USUARIO);
  escrever(join(dir, "CLAUDE.preservado.md"), "outro conteúdo");
  gerar(raiz, { ambiente: "webshop" });
  assert.equal(readFileSync(join(dir, "CLAUDE.preservado.md"), "utf8"), "outro conteúdo");
  assert.deepEqual(readFileSync(join(dir, "CLAUDE.preservado-2.md")), CLAUDE_DO_USUARIO);
  desfazer(raiz, "webshop");
  assert.deepEqual(readFileSync(join(dir, "CLAUDE.md")), CLAUDE_DO_USUARIO);
});

test("tudo ou nada: agente do usuário sem a marca, com o nome de um papel, para sem escrever nada em ambiente nenhum", () => {
  for (const [rel, conteudo] of [
    ["WebShop/.claude/agents/gerente-da-loja.md", agenteComNome("gerente-da-loja")],
    ["WebShop/.claude/agents/outro-arquivo.md", agenteComNome("dev-checkout")],
  ]) {
    const raiz = novaRaiz();
    escrever(join(raiz, rel), conteudo);
    const antes = arvore(raiz);
    assert.throws(() => gerar(raiz), /nada foi escrito[\s\S]*colisão em webshop/, rel);
    assert.deepEqual(arvore(raiz), antes, rel);
  }
});

test("--agentes-usuario: agente do usuário com o nome de um papel é colisão, pelo nome do arquivo e sem diferenciar caixa", () => {
  const usuario = novaRaiz();
  writeFileSync(join(usuario, "outro.md"), "x");
  assert.equal(gerar(novaRaiz(), { agentesUsuario: usuario }).length, 3);
  writeFileSync(join(usuario, "Gerente-Da-Loja.md"), "x");
  const raiz = novaRaiz();
  assert.throws(() => gerar(raiz, { agentesUsuario: usuario }), /nada foi escrito[\s\S]*colisão em webshop: .*Gerente-Da-Loja\.md/);
  assert.deepEqual(arvore(raiz), []);
  assert.throws(() => gerar(novaRaiz(), { agentesUsuario: join(usuario, "nao-existe") }), /--agentes-usuario precisa ser uma pasta/);
});

test(".claude/skills: pasta com o nome de um papel é colisão, e junção é recusada, sem escrever nada", () => {
  const raiz = novaRaiz();
  const skills = join(raiz, "WebShop", ".claude", "skills");
  escrever(join(skills, "resumo", "SKILL.md"), "# Resumo\n");
  assert.doesNotThrow(() => gerar(raiz, { ambiente: "webshop", mostrar: true }));
  escrever(join(skills, "Dev-Checkout", "SKILL.md"), "# Checkout\n");
  const antes = arvore(raiz);
  assert.throws(() => gerar(raiz, { ambiente: "webshop" }), /colisão em webshop: pasta de habilidade com o nome de um papel de webshop: Dev-Checkout/);
  assert.deepEqual(arvore(raiz), antes);
  const outra = novaRaiz();
  mkdirSync(join(outra, "WebShop", ".claude"), { recursive: true });
  symlinkSync(skills, join(outra, "WebShop", ".claude", "skills"), "junction");
  assert.throws(() => gerar(outra, { ambiente: "webshop" }), /link recusado em \.claude\/skills/);
  assert.ok(!existsSync(join(outra, "WebShop", "AGENTS.md")));
});

test("apaga só o que ele mesmo gerou e saiu da saída; o que é do usuário fica", () => {
  const raiz = novaRaiz();
  const agentes = join(raiz, "WebShop", ".claude", "agents");
  escrever(join(agentes, "velho.md"), `---\nname: velho\n---\n${MARCA}\nsaiu da equipe\n`);
  escrever(join(agentes, "meu.md"), agenteComNome("meu"));
  escrever(join(agentes, "sub", "guardado.md"), `---\nname: velho\n---\n${MARCA}\n`);
  const [r] = gerar(raiz, { ambiente: "webshop" });
  assert.deepEqual(r.apagados, [join(raiz, "WebShop", ".claude/agents/velho.md")]);
  assert.ok(!existsSync(join(agentes, "velho.md")));
  assert.equal(readFileSync(join(agentes, "meu.md"), "utf8"), agenteComNome("meu"));
  assert.ok(existsSync(join(agentes, "sub", "guardado.md")));
});

test("junção na pasta do ambiente ou em .claude e link físico no lugar de um arquivo são recusados sem escrever", () => {
  for (const onde_ of ["WebShop", "WebShop/.claude"]) {
    const raiz = novaRaiz();
    const fora = novaRaiz();
    mkdirSync(dirname(join(raiz, onde_)), { recursive: true });
    symlinkSync(fora, join(raiz, onde_), "junction");
    assert.throws(() => gerar(raiz, { ambiente: "webshop" }), /link ou junção/, onde_);
    assert.deepEqual(readdirSync(fora), [], onde_);
  }
  const raiz = novaRaiz();
  const fora = join(novaRaiz(), "outro.md");
  writeFileSync(fora, `${MARCA}\nde fora\n`);
  mkdirSync(join(raiz, "WebShop"));
  linkSync(fora, join(raiz, "WebShop", "CLAUDE.md"));
  assert.throws(() => gerar(raiz, { ambiente: "webshop" }), /link físico/);
  assert.equal(readFileSync(fora, "utf8"), `${MARCA}\nde fora\n`);
});

test("--mostrar lista as mudanças e não escreve nada", () => {
  const raiz = novaRaiz();
  escrever(join(raiz, "WebShop", "CLAUDE.md"), CLAUDE_DO_USUARIO);
  const antes = arvore(raiz);
  const [r] = gerar(raiz, { ambiente: "webshop", mostrar: true });
  const categorias = new Set(r.mudancas.map((x) => x.categoria));
  assert.deepEqual([...categorias].sort(), ["CRIADO", "PRESERVADO", "SOBRESCRITO"]);
  assert.deepEqual(arvore(raiz), antes);
});

// --------------------------------------------------------------------------------------------- a linha de comando

const cli = (...args) => spawnSync(process.execPath, [join(REPO, "scripts", "gerar.mjs"), ...args], { encoding: "utf8" });

test("linha de comando: gerar, repetir e desfazer numa pasta de teste", () => {
  const raiz = novaRaiz();
  escrever(join(raiz, "Newsroom", "CLAUDE.md"), CLAUDE_DO_USUARIO);
  const antes = somenteArquivos(raiz);
  const um = cli("ambientes", "--raiz", raiz);
  assert.equal(um.status, 0, um.stderr);
  assert.match(um.stdout, /newsroom: 8 arquivos em /);
  assert.match(um.stdout, /webshop: 7 arquivos em /);
  assert.match(um.stdout, /platform: 6 arquivos em /);
  const dois = cli("ambientes", "--raiz", raiz);
  assert.equal(dois.status, 0, dois.stderr);
  assert.match(dois.stdout, /newsroom: 0 arquivos em /);
  for (const id of ["newsroom", "webshop", "platform"]) {
    const volta = cli("ambientes", "desfazer", "--raiz", raiz, "--ambiente", id);
    assert.equal(volta.status, 0, volta.stderr);
    assert.match(volta.stdout, new RegExp(`Desfeito ${id}: `));
  }
  assert.deepEqual(somenteArquivos(raiz), antes);
});

test("linha de comando: erros de uso saem com 1, sem escrever nada", () => {
  const raiz = novaRaiz();
  for (const [args, erro] of [
    [["ambientes"], /--raiz é obrigatória/],
    [["ambientes", "--raiz", raiz, "--sem-conferir"], /argumento desconhecido/],
    [["ambientes", "--raiz", raiz, "--raiz", raiz], /argumento repetido/],
    [["ambientes", "--raiz", raiz, "--ambiente", "nao-existe"], /ambiente desconhecido/],
    [["ambientes", "desfazer", "--raiz", raiz], /desfazer exige --ambiente/],
  ]) {
    const r = cli(...args);
    assert.equal(r.status, 1, `${args.join(" ")}: ${r.stdout}`);
    assert.match(r.stderr, erro, args.join(" "));
  }
  assert.deepEqual(arvore(raiz), []);
});

test("onde diz o ambiente da pasta, sem precisar que ela exista", () => {
  const m = MANIFESTO();
  const [primeiro] = tabelaAmbientes(m);
  assert.equal(onde(m, `${primeiro.pasta}/boletim/arquivo`), `Ambiente desta sessão: ${primeiro.nome} (${primeiro.pasta})`);
  assert.equal(onde(m, `${m.caminhos.sede}/scripts`), "Fora de ambiente: sem papéis");
  const r = spawnSync(process.execPath, [join(REPO, "scripts", "ambientes.mjs"), "onde", primeiro.pasta], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), `Ambiente desta sessão: ${primeiro.nome} (${primeiro.pasta})`);
});
