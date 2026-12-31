// A escrita tudo ou nada e o diário de volta (.sede-volta): o que acontece quando algo muda, aparece, falha ou trava no meio
// de uma rodada. Só pastas temporárias.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MARCA } from "./ambientes.mjs";
import { ganchos } from "./ambientes-diario.mjs";
import { SEDE_PADRAO } from "./sede.mjs";
import {
  CLAUDE_DO_USUARIO, REPO, arvore, comRaizReal, desfazer, escrever, gerar, limpar, novaRaiz, sha256, somenteArquivos,
} from "./fixtures/ambientes.mjs";

after(limpar);

// A loja com um CLAUDE.md do usuário, que a rodada preserva e a volta precisa devolver byte a byte.
function lojaComOriginal() {
  const raiz = novaRaiz();
  const dir = join(raiz, "WebShop");
  const claude = join(dir, "CLAUDE.md");
  escrever(claude, CLAUDE_DO_USUARIO);
  return { raiz, dir, claude };
}
const LOJA = { ambiente: "webshop" };
const AGENTE = ".claude/agents/gerente-da-loja.md";
const auxiliares = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((r) => r.includes(".sede-tmp"));
const diarioDe = (dir) => join(dir, ".sede-volta", readdirSync(join(dir, ".sede-volta"))[0], "diario.json");
function adulterar(dir, mudar) {
  const caminho = diarioDe(dir);
  const diario = JSON.parse(readFileSync(caminho, "utf8"));
  mudar(diario);
  writeFileSync(caminho, JSON.stringify(diario));
}

// ------------------------------------------------------------------------------------------ a rodada que não termina

test("falha no meio da rodada devolve todos os ambientes ao estado anterior", () => {
  const raiz = novaRaiz();
  escrever(join(raiz, "WebShop", "CLAUDE.md"), CLAUDE_DO_USUARIO);
  const antes = somenteArquivos(raiz);
  assert.throws(() => gerar(raiz, { _passo: ({ tipo, dir }) => {
    if (tipo === "publicar" && dir === join(raiz, "Platform")) throw new Error("falha injetada");
  } }), /falha injetada/);
  assert.deepEqual(somenteArquivos(raiz), antes);
});

test("saída abrupta deixa o diário incompleto: a geração para com o comando de desfazer, e desfazer recompõe", () => {
  const raiz = novaRaiz();
  const dir = join(raiz, "WebShop");
  escrever(join(dir, "CLAUDE.md"), CLAUDE_DO_USUARIO);
  const antes = somenteArquivos(raiz);
  const filho = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { gerarAmbientes } from "./scripts/ambientes.mjs";
    import { readFileSync } from "node:fs";
    const ler = (p) => JSON.parse(readFileSync(p, "utf8"));
    gerarAmbientes({ m: ler("manifesto.json"), tj: ler("produtos/tipos.json"), sede: process.cwd(),
      raiz: process.argv[1], ambiente: "webshop", _passo: ({ tipo }) => { if (tipo === "publicar") process.exit(71); } });
  `, raiz], { cwd: REPO, encoding: "utf8" });
  assert.equal(filho.status, 71, filho.stderr);
  assert.throws(() => gerar(raiz, { ambiente: "webshop" }), /diário incompleto[\s\S]*ambientes desfazer[\s\S]*--ambiente webshop/);
  desfazer(raiz, "webshop");
  assert.deepEqual(somenteArquivos(raiz), antes);
  assert.doesNotThrow(() => gerar(raiz, { ambiente: "webshop" }));
});

test("desfazer para antes de tocar em qualquer arquivo se o que foi gerado mudou depois", () => {
  const raiz = novaRaiz();
  gerar(raiz, { ambiente: "webshop" });
  writeFileSync(join(raiz, "WebShop", "CLAUDE.md"), `${MARCA}\nedição do usuário\n`);
  const antes = arvore(raiz);
  assert.throws(() => desfazer(raiz, "webshop"), /mudou/);
  assert.deepEqual(arvore(raiz), antes);
  assert.throws(() => desfazer(raiz, "newsroom"), /nenhuma rodada para desfazer/);
});

test("compensação: o ambiente que não consegue voltar não impede a volta dos outros, e o erro diz os dois motivos", () => {
  const raiz = novaRaiz();
  for (const pasta of ["Newsroom", "WebShop"]) escrever(join(raiz, pasta, "CLAUDE.md"), CLAUDE_DO_USUARIO);
  const antes = somenteArquivos(raiz);
  const plataforma = join(raiz, "Platform");
  assert.throws(() => gerar(raiz, { _passo: ({ tipo, dir, rel }) => {
    if (tipo !== "publicar" || dir !== plataforma) return;
    writeFileSync(join(dir, rel), "editado durante a rodada\n");
    throw new Error("falha injetada");
  } }), (e) => e instanceof AggregateError && /falha injetada; compensação incompleta: mudou/.test(e.message));
  assert.deepEqual(somenteArquivos(raiz).filter((l) => !l.startsWith("Platform/")), antes);
  assert.throws(() => gerar(raiz, { ambiente: "platform" }), /diário incompleto[\s\S]*--ambiente platform/);
  assert.doesNotThrow(() => gerar(raiz, LOJA));
});

test("passo registrado e não executado sai do diário em disco antes de o erro subir", () => {
  const { raiz, dir } = lojaComOriginal();
  let depois;
  assert.throws(() => gerar(raiz, { ...LOJA, _passo: ({ tipo, rel }) => {
    if (tipo === "antes-do-rename" && rel === AGENTE) throw new Error("falha injetada");
    if (tipo === "passo-desfeito" && !depois) depois = JSON.parse(readFileSync(diarioDe(dir), "utf8"));
  } }), /falha injetada/);
  assert.ok(depois);
  assert.equal(depois.passos.some((p) => p.tipo === "publicar" && p.rel === AGENTE), false);
});

test("diário incompleto na raiz real: o comando de desfazer sugerido leva --raiz-real", () => {
  const real = novaRaiz();
  const m = comRaizReal(real);
  const opcoes = { m, raizReal: true, ...LOJA };
  assert.throws(() => gerar(real, { ...opcoes, _passo: ({ tipo, dir, rel }) => {
    if (tipo === "publicar") { writeFileSync(join(dir, rel), "editado\n"); throw new Error("falha injetada"); }
  } }), /compensação incompleta/);
  assert.throws(() => gerar(real, opcoes), (e) => e.message.includes(`node "${SEDE_PADRAO}/scripts/gerar.mjs" ambientes desfazer --raiz "`)
    && e.message.endsWith(" --ambiente webshop --raiz-real"));
});

// --------------------------------------------------------------------------- o que muda entre a leitura e a escrita

for (const [acao, nome] of [["sobrescrever", "gerente-da-loja.md"], ["apagar", "velho.md"]]) {
  test(`arquivo gerado que mudou entre o pré-voo e ${acao} para a rodada, com a edição intacta`, () => {
    const raiz = novaRaiz();
    gerar(raiz, LOJA);
    const rel = `.claude/agents/${nome}`;
    const alvo = join(raiz, "WebShop", rel);
    writeFileSync(alvo, `---\nname: papel\n---\n${MARCA}\nversão antiga\n`);
    const edicao = `---\nname: papel\n---\n${MARCA}\nedição no meio da rodada\n`;
    let movido = false;
    assert.throws(() => gerar(raiz, { ...LOJA, _passo: (passo) => {
      if (passo.tipo === "mover" && passo.rel === rel) writeFileSync(alvo, edicao);
      if (passo.tipo === "movido" && passo.rel === rel) movido = true;
    } }), /mudou depois do pré-voo/);
    assert.equal(movido, false);
    assert.equal(readFileSync(alvo, "utf8"), edicao);
  });
}

test("a conferência depois do rename devolve ao lugar o arquivo que mudou enquanto era movido", () => {
  const raiz = novaRaiz();
  gerar(raiz, LOJA);
  const alvo = join(raiz, "WebShop", AGENTE);
  const gerado = readFileSync(alvo, "utf8");
  writeFileSync(alvo, `${gerado}versão anterior\n`);
  const edicao = `${gerado}edição enquanto era movido\n`;
  assert.throws(() => gerar(raiz, { ...LOJA, _passo: (passo) => {
    if (passo.tipo === "movido" && passo.rel === AGENTE) writeFileSync(passo.destino, edicao);
  } }), /mudou depois do pré-voo/);
  assert.equal(readFileSync(alvo, "utf8"), edicao);
});

test("publicar não substitui um arquivo que apareceu no meio da rodada, e a rodada volta", () => {
  const { raiz, dir, claude } = lojaComOriginal();
  const alvo = join(dir, AGENTE);
  assert.throws(() => gerar(raiz, { ...LOJA, _passo: ({ tipo, rel }) => {
    if (tipo === "antes-do-rename" && rel === AGENTE) writeFileSync(alvo, "de outra pessoa\n");
  } }), /EEXIST/);
  assert.equal(readFileSync(alvo, "utf8"), "de outra pessoa\n");
  assert.deepEqual(readFileSync(claude), CLAUDE_DO_USUARIO);
  assert.deepEqual(auxiliares(dir), []);
});

// ------------------------------------------------------------------------- o arquivo que outro programa está segurando

const ocupado = () => Object.assign(new Error("EBUSY: teste"), { code: "EBUSY" });
// Troca o gancho só durante a ação, que recebe o contador de falhas injetadas.
function comGancho(deveFalhar, acao) {
  let falhas = 0;
  ganchos.antesDeOperacao = (caminho) => { if (deveFalhar(caminho, falhas)) { falhas += 1; throw ocupado(); } };
  try { acao(); } finally { ganchos.antesDeOperacao = null; }
  return falhas;
}
const temDoisNomes = (caminho) => statSync(caminho, { throwIfNoEntry: false })?.nlink === 2;

test("arquivo ocupado: a operação é repetida até 3 vezes; depois, o erro diz qual programa fechar", () => {
  const raiz = novaRaiz();
  assert.equal(comGancho((_, falhas) => falhas < 2, () => gerar(raiz, LOJA)), 2);
  assert.ok(existsSync(join(raiz, "WebShop", AGENTE)));
  comGancho(() => true, () => assert.throws(() => gerar(novaRaiz(), LOJA), /feche o programa que usa .+ e rode de novo/));
});

// Publicar é criar um segundo nome (link físico) e apagar o provisório. Se só o apagar falha, o arquivo fica com dois nomes.
const provisorioComDoisNomes = (caminho) => /\.sede-tmp-/.test(caminho) && temDoisNomes(caminho);
const nomesDoUltimo = (dir) => {
  const passo = JSON.parse(readFileSync(diarioDe(dir), "utf8")).passos.filter((p) => p.tipo === "publicar").at(-1);
  return { alvo: join(dir, passo.rel), aux: join(dir, dirname(passo.rel), passo.aux) };
};
function presoComDoisNomes() {
  const loja = lojaComOriginal();
  comGancho(provisorioComDoisNomes, () => assert.throws(() => gerar(loja.raiz, LOJA), /feche o programa/));
  return { ...loja, ...nomesDoUltimo(loja.dir) };
}

test("dois nomes: se o provisório não sai na publicação, a compensação termina de apagá-lo", () => {
  const { raiz, dir, claude } = lojaComOriginal();
  const falhas = comGancho((caminho, n) => n < 3 && provisorioComDoisNomes(caminho), () => assert.throws(() => gerar(raiz, LOJA), /feche o programa/));
  assert.equal(falhas, 3);
  assert.deepEqual(auxiliares(dir), []);
  assert.deepEqual(readFileSync(claude), CLAUDE_DO_USUARIO);
  gerar(raiz, LOJA);
  assert.equal(statSync(join(dir, AGENTE)).nlink, 1);
});

test("dois nomes: se nem a compensação consegue, o desfazer termina e devolve o original", () => {
  const { raiz, dir, claude, alvo, aux } = presoComDoisNomes();
  assert.equal(statSync(alvo).nlink, 2);
  assert.equal(statSync(alvo).ino, statSync(aux).ino);
  desfazer(raiz, "webshop");
  assert.deepEqual(readFileSync(claude), CLAUDE_DO_USUARIO);
  assert.deepEqual(auxiliares(dir), []);
  assert.ok(!existsSync(alvo));
  assert.ok(!existsSync(join(dir, "CLAUDE.preservado.md")));
});

test("dois nomes na devolução do original: o desfazer seguinte conclui", () => {
  const { raiz, dir, claude } = lojaComOriginal();
  gerar(raiz, LOJA);
  const preservado = join(dir, "CLAUDE.preservado.md");
  const falhas = comGancho((caminho, n) => n < 3 && caminho === preservado && temDoisNomes(caminho),
    () => assert.throws(() => desfazer(raiz, "webshop"), /feche o programa/));
  assert.equal(falhas, 3);
  assert.equal(statSync(claude).nlink, 2);
  desfazer(raiz, "webshop");
  assert.deepEqual(readFileSync(claude), CLAUDE_DO_USUARIO);
  assert.equal(statSync(claude).nlink, 1);
  assert.ok(!existsSync(preservado));
});

test("dois nomes: um link físico que o diário não explica continua recusado, sem escrever nada", () => {
  for (const preparar of [
    ({ raiz, alvo }) => linkSync(alvo, join(raiz, "externo.md")), // um terceiro nome
    ({ raiz, alvo, aux }) => { // o provisório virou outro arquivo, com o mesmo conteúdo
      const bytes = readFileSync(alvo);
      rmSync(aux);
      writeFileSync(aux, bytes);
      linkSync(alvo, join(raiz, "externo.md"));
    },
  ]) {
    const preso = presoComDoisNomes();
    preparar(preso);
    const antes = arvore(preso.raiz);
    assert.throws(() => desfazer(preso.raiz, "webshop"), /link físico/);
    assert.deepEqual(arvore(preso.raiz), antes);
  }
});

// ----------------------------------------------------------------------------- o diário que não merece confiança

test("diário ilegível, sem assinatura ou com caminho para fora é recusado, sem tocar em arquivo nenhum", () => {
  const conteudo = `---\nname: papel\n---\n${MARCA}\nde fora\n`;
  const aMais = (rel) => (diario) => diario.passos.push({ tipo: "publicar", rel, aux: ".sede-tmp-1-00000000-0000-0000-0000-000000000000",
    assinatura: { sha256: sha256(Buffer.from(conteudo)) }, posicao: "agente" });
  const deFora = join(novaRaiz(), "fora.md");
  writeFileSync(deFora, conteudo);
  for (const [nome, mudar] of [
    ["sem a soma", (diario) => { delete diario.passos.find((p) => p.tipo === "publicar" && p.rel === "CLAUDE.md").assinatura.sha256; }],
    ["../", aMais("../fora.md")],
    ["caminho absoluto", aMais(deFora)],
    ["de outro ambiente", (diario) => { diario.ambiente = "newsroom"; }],
    ["pasta criada para fora", (diario) => { diario.pastasCriadas.push("../fora"); }],
  ]) {
    const raiz = novaRaiz();
    gerar(raiz, LOJA);
    writeFileSync(join(raiz, "fora.md"), conteudo);
    adulterar(join(raiz, "WebShop"), mudar);
    const antes = arvore(raiz);
    assert.throws(() => desfazer(raiz, "webshop"), /diário inválido/, nome);
    assert.deepEqual(arvore(raiz), antes, nome);
    assert.equal(readFileSync(deFora, "utf8"), conteudo, nome);
  }
  const raiz = novaRaiz();
  gerar(raiz, LOJA);
  const caminho = diarioDe(join(raiz, "WebShop"));
  writeFileSync(caminho, "{ cortado");
  assert.throws(() => desfazer(raiz, "webshop"), (e) => /diário corrompido/.test(e.message) && e.message.includes(caminho));
});

test("desfazer com .claude trocada por uma junção não apaga nada fora da pasta, nem com a caixa do diário mudada", () => {
  for (const pasta of [".claude/agents/", ".CLAUDE/Agents/"]) {
    const raiz = novaRaiz();
    const dir = join(raiz, "WebShop");
    gerar(raiz, LOJA);
    const fora = novaRaiz();
    const bytes = readFileSync(join(dir, AGENTE));
    escrever(join(fora, "agents", "gerente-da-loja.md"), bytes);
    rmSync(join(dir, ".claude"), { recursive: true });
    symlinkSync(fora, join(dir, ".claude"), "junction");
    adulterar(dir, (diario) => { for (const p of diario.passos) p.rel = p.rel.replace(".claude/agents/", pasta); });
    assert.throws(() => desfazer(raiz, "webshop"), /link ou junção/, pasta);
    assert.deepEqual(readFileSync(join(fora, "agents", "gerente-da-loja.md")), bytes, pasta);
  }
});

test("desfazer: arquivo gerado que o usuário já apagou vira aviso, e o resto volta", () => {
  const { raiz, dir, claude } = lojaComOriginal();
  gerar(raiz, LOJA);
  rmSync(join(dir, AGENTE));
  assert.match(desfazer(raiz, "webshop"), /Aviso: publicação concluída que já não existe[^\n]*gerente-da-loja\.md/);
  assert.deepEqual(readFileSync(claude), CLAUDE_DO_USUARIO);
});
