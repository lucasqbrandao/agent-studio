// scripts/codex-travado.mjs: a chamada do Codex com a trava de leitura, sem citar pasta negada na linha (um gancho do
// ambiente poderia barrá-la). Nunca chama o codex de verdade: o PATH do teste leva um falso, e as pastas são temporárias.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, lutimesSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { conferirVersao, limparTemporaria, montarChamada } from "./codex-travado.mjs";
import { montarAmbiente } from "./ambientes.mjs";
import { SEDE_PADRAO } from "./sede.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFESTO = () => JSON.parse(readFileSync(join(REPO, "manifesto.json"), "utf8"));
const TIPOS = () => JSON.parse(readFileSync(join(REPO, "produtos", "tipos.json"), "utf8"));
// No Windows, o Git Bash, não o bash do WSL que pode vir antes no PATH.
const GIT_BASH = "C:/Program Files/Git/bin/bash.exe";
const BASH = process.platform === "win32" && existsSync(GIT_BASH) ? GIT_BASH : "bash";
// O papel do Codex com trava de leitura no exemplo: o arquivista da redação.
const ID = "arquivista";
const PASTA = "boletim/arquivo";
const SO_CLAUDE = ["boletim/fontes"];
const AMBIENTE = "Newsroom";
const barra = (caminho) => caminho.replaceAll("\\", "/");
const ambienteDe = (m) => m.ambientes.find((a) => a.id === "newsroom");
const papelDe = (a, id = ID) => a.equipe.find((x) => x.id === id);

const AVISO = "Nesta sandbox o Python não roda: não tente rodá-lo nem rodar os testes, e não trate isso como bloqueio. Crie todos os arquivos pedidos, sem deixar nenhum para depois, e diga na resposta que os testes ficam para quem chamou.";

const esperados = (raiz, pedido, resposta, modelo = "gpt-6.1-terra", esforco = "medium", negadas = SO_CLAUDE) => ["exec", "-C", `${raiz}/${PASTA}`,
  "--skip-git-repo-check", "--approve-for-me", "-m", modelo, "-c", `model_reasoning_effort=${esforco}`,
  "-c", 'default_permissions="travado"', "-c",
  `permissions.travado.filesystem={":root"="read",":tmpdir"="write","${raiz}/${PASTA}"="write",`
    + `${negadas.map((p) => `"${raiz}/${p}"="deny"`).join(",")}}`,
  "-o", resposta, `Leia o pedido completo no arquivo ${pedido} e siga-o como se estivesse escrito aqui. ${AVISO}`];
const raizDe = (m) => `${m.caminhos.ambientes}/${AMBIENTE}`;

test("montarChamada: o perfil inteiro do papel, com a lista negada do ambiente", () => {
  const m = MANIFESTO();
  assert.deepEqual(montarChamada(m, [ID, "C:/t/p.txt", "C:/t/r.txt"], () => true), esperados(raizDe(m), "C:/t/p.txt", "C:/t/r.txt"));
});

// A lista negada é a mesma para todos os papéis do Codex do ambiente: a negação grava ACL persistente para o grupo da sandbox.
test("montarChamada: a lista negada é a mesma para todos os papéis do ambiente, mesmo com pastas diferentes", () => {
  const m = MANIFESTO();
  const a = ambienteDe(m);
  a.pastas_so_claude = ["boletim/fontes", "boletim/contratos"];
  a.equipe.push({ ...papelDe(a), id: "outro-do-codex", pastas: ["boletim/rascunhos"] });
  const nega = (args) => args.find((x) => x.startsWith("permissions.travado.filesystem=")).match(/"[^"]+"="deny"/g);
  const um = montarChamada(m, [ID, "p", "r"], () => true);
  const outro = montarChamada(m, ["outro-do-codex", "p", "r"], () => true);
  assert.deepEqual(nega(um), nega(outro));
  assert.equal(nega(um).length, 2);
  assert.notEqual(um[2], outro[2]);
});

test("montarChamada: o aviso da sandbox não cita pasta negada", () => {
  const ultimo = montarChamada(MANIFESTO(), [ID, "p", "r"], () => true).at(-1);
  for (const pasta of SO_CLAUDE) assert.ok(!ultimo.includes(pasta), pasta);
});

test("montarChamada: modelo e esforço opcionais", () => {
  const m = MANIFESTO();
  const args = montarChamada(m, [ID, "p", "r", "-m", "gpt-6-luna", "-e", "max"], () => true);
  assert.deepEqual(args, esperados(raizDe(m), "p", "r", "gpt-6-luna", "max"));
});

test("montarChamada: recusa papel, modelo, esforço e argumento fora do previsto", () => {
  const m = MANIFESTO();
  const ok = [ID, "p", "r"];
  for (const [rotulo, args, erro] of [
    ["papel desconhecido", ["ninguem", "p", "r"], /papel/],
    ["papel do Claude", ["editor-chefe", "p", "r"], /papel/],
    ["Codex de ambiente sem a trava", ["dev-checkout", "p", "r"], /papel/],
    ["papel do Antigravity", ["revisor", "p", "r"], /não é um papel do Codex/],
    ["sem a resposta", [ID, "p"], /uso:/],
    ["sem argumento", [], /uso:/],
    ["pedido que é flag", [ID, "-c", "r"], /uso:/],
    ["argumento a mais", [...ok, "x"], /argumento/],
    ["flag desconhecida", [...ok, "-c", "x=1"], /argumento/],
    ["flag repetida", [...ok, "-e", "low", "-e", "low"], /argumento/],
    ["flag sem valor", [...ok, "-m"], /argumento/],
    ["modelo de outro fornecedor", [...ok, "-m", "sonnet"], /modelo/],
    ["esforço inexistente", [...ok, "-e", "enorme"], /esforço/],
    ["esforço acima do máximo", [...ok, "-m", "gpt-6-luna", "-e", "ultra"], /máximo/],
  ]) assert.throws(() => montarChamada(m, args, () => true), erro, rotulo);
});

test("montarChamada: recusa papel parado, com git, com duas pastas, sem pasta só do Claude e ambiente sem a trava", () => {
  for (const [rotulo, mudar, erro] of [
    ["sem a trava", (a) => { delete a.trava_leitura_codex; }, /não é um papel do Codex/],
    ["sem pastas_so_claude", (a) => { delete a.pastas_so_claude; }, /sem pastas_so_claude/],
    ["parado", (a, p) => { p.parado = "sim"; }, /não é um papel do Codex/],
    ["com git", (a, p) => { p.git = true; }, /não é um papel do Codex/],
    ["com duas pastas", (a, p) => { p.pastas = [PASTA, "boletim/rascunhos"]; }, /não é um papel do Codex/],
  ]) {
    const m = MANIFESTO();
    const a = ambienteDe(m);
    mudar(a, papelDe(a));
    assert.throws(() => montarChamada(m, [ID, "p", "r"], () => true), erro, rotulo);
  }
});

// O script recebe só o id: com o mesmo id em dois ambientes travados, escolher um aplicaria as pastas negadas do outro.
test("montarChamada: o mesmo id em dois ambientes com a trava é recusado, e o erro diz quais", () => {
  const m = MANIFESTO();
  m.ambientes.push({ ...structuredClone(ambienteDe(m)), id: "outro", nome: "Outro", pasta: "Outro" });
  assert.throws(() => montarChamada(m, [ID, "p", "r"], () => true), /mais de um ambiente.*newsroom, outro/);
});

test("montarChamada: pasta negada que não existe falha fechado e diz qual", () => {
  const m = MANIFESTO();
  for (const falta of SO_CLAUDE) {
    assert.throws(() => montarChamada(m, [ID, "p", "r"], (c) => !c.endsWith(`/${AMBIENTE}/${falta}`)),
      (e) => e.message.includes(`/${AMBIENTE}/${falta}`) && /não foi chamado/.test(e.message), falta);
  }
});

// ---------------------------------------------------------------------------- a linha gerada, rodada de verdade

const linhaGerada = () => {
  const m = MANIFESTO();
  const texto = montarAmbiente(m, TIPOS(), ambienteDe(m), REPO).find((a) => a.rel === `.claude/agents/${ID}.md`).conteudo;
  return { texto, linha: texto.split("\n").find((l) => l.startsWith("nohup ")) };
};
// Sede temporária (cópia dos scripts e um manifesto com a raiz falsa) e um codex falso com a forma do npm: codex.cmd ao
// lado de node_modules/@openai/codex/bin/codex.js, que abre um processo filho, como o de verdade abre o codex.exe.
function bancada(t, { semPasta, arquivoNoLugar, versao = "0.166.0" } = {}) {
  // Pelo caminho real: a pasta temporária pode vir em nome curto (8.3), e o script usa o caminho real da sede.
  const base = barra(realpathSync.native(mkdtempSync(join(tmpdir(), "codex travado "))));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const sede = `${base}/sede`, raiz = `${base}/Agent Studio`, falso = `${base}/npm falso`;
  cpSync(join(REPO, "scripts"), `${sede}/scripts`, { recursive: true });
  const m = MANIFESTO();
  m.caminhos = { sede, ambientes: raiz };
  writeFileSync(`${sede}/manifesto.json`, JSON.stringify(m));
  for (const pasta of [PASTA, ...SO_CLAUDE]) {
    mkdirSync(`${raiz}/${AMBIENTE}/${pasta}`, { recursive: true });
  }
  if (semPasta) rmSync(`${raiz}/${AMBIENTE}/${semPasta}`, { recursive: true });
  if (arquivoNoLugar) {
    rmSync(`${raiz}/${AMBIENTE}/${arquivoNoLugar}`, { recursive: true });
    writeFileSync(`${raiz}/${AMBIENTE}/${arquivoNoLugar}`, "arquivo no lugar da pasta");
  }
  mkdirSync(`${sede}/estado/tmp`, { recursive: true });
  const bin = `${falso}/node_modules/@openai/codex/bin`;
  mkdirSync(bin, { recursive: true });
  writeFileSync(`${falso}/codex.cmd`, "");
  writeFileSync(`${falso}/node_modules/@openai/codex/package.json`, JSON.stringify({ type: "module", version: versao }));
  writeFileSync(`${bin}/codex.js`, [
    'import { spawn } from "node:child_process";',
    'const filho = spawn(process.execPath, [process.env.NATIVO, ...process.argv.slice(2)], { stdio: "inherit" });',
    'process.exit(await new Promise((ok) => filho.on("exit", (c) => ok(c ?? 1))));',
  ].join("\n"));
  writeFileSync(`${base}/nativo.mjs`, [
    'import { readFileSync, writeFileSync } from "node:fs";',
    'const { TEMP, TMP, TMPDIR } = process.env;',
    'const origem = Object.entries(process.env).filter(([, v]) => v.includes("temp-origem")).map(([k]) => k);',
    'writeFileSync(process.env.SAIDA, JSON.stringify({ args: process.argv.slice(2), entrada: readFileSync(0, "utf8"), pid: process.pid, temporarias: [TEMP, TMP, TMPDIR], origem }));',
    'console.log("fala do codex");',
    "if (process.env.DORMIR) setInterval(() => {}, 1000); else process.exitCode = 7;",
  ].join("\n"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([chave]) => !/^path$/i.test(chave)));
  Object.assign(env, {
    PATH: [falso, dirname(process.execPath)].join(delimiter), FALSO: falso,
    NATIVO: `${base}/nativo.mjs`, SAIDA: `${base}/recebido.json`,
  });
  const bash = (roteiro, extra = {}) => spawnSync(BASH, ["-c", roteiro], { encoding: "utf8", input: "não pode chegar ao codex", env: { ...env, ...extra }, timeout: 60000 });
  return { base, sede, raiz, bash, recebido: () => JSON.parse(readFileSync(`${base}/recebido.json`, "utf8")) };
}

const CARIMBO = "20300101-000000";
const naBancada = (linha, sede) => linha.replaceAll(SEDE_PADRAO, sede).replaceAll("<AAAAMMDD-HHMMSS>", CARIMBO);
// O command -v impede que um codex de verdade seja achado antes do falso.
const SO_O_FALSO = 'd=$(cd "$FALSO" && pwd) && export PATH="$d:$PATH" && [ "$(command -v codex.cmd)" = "$d/codex.cmd" ] || exit 99\n';

test("a linha gerada entrega os argumentos inteiros ao codex, com log, PID, entrada fechada e código de saída", (t) => {
  const b = bancada(t);
  const tmp = `${b.sede}/estado/tmp/${ID}-${CARIMBO}`;
  const r = b.bash(`${SO_O_FALSO}${naBancada(linhaGerada().linha, b.sede)}\nwait $!`);
  assert.equal(r.status, 7, r.stderr);
  const { args, entrada } = b.recebido();
  assert.deepEqual(args, esperados(`${b.raiz}/${AMBIENTE}`, `${tmp}.txt`, `${tmp}-resposta.txt`));
  assert.equal(entrada, "");
  assert.match(readFileSync(`${tmp}-codex.log`, "utf8"), /fala do codex/);
  assert.match(readFileSync(`${tmp}.pid`, "utf8"), /^\d+\s*$/);
});

test("a linha gerada, com uma pasta negada faltando, não chama o codex e diz qual no log", (t) => {
  const b = bancada(t, { semPasta: SO_CLAUDE[0] });
  const r = b.bash(`${SO_O_FALSO}${naBancada(linhaGerada().linha, b.sede)}\nwait $!`);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(existsSync(`${b.base}/recebido.json`), false);
  assert.match(readFileSync(`${b.sede}/estado/tmp/${ID}-${CARIMBO}-codex.log`, "utf8"), /Newsroom\/boletim\/fontes/);
});

test("a linha gerada, com um arquivo no lugar de uma pasta negada, não chama o codex", (t) => {
  const b = bancada(t, { arquivoNoLugar: SO_CLAUDE[0] });
  const r = b.bash(`${SO_O_FALSO}${naBancada(linhaGerada().linha, b.sede)}\nwait $!`);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(existsSync(`${b.base}/recebido.json`), false);
  assert.match(readFileSync(`${b.sede}/estado/tmp/${ID}-${CARIMBO}-codex.log`, "utf8"), /pasta negada não existe: \S.*boletim\/fontes/);
});

// Chamado por uma junção, o script não pode sair 0 sem fazer nada.
test("chamado por uma junção para a pasta scripts, o codex é chamado", (t) => {
  const b = bancada(t);
  symlinkSync(`${b.sede}/scripts`, `${b.base}/atalho`, "junction");
  const r = b.bash(`${SO_O_FALSO}node '${b.base}/atalho/codex-travado.mjs' ${ID} p r`);
  assert.equal(r.status, 7, r.stderr);
  assert.equal(b.recebido().args.at(-2), "r");
});

test("conferirVersao: só 0.166.0 ou maior; versão ilegível também é recusada", (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "versao-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true }));
  const arquivo = join(pasta, "package.json");
  const conferir = (texto) => { writeFileSync(arquivo, texto); conferirVersao(arquivo); };
  for (const version of ["0.166.0", "0.166.1", "0.167.0", "0.1000.0", "1.0.0"]) conferir(JSON.stringify({ version }));
  for (const version of ["0.165.9", "0.99.0", "0.16.60", "0.166.0-alpha.1", "0.166", "v0.166.0", "", 1, null]) {
    assert.throws(() => conferir(JSON.stringify({ version })), /0\.166\.0 ou maior/, String(version));
  }
  for (const texto of ["{}", "null", "não é json"]) assert.throws(() => conferir(texto), /0\.166\.0 ou maior/, texto);
  assert.throws(() => conferirVersao(join(pasta, "nao-existe.json")), /0\.166\.0 ou maior/);
});

test("a linha gerada, com codex antigo no PATH, não o chama e diz a versão no log", (t) => {
  const b = bancada(t, { versao: "0.165.0" });
  const r = b.bash(`${SO_O_FALSO}${naBancada(linhaGerada().linha, b.sede)}\nwait $!`);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(existsSync(`${b.base}/recebido.json`), false);
  assert.match(readFileSync(`${b.sede}/estado/tmp/${ID}-${CARIMBO}-codex.log`, "utf8"), /0\.165\.0/);
});

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const espera = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

test("kill do PID gravado encerra também o processo do codex", (t) => {
  const b = bancada(t);
  const tmp = `${b.sede}/estado/tmp/${ID}-${CARIMBO}`;
  const r = b.bash(`${SO_O_FALSO}${naBancada(linhaGerada().linha, b.sede)}`, { DORMIR: "1" });
  assert.equal(r.status, 0, r.stderr);
  for (let i = 0; i < 200 && !existsSync(`${b.base}/recebido.json`); i += 1) espera(100);
  const { pid } = b.recebido();
  t.after(() => { if (vivo(pid)) process.kill(pid); });
  assert.ok(vivo(pid), "controle: o processo do codex está de pé");
  // Em outra chamada do Bash, como o papel faz: espera, com o PID, e encerra.
  const fim = b.bash(`p=$(cat '${tmp}.pid') && kill -0 $p && kill $p`);
  assert.equal(fim.status, 0, fim.stderr);
  for (let i = 0; i < 100 && vivo(pid); i += 1) espera(100);
  assert.equal(vivo(pid), false, "o processo filho sobrou");
});

// ---------------------------------------------------------------------------- a pasta temporária do Codex

const HORA = 60 * 60 * 1000;
const datar = (caminho, horas) => { const d = new Date(Date.now() - horas * HORA); utimesSync(caminho, d, d); };
function arquivo(caminho, horas) {
  mkdirSync(dirname(caminho), { recursive: true });
  writeFileSync(caminho, "x");
  datar(caminho, horas);
}
function juncao(alvo, caminho, horas) {
  symlinkSync(alvo, caminho, "junction");
  const d = new Date(Date.now() - horas * HORA);
  lutimesSync(caminho, d, d);
}
function temporaria(t) {
  const pasta = mkdtempSync(join(tmpdir(), "codex-temp-"));
  t.after(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return pasta;
}

test("a linha gerada aponta TEMP, TMP e TMPDIR para a pasta do papel e tira dela só o que é antigo", (t) => {
  const b = bancada(t);
  const pasta = `${b.sede}/estado/tmp/codex-temp/${ID}`;
  const fora = `${b.base}/fora`;
  arquivo(`${pasta}/antigo.txt`, 48);
  arquivo(`${pasta}/recente.txt`, 1);
  arquivo(`${fora}/alheio.txt`, 48);
  juncao(fora, `${pasta}/atalho`, 48);
  const origem = `${b.base}/temp-origem`;
  mkdirSync(origem);
  const r = b.bash(`${SO_O_FALSO}${naBancada(linhaGerada().linha, b.sede)}\nwait $!`, { TEMP: origem, TMP: origem, TMPDIR: origem });
  assert.equal(r.status, 7, r.stderr);
  const recebido = b.recebido();
  assert.deepEqual(recebido.temporarias, Array(3).fill(resolve(pasta)), "as três, com o caminho do Windows");
  assert.deepEqual(recebido.origem, [], "a %TEMP% de origem não vai no ambiente");
  assert.doesNotMatch(JSON.stringify(recebido.args), /temp-origem/);
  assert.ok(recebido.args.some((a) => a.includes('":tmpdir"="write"')));
  assert.equal(existsSync(`${pasta}/antigo.txt`), false);
  assert.equal(existsSync(`${pasta}/recente.txt`), true);
  assert.equal(existsSync(`${pasta}/atalho`), false);
  assert.equal(existsSync(`${fora}/alheio.txt`), true, "o link não é seguido");
});

test("a linha gerada cria a pasta temporária do papel quando ela não existe", (t) => {
  const b = bancada(t);
  const r = b.bash(`${SO_O_FALSO}${naBancada(linhaGerada().linha, b.sede)}\nwait $!`);
  assert.equal(r.status, 7, r.stderr);
  assert.ok(existsSync(`${b.sede}/estado/tmp/codex-temp/${ID}`));
});

test("pasta temporária que é arquivo ou link, ou que não se cria: o codex não é chamado", (t) => {
  for (const [rotulo, preparar] of [
    ["arquivo no lugar da pasta do papel", (raiz) => arquivo(`${raiz}/codex-temp/${ID}`, 0)],
    ["arquivo no lugar de codex-temp", (raiz) => arquivo(`${raiz}/codex-temp`, 0)],
    ["junção no lugar da pasta do papel", (raiz, fora) => { mkdirSync(`${raiz}/codex-temp`); juncao(fora, `${raiz}/codex-temp/${ID}`, 48); }],
    ["junção no lugar de codex-temp", (raiz, fora) => juncao(fora, `${raiz}/codex-temp`, 48)],
  ]) {
    const b = bancada(t);
    const fora = `${b.base}/fora`;
    arquivo(`${fora}/alheio.txt`, 48);
    arquivo(`${fora}/${ID}/alheio.txt`, 48);
    preparar(`${b.sede}/estado/tmp`, fora);
    const r = b.bash(`${SO_O_FALSO}${naBancada(linhaGerada().linha, b.sede)}\nwait $!`);
    assert.equal(r.status, 1, rotulo);
    assert.equal(existsSync(`${b.base}/recebido.json`), false, rotulo);
    assert.match(readFileSync(`${b.sede}/estado/tmp/${ID}-${CARIMBO}-codex.log`, "utf8"), /pasta temporária.*codex-temp.*não foi chamado/, rotulo);
    assert.ok(existsSync(`${fora}/alheio.txt`) && existsSync(`${fora}/${ID}/alheio.txt`), `${rotulo}: nada fora foi apagado`);
  }
});

test("limparTemporaria: só o que tem mais de 24 h, em qualquer nível, sem seguir link", (t) => {
  const base = temporaria(t);
  const pasta = join(base, "papel"), fora = join(base, "fora");
  arquivo(join(fora, "alheio.txt"), 48);
  arquivo(join(pasta, "de-25h"), 25);
  arquivo(join(pasta, "de-23h"), 23);
  arquivo(join(pasta, "nova", "velho"), 48);
  arquivo(join(pasta, "nova", "novo"), 0);
  arquivo(join(pasta, "velha-com-novo", "novo"), 0);
  arquivo(join(pasta, "velha-so-velho", "fundo", "velho"), 48);
  mkdirSync(join(pasta, "vazia-velha"));
  mkdirSync(join(pasta, "vazia-nova"));
  juncao(fora, join(pasta, "atalho-velho"), 48);
  juncao(fora, join(pasta, "atalho-novo"), 0);
  juncao(fora, join(pasta, "velha-so-velho", "fundo", "atalho"), 48);
  for (const rel of ["velha-com-novo", "velha-so-velho/fundo", "velha-so-velho", "vazia-velha"]) datar(join(pasta, rel), 48);
  limparTemporaria(pasta);
  const fica = (rel) => existsSync(join(pasta, rel));
  for (const rel of ["de-23h", "nova/novo", "velha-com-novo/novo", "vazia-nova", "atalho-novo/alheio.txt"]) assert.ok(fica(rel), rel);
  for (const rel of ["de-25h", "nova/velho", "velha-so-velho", "vazia-velha", "atalho-velho"]) assert.ok(!fica(rel), rel);
  assert.ok(existsSync(join(fora, "alheio.txt")), "o alvo dos links fica");
  assert.ok(existsSync(pasta), "a pasta do papel fica");
});

// Só no Windows: a pasta em uso como diretório atual de um processo não sai. O processo morre no finally, antes da limpeza
// do teste: um gancho t.after que falhe (pasta presa) impediria o seguinte.
test("limparTemporaria: falha ao apagar não lança nem impede o resto", { skip: process.platform !== "win32" && "a pasta em uso só não sai no Windows" }, async (t) => {
  const base = temporaria(t);
  const presa = join(base, "a-presa");
  mkdirSync(presa);
  arquivo(join(base, "z-velho"), 48);
  const dono = spawn(process.execPath, ["-e", "console.log('ok'); setInterval(() => {}, 1000)"], { cwd: presa, stdio: ["ignore", "pipe", "ignore"] });
  const fim = new Promise((ok) => dono.once("exit", ok));
  try {
    await new Promise((ok) => dono.stdout.once("data", ok));
    datar(presa, 48);
    assert.throws(() => rmSync(presa, { recursive: true }), "controle: a pasta está presa");
    assert.doesNotThrow(() => limparTemporaria(base));
    assert.ok(existsSync(presa));
    assert.equal(existsSync(join(base, "z-velho")), false);
  } finally {
    dono.kill();
    await fim;
  }
});
