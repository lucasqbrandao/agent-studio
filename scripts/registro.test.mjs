import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { anotar, linhaCsv, conferir } from "./registro.mjs";

const script = fileURLToPath(new URL("./registro.mjs", import.meta.url));
const raiz = () => mkdtempSync(join(tmpdir(), "reg-"));
// Sede falsa: <tmp>/scripts/registro.mjs, para o CLI resolver a raiz pelo próprio caminho.
function sedeFalsa() {
  const r = raiz();
  mkdirSync(join(r, "scripts"));
  copyFileSync(script, join(r, "scripts", "registro.mjs"));
  // Os módulos que registro.mjs importa; nenhum tem efeito no import.
  for (const m of ["papeis-ambiente.mjs", "principal.mjs"]) copyFileSync(fileURLToPath(new URL(`./${m}`, import.meta.url)), join(r, "scripts", m));
  return { r, bin: join(r, "scripts", "registro.mjs") };
}
const base = { papel: "dev", ia: "claude", modelo: "opus", esforco: "alto", resultado: "ok", custo: "desconhecido", chamador: "lider-tecnico", sessao: "s1" };
const agora = new Date(2027, 1, 10, 9, 5, 7);
const CAB = "data,papel,ia,modelo,esforco,resultado,custo,chamador,sessao\n";

test("cria o arquivo do mês com cabeçalho", () => {
  const r = raiz();
  const { arquivo } = anotar(base, r, agora);
  assert.equal(arquivo, join(r, "registro", "delegacoes", "2027-02.csv"));
  const linhas = readFileSync(arquivo, "utf8").split("\n");
  assert.equal(linhas[0] + "\n", CAB);
  assert.match(linhas[1], /^2027-02-10T09:05:07[+-]\d\d:\d\d,dev,claude,opus,alto,ok,desconhecido,lider-tecnico,s1$/);
  assert.equal(linhas[2], "");
});

test("acrescenta sem duplicar o cabeçalho, sem BOM e só com \\n", () => {
  const r = raiz();
  anotar(base, r, agora);
  const { arquivo } = anotar({ ...base, papel: "qa" }, r, agora);
  const txt = readFileSync(arquivo, "utf8");
  assert.equal(txt.split("data,papel").length - 1, 1);
  assert.equal(txt.split("\n").length, 4);
  assert.ok(!txt.includes("\r"));
  assert.notEqual(txt.charCodeAt(0), 0xfeff);
});

test("recusa resultado fora da lista e não escreve nada", () => {
  const r = raiz();
  assert.throws(() => anotar({ ...base, resultado: "talvez" }, r, agora), /resultado/);
  assert.equal(existsSync(join(r, "registro")), false);
});

test("campo obrigatório ausente ou vazio é recusado", () => {
  const r = raiz();
  for (const k of ["papel", "ia", "modelo", "resultado", "custo", "chamador", "sessao"]) {
    const o = { ...base }; delete o[k];
    assert.throws(() => anotar(o, r, agora), new RegExp(k));
    assert.throws(() => anotar({ ...base, [k]: "" }, r, agora), new RegExp(k));
  }
  assert.equal(existsSync(join(r, "registro")), false);
});

test("esforço vazio ou '-' vira campo vazio", () => {
  const r = raiz();
  anotar({ ...base, esforco: "-" }, r, agora);
  const { arquivo } = anotar({ ...base, esforco: undefined }, r, agora);
  const l = readFileSync(arquivo, "utf8").split("\n");
  assert.match(l[1], /,opus,,ok,/);
  assert.match(l[2], /,opus,,ok,/);
});

test("escapa vírgula, aspas e quebra de linha", () => {
  assert.equal(linhaCsv(["a,b", 'diz "oi"', "x\ny", "ok"]), '"a,b","diz ""oi""","x\ny",ok\n');
  const r = raiz();
  const { arquivo } = anotar({ ...base, custo: 'US$ 1,20 "estimado"' }, r, agora);
  assert.ok(readFileSync(arquivo, "utf8").endsWith(',"US$ 1,20 ""estimado""",lider-tecnico,s1\n'));
});

test("meses diferentes vão para arquivos diferentes, cada um com cabeçalho", () => {
  const r = raiz();
  anotar(base, r, agora);
  anotar(base, r, new Date(2027, 2, 2, 3, 4, 5));
  assert.deepEqual(readdirSync(join(r, "registro", "delegacoes")).sort(), ["2027-02.csv", "2027-03.csv"]);
  assert.ok(readFileSync(join(r, "registro", "delegacoes", "2027-03.csv"), "utf8").startsWith(CAB));
});

test("duas chamadas paralelas não duplicam o cabeçalho nem perdem linhas", async () => {
  const { r, bin } = sedeFalsa();
  const rodar = (p) => new Promise((ok) => {
    const c = spawn(process.execPath, [bin, "anotar", "--papel", p, "--ia", "claude", "--modelo", "m", "--esforco", "alto", "--resultado", "ok", "--custo", "desconhecido", "--chamador", "gestor", "--sessao", "s1"], { cwd: tmpdir() });
    let err = "";
    c.stderr.on("data", (d) => (err += d));
    c.on("close", (status) => ok({ status, err }));
  });
  const rs = await Promise.all(["a", "b", "c", "d", "e", "f"].map(rodar));
  rs.forEach((x) => assert.equal(x.status, 0, x.err));
  const arqs = readdirSync(join(r, "registro", "delegacoes"));
  assert.equal(arqs.length, 1);
  const txt = readFileSync(join(r, "registro", "delegacoes", arqs[0]), "utf8");
  assert.equal(txt.split("data,papel").length - 1, 1);
  assert.equal(txt.trim().split("\n").length, 7);
});

test("CLI: grava na sede do script, não no cwd; flag ausente → exit 2 sem escrever", () => {
  const { r, bin } = sedeFalsa();
  const cwd = raiz();
  const ok = spawnSync(process.execPath, [bin, "anotar", "--papel", "qa", "--ia", "copilot", "--modelo", "m", "--esforco", "-", "--resultado", "reserva", "--custo", "motivo=429-credito", "--chamador", "gestor", "--sessao", "s1"], { encoding: "utf8", cwd });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(existsSync(join(cwd, "registro")), false);
  assert.equal(readdirSync(join(r, "registro", "delegacoes")).length, 1);
  const { r: r2, bin: bin2 } = sedeFalsa();
  const x = spawnSync(process.execPath, [bin2, "anotar", "--papel", "qa"], { encoding: "utf8", cwd });
  assert.equal(x.status, 2);
  assert.match(x.stderr, /ia/);
  assert.equal(existsSync(join(r2, "registro")), false);
});

test("CLI: resultado inválido e subcomando desconhecido → exit 2", () => {
  const { r, bin } = sedeFalsa();
  const a = spawnSync(process.execPath, [bin, "anotar", "--papel", "qa", "--ia", "x", "--modelo", "m", "--resultado", "zzz", "--custo", "c"], { encoding: "utf8" });
  assert.equal(a.status, 2);
  assert.equal(spawnSync(process.execPath, [bin, "outra"], { encoding: "utf8" }).status, 2);
  assert.equal(existsSync(join(r, "registro")), false);
});

test("flag desconhecida é recusada pelo nome, sem escrever", () => {
  const r = raiz();
  assert.throws(() => anotar({ ...base, esforso: "alto" }, r, agora), /esforso/);
  assert.equal(existsSync(join(r, "registro")), false);
  const { r: r2, bin } = sedeFalsa();
  const x = spawnSync(process.execPath, [bin, "anotar", "--papel", "qa", "--ia", "x", "--modelo", "m", "--esforso", "alto", "--resultado", "ok", "--custo", "c"], { encoding: "utf8" });
  assert.equal(x.status, 2);
  assert.match(x.stderr, /esforso/);
  assert.equal(existsSync(join(r2, "registro")), false);
});

test("grava os valores aparados, os mesmos que validou", () => {
  const r = raiz();
  const { arquivo } = anotar({ ...base, papel: "  qa ", resultado: " ok ", esforco: " alto " }, r, agora);
  assert.match(readFileSync(arquivo, "utf8").split("\n")[1], /,qa,claude,opus,alto,ok,desconhecido,lider-tecnico,s1$/);
});

test("guarda contra fórmula: = + - @ ganham apóstrofo; '-' de esforço continua vazio", () => {
  const r = raiz();
  const { arquivo } = anotar({ ...base, papel: "=1+1", ia: "+x", modelo: "-y", esforco: "-", custo: "@soma" }, r, agora);
  assert.match(readFileSync(arquivo, "utf8").split("\n")[1], /,'=1\+1,'\+x,'-y,,ok,'@soma,lider-tecnico,s1$/);
  const { arquivo: a2 } = anotar({ ...base, esforco: "-1" }, r, agora);
  assert.match(readFileSync(a2, "utf8").split("\n")[2], /,opus,'-1,ok,/);
});

test("primeira chamada concorrente: a primeira linha é sempre o cabeçalho, uma vez só", async () => {
  for (let rodada = 0; rodada < 3; rodada++) {
    const { r, bin } = sedeFalsa();
    const rodar = (p) => new Promise((ok) => {
      const c = spawn(process.execPath, [bin, "anotar", "--papel", p, "--ia", "c", "--modelo", "m", "--resultado", "ok", "--custo", "d", "--chamador", "gestor", "--sessao", "s1"], { cwd: tmpdir() });
      c.on("close", (s) => ok(s));
    });
    const ss = await Promise.all(["a", "b", "c", "d", "e", "f", "g", "h"].map(rodar));
    ss.forEach((s) => assert.equal(s, 0));
    const dir = join(r, "registro", "delegacoes");
    const arqs = readdirSync(dir);
    assert.equal(arqs.length, 1, `sobrou temporário: ${arqs}`);
    const l = readFileSync(join(dir, arqs[0]), "utf8").trim().split("\n");
    assert.equal(l[0] + "\n", CAB);
    assert.equal(l.length, 9);
  }
});

const M = { papeis: [
  { id: "maestro" }, { id: "diretor", reports_to: "maestro" }, { id: "lider-tecnico", reports_to: "diretor" },
  { id: "dev", reports_to: "lider-tecnico" },
] };
test("conferir: aponta só a linha fora do degrau", () => {
  const r = raiz();
  anotar(base, r, agora); // dev chamado pelo líder técnico: ok
  anotar({ ...base, papel: "dev", chamador: "diretor" }, r, agora); // pulou o líder técnico
  anotar({ ...base, papel: "diretor", chamador: "maestro" }, r, agora);
  const fora = conferir(join(r, "registro", "delegacoes", "2027-02.csv"), M);
  assert.equal(fora.length, 1);
  assert.match(fora[0], /dev chamado por diretor; o degrau de cima é lider-tecnico/);
});
test("conferir: linha sem chamador conta como não provada, nunca como ok", () => {
  const r = raiz();
  const dir = join(r, "registro", "delegacoes");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "2027-02.csv"), CAB + "2027-02-01T10:00:00-03:00,dev,claude,opus,alto,ok,desconhecido,,\n");
  const fora = conferir(join(dir, "2027-02.csv"), M);
  assert.equal(fora.length, 1);
  assert.match(fora[0], /sem chamador/);
});

// Membro de equipe de ambiente. Ids se repetem entre ambientes, então a linha guarda o par ambiente/id (papel e chamador
// da equipe); o maestro e os papéis globais ficam sem prefixo.
const MA = {
  papeis: [{ id: "maestro" }, { id: "diretor", reports_to: "maestro" }, { id: "divulgacao", reports_to: "produto" }, { id: "produto", reports_to: "maestro" }],
  ambientes: [
    { id: "comercial", equipe: [
      { id: "lider-catalogo", reports_to: "maestro" }, { id: "programador-vitrine", reports_to: "lider-catalogo" },
      { id: "lider-atendimento", reports_to: "maestro" },
      { id: "revisor-tecnico", reports_to: "maestro", chamado_por: ["lider-catalogo", "lider-atendimento"] },
    ] },
    { id: "oficina", equipe: [{ id: "lider-oficina", reports_to: "maestro" }, { id: "revisor-tecnico", reports_to: "maestro", chamado_por: ["lider-oficina"] }] },
  ],
};
const linhas = (r) => readFileSync(join(r, "registro", "delegacoes", "2027-02.csv"), "utf8").split("\n").filter(Boolean);
test("anotar --ambiente: membro e chamador da equipe gravados como ambiente/id; maestro fica como está", () => {
  const r = raiz();
  anotar({ ...base, papel: "revisor-tecnico", chamador: "lider-catalogo", ambiente: "comercial" }, r, agora, { manifesto: MA });
  anotar({ ...base, papel: "lider-catalogo", chamador: "maestro", ambiente: "comercial" }, r, agora, { manifesto: MA });
  const [, a, b] = linhas(r);
  assert.match(a, /,comercial\/revisor-tecnico,claude,.*,comercial\/lider-catalogo,s1$/);
  assert.match(b, /,comercial\/lider-catalogo,claude,.*,maestro,s1$/);
});
test("anotar --ambiente: ambiente inexistente, papel ou chamador fora do ambiente são recusados sem escrever", () => {
  const r = raiz();
  assert.throws(() => anotar({ ...base, papel: "lider-catalogo", chamador: "maestro", ambiente: "nada" }, r, agora, { manifesto: MA }),
    /ambiente desconhecido: nada/);
  assert.throws(() => anotar({ ...base, papel: "diretor", chamador: "maestro", ambiente: "comercial" }, r, agora, { manifesto: MA }),
    /papel diretor não é do ambiente comercial/);
  assert.throws(() => anotar({ ...base, papel: "revisor-tecnico", chamador: "lider-oficina", ambiente: "comercial" }, r, agora, { manifesto: MA }),
    /chamador lider-oficina não é do ambiente comercial/);
  assert.throws(() => anotar({ ...base, papel: "lider-catalogo", ambiente: "" }, r, agora, { manifesto: MA }), /falta --ambiente|informe --ambiente/);
  assert.equal(existsSync(join(r, "registro")), false);
});
test("anotar sem --ambiente: ambiente/id escrito à mão é recusado", () => {
  const r = raiz();
  assert.throws(() => anotar({ ...base, papel: "comercial/lider-catalogo", chamador: "maestro" }, r, agora), /use --ambiente/);
  assert.throws(() => anotar({ ...base, chamador: "comercial/lider-catalogo" }, r, agora), /use --ambiente/);
  assert.equal(existsSync(join(r, "registro")), false);
});
test("conferir: membro da equipe só no degrau do próprio ambiente; revisor aceita os líderes que o chamam", () => {
  const r = raiz();
  const ok = (papel, chamador, ambiente) => anotar({ ...base, papel, chamador, ambiente }, r, agora, { manifesto: MA });
  ok("lider-catalogo", "maestro", "comercial");
  ok("programador-vitrine", "lider-catalogo", "comercial");
  ok("revisor-tecnico", "lider-atendimento", "comercial");
  ok("revisor-tecnico", "lider-oficina", "oficina");
  ok("programador-vitrine", "lider-atendimento", "comercial"); // fora: o líder dele é o de catálogo
  ok("programador-vitrine", "maestro", "comercial"); // fora: pulou o líder
  const dir = join(r, "registro", "delegacoes");
  writeFileSync(join(dir, "2027-02.csv"), readFileSync(join(dir, "2027-02.csv"), "utf8")
    + "2027-02-10T09:05:07-03:00,nada/x,claude,opus,alto,ok,c,maestro,s1\n"
    + "2027-02-10T09:05:07-03:00,comercial/fantasma,claude,opus,alto,ok,c,maestro,s1\n");
  const fora = conferir(join(dir, "2027-02.csv"), MA);
  assert.equal(fora.length, 4, fora.join("\n"));
  assert.match(fora[0], /comercial\/programador-vitrine chamado por comercial\/lider-atendimento; o degrau de cima é comercial\/lider-catalogo/);
  assert.match(fora[1], /comercial\/programador-vitrine chamado por maestro; o degrau de cima é comercial\/lider-catalogo/);
  assert.match(fora[2], /nada\/x: ambiente desconhecido: nada/);
  assert.match(fora[3], /comercial\/fantasma: papel fantasma não é do ambiente comercial/);
});
test("CLI anotar --ambiente: lê o manifesto da sede do script e grava ambiente/id", () => {
  const { r, bin } = sedeFalsa();
  writeFileSync(join(r, "manifesto.json"), JSON.stringify(MA));
  const args = ["anotar", "--papel", "programador-vitrine", "--ia", "codex", "--modelo", "m", "--esforco", "high", "--resultado", "ok",
    "--custo", "cota=desconhecida", "--chamador", "lider-catalogo", "--sessao", "s1"];
  const ok = spawnSync(process.execPath, [bin, ...args, "--ambiente", "comercial"], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  const [arq] = readdirSync(join(r, "registro", "delegacoes"));
  assert.match(readFileSync(join(r, "registro", "delegacoes", arq), "utf8"), /,comercial\/programador-vitrine,codex,.*,comercial\/lider-catalogo,s1\n$/);
  const ruim = spawnSync(process.execPath, [bin, ...args, "--ambiente", "nada"], { encoding: "utf8" });
  assert.equal(ruim.status, 2);
  assert.match(ruim.stderr, /ambiente desconhecido: nada/);
  const conf = spawnSync(process.execPath, [bin, "conferir", arq.slice(0, 7)], { encoding: "utf8" });
  assert.equal(conf.status, 0, conf.stdout + conf.stderr);
  assert.match(conf.stdout, /todas as linhas no degrau/);
});

// Sem --ambiente, um id que só existe numa equipe é recusado com a dica, como no portão; quebra de linha e caractere de
// controle em qualquer flag forjariam linhas do CSV; ambiente/id com barra a mais não passa no conferir.
test("anotar sem --ambiente: id que só existe em equipe é recusado com a dica do --ambiente, sem escrever", () => {
  const r = raiz();
  assert.throws(() => anotar({ ...base, papel: "programador-vitrine", chamador: "lider-catalogo" }, r, agora, { manifesto: MA }),
    /papel desconhecido: programador-vitrine.*--ambiente comercial/);
  assert.throws(() => anotar({ ...base, papel: "revisor-tecnico", chamador: "maestro" }, r, agora, { manifesto: MA }),
    /--ambiente comercial, oficina/);
  anotar({ ...base, papel: "diretor", chamador: "maestro" }, r, agora, { manifesto: MA });
  assert.equal(linhas(r).length, 2);
});
test("anotar: quebra de linha ou caractere de controle em qualquer flag é recusado, sem escrever", () => {
  const r = raiz();
  for (const k of ["papel", "ia", "modelo", "esforco", "custo", "chamador", "sessao"]) {
    for (const ruim of ["a\nb", "a\rb", "a\u0000b", "a\u001bb", "a\u2028b"]) {
      assert.throws(() => anotar({ ...base, [k]: ruim }, r, agora), /caractere de controle/, `${k} ${JSON.stringify(ruim)}`);
    }
  }
  assert.throws(() => anotar({ ...base, papel: "lider-catalogo", chamador: "maestro", ambiente: "come\nrcial" }, r, agora, { manifesto: MA }),
    /caractere de controle/);
  assert.equal(existsSync(join(r, "registro")), false);
});
test("conferir: ambiente/id com barra a mais é fora do degrau", () => {
  const r = raiz();
  const dir = join(r, "registro", "delegacoes");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "2027-02.csv"), CAB + "2027-02-01T10:00:00-03:00,comercial/revisor-tecnico/x,claude,opus,alto,ok,c,maestro,s1\n");
  const fora = conferir(join(dir, "2027-02.csv"), MA);
  assert.equal(fora.length, 1);
  assert.match(fora[0], /comercial\/revisor-tecnico\/x: formato ambiente\/id inválido/);
});

// Os papéis retirados ficam em papeis_retirados só para o histórico; não se anota nada novo neles.
test("papeis_retirados: o conferir reconhece o degrau do histórico e o anotar recusa o papel", () => {
  const real = JSON.parse(readFileSync(new URL("../manifesto.json", import.meta.url), "utf8"));
  const r = raiz();
  const dir = join(r, "registro", "delegacoes");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "2027-02.csv"), CAB + "2027-02-01T10:00:00-03:00,diagramador,claude,m,high,ok,c,editor-de-impressos,s1\n"
    + "2027-02-01T10:00:00-03:00,diagramador,claude,m,high,ok,c,maestro,s1\n");
  const fora = conferir(join(dir, "2027-02.csv"), real);
  assert.equal(fora.length, 1, fora.join("\n"));
  assert.match(fora[0], /diagramador chamado por maestro; o degrau de cima é editor-de-impressos/);
  assert.throws(() => anotar({ ...base, papel: "diagramador", chamador: "editor-de-impressos" }, r, agora, { manifesto: real }), /papel desconhecido: diagramador/);
});

// custo diz por que falhou e quanto da cota a chamada externa gastou.
const lidas = (r) => readFileSync(join(r, "registro", "delegacoes", "2027-02.csv"), "utf8").split("\n").filter(Boolean).slice(1);
test("anotar: falhou, reserva e parado exigem motivo= em custo", () => {
  const r = raiz();
  for (const resultado of ["falhou", "reserva", "parado"]) {
    for (const custo of ["desconhecido", "39526 tokens", "motivo=", "motivo= ; 3 tokens", "semmotivo=429"]) {
      assert.throws(() => anotar({ ...base, resultado, custo }, r, agora), /motivo=/, `${resultado} ${custo}`);
    }
  }
  assert.equal(existsSync(join(r, "registro")), false);
  for (const resultado of ["falhou", "reserva", "parado"]) anotar({ ...base, resultado, custo: "39526 tokens; motivo=429-credito" }, r, agora);
  assert.equal(lidas(r).length, 3);
});
test("anotar: antigravity e codex exigem cota= em qualquer resultado", () => {
  const r = raiz();
  for (const ia of ["antigravity", "codex"]) {
    for (const custo of ["desconhecido", "cota=12", "cota=", "cota=12>", "cota=12,34>15", "cota=101>100", "cota=12>100,5", "cota=1>2x"]) {
      assert.throws(() => anotar({ ...base, ia, custo }, r, agora), /cota=/, `${ia} ${custo}`);
    }
    assert.throws(() => anotar({ ...base, ia, resultado: "falhou", custo: "motivo=429" }, r, agora), /cota=/);
    assert.throws(() => anotar({ ...base, ia, resultado: "falhou", custo: "cota=desconhecida" }, r, agora), /motivo=/);
  }
  assert.equal(existsSync(join(r, "registro")), false);
  for (const ia of ["antigravity", "codex"]) {
    for (const custo of ["cota=12,3>15,1", "cota=99>100; 3 tokens", "cota=desconhecida", "cota=0.5>1.5 motivo=ok"]) {
      anotar({ ...base, ia, custo }, r, agora);
    }
  }
  assert.equal(lidas(r).length, 8);
});
test("anotar: copilot e claude com ok e custo desconhecido gravam como antes", () => {
  const r = raiz();
  for (const ia of ["copilot", "claude"]) anotar({ ...base, ia }, r, agora);
  assert.equal(lidas(r).length, 2);
});

test("conferir: linha sem motivo= nem cota= continua legível ao lado das novas", () => {
  const r = raiz();
  const dir = join(r, "registro", "delegacoes");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "2027-02.csv"), CAB + "2027-02-01T10:00:00-03:00,dev,codex,m,high,falhou,desconhecido,lider-tecnico,s1\n");
  anotar({ ...base, ia: "codex", resultado: "falhou", custo: "motivo=429; cota=99>100" }, r, agora);
  assert.equal(lidas(r).length, 2);
  assert.deepEqual(conferir(join(dir, "2027-02.csv"), M), []);
});

// A grafia da IA não contorna a cota; a mensagem ensina tudo de uma vez.
test("anotar: a exigência de cota não depende da grafia da IA, e o valor gravado não muda", () => {
  const r = raiz();
  const grafias = ["Antigravity", "agy", "gemini", "Gemini", "Codex", "codex ", "CODEX"];
  for (const ia of grafias) assert.throws(() => anotar({ ...base, ia }, r, agora), /cota=/, JSON.stringify(ia));
  assert.equal(existsSync(join(r, "registro")), false);
  for (const ia of grafias) anotar({ ...base, ia, custo: "cota=1>2" }, r, agora);
  assert.deepEqual(lidas(r).map((l) => l.split(",")[2]), grafias.map((g) => g.trim()));
  for (const ia of ["Copilot", "Claude"]) anotar({ ...base, ia }, r, agora);
});
test("anotar: faltando motivo= e cota=, a mensagem aponta as duas e o exemplo dela é aceito", () => {
  const r = raiz();
  for (const [ia, resultado, faltam, custo] of [
    ["codex", "falhou", ["motivo=", "cota="], "desconhecido"],
    ["agy", "parado", ["motivo="], "cota=1>2"],
    ["antigravity", "reserva", ["cota="], "motivo=429"],
    ["copilot", "falhou", ["motivo="], "desconhecido"],
    ["codex", "ok", ["cota="], "desconhecido"],
  ]) {
    let msg = "";
    assert.throws(() => anotar({ ...base, ia, resultado, custo }, r, agora), (e) => { msg = e.message; return true; });
    const [aviso] = msg.split(":");
    for (const parte of ["motivo=", "cota="]) assert.equal(aviso.includes(parte), faltam.includes(parte), `${ia} ${resultado}: ${msg}`);
    const exemplo = msg.match(/--custo "([^"]+)"/)[1];
    anotar({ ...base, ia, resultado, custo: exemplo }, r, agora);
  }
  assert.equal(lidas(r).length, 5);
});
test("anotar: motivo= começa por letra ou número, e só um cota= em custo", () => {
  const r = raiz();
  for (const custo of ['motivo=""', "motivo=-", "motivo=.x", "motivo='429'"]) {
    assert.throws(() => anotar({ ...base, resultado: "falhou", custo }, r, agora), /motivo=/, custo);
  }
  for (const [ia, custo] of [["codex", "cota=1>2; cota=3>4"], ["codex", "cota=12 cota=desconhecida"], ["antigravity", "cota=1>2;cota="], ["claude", "cota=1>2 cota=1>2"]]) {
    assert.throws(() => anotar({ ...base, ia, custo }, r, agora), /mais de um cota=/, custo);
  }
  assert.equal(existsSync(join(r, "registro")), false);
  anotar({ ...base, resultado: "falhou", custo: "motivo=ócio-do-servidor" }, r, agora);
  anotar({ ...base, resultado: "falhou", custo: "motivo=429" }, r, agora);
});

// Nome de modelo ou de fornecedor em --ia também exige cota.
test("anotar: modelo ou fornecedor do Antigravity e do Codex em --ia exige cota, e o valor gravado não muda", () => {
  const r = raiz();
  const grafias = ["Google", "gemini-4-neon", "Gemini-4-Carbon", "gpt", "GPT-6.2-sol", "OpenAI", "codex-cli"];
  for (const ia of grafias) assert.throws(() => anotar({ ...base, ia }, r, agora), /cota=/, ia);
  for (const ia of grafias) {
    const { linha } = anotar({ ...base, ia, custo: "cota=1>2" }, r, agora);
    assert.ok(linha.includes(`,${ia},`), linha);
  }
});

test("anotar: as outras IAs continuam sem cota", () => {
  const r = raiz();
  for (const ia of ["claude", "claude-sonnet-5-6", "copilot", "github-copilot", "perplexity", "research-pro", "muse"]) {
    assert.doesNotThrow(() => anotar({ ...base, ia }, r, agora), ia);
  }
});

test("mesDoArquivo: o mês é o da hora local, o mesmo em que o anotar grava, e não o do UTC", () => {
  const mes = (TZ, iso) => {
    const codigo = `import { mesDoArquivo } from ${JSON.stringify(new URL("./registro.mjs", import.meta.url).href)}; console.log(mesDoArquivo(new Date(${JSON.stringify(iso)})));`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", codigo], { encoding: "utf8", env: { ...process.env, TZ } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  assert.equal(mes("America/Sao_Paulo", "2027-02-01T01:30:00Z"), "2027-01");
  assert.equal(mes("Asia/Tokyo", "2027-01-31T20:00:00Z"), "2027-02");
});

test("CLI conferir: o argumento é só AAAA-MM; um caminho não sai da pasta do registro", () => {
  const { r, bin } = sedeFalsa();
  writeFileSync(join(r, "manifesto.json"), JSON.stringify(MA));
  mkdirSync(join(r, "registro", "delegacoes"), { recursive: true });
  writeFileSync(join(r, "fora.csv"), CAB);
  for (const mes of ["../../fora", "2027-2", "2027-13", "2027-02.csv", ""]) {
    const x = spawnSync(process.execPath, [bin, "conferir", mes], { encoding: "utf8" });
    assert.equal(x.status, 2, `${mes}: ${x.stdout}`);
    assert.match(x.stderr, /mês no formato AAAA-MM/, mes);
  }
  writeFileSync(join(r, "registro", "delegacoes", "2027-02.csv"), CAB);
  assert.equal(spawnSync(process.execPath, [bin, "conferir", "2027-02"], { encoding: "utf8" }).status, 0);
});

test("conferir: CSV salvo com CRLF e linha em branco não vira linha sem chamador; arquivo sem cabeçalho é erro claro", () => {
  const dir = raiz();
  const arq = join(dir, "x.csv");
  const linha = "2027-02-01T10:00:00-03:00,dev,claude,opus,alto,ok,desconhecido,lider-tecnico,s1\n";
  writeFileSync(arq, `${CAB}${linha}\n`.replaceAll("\n", "\r\n"));
  assert.deepEqual(conferir(arq, M), []);
  for (const conteudo of ["", "\r\n", linha]) {
    writeFileSync(arq, conteudo);
    assert.throws(() => conferir(arq, M), /sem o cabeçalho do registro/, JSON.stringify(conteudo));
  }
});

test("anotar --ambiente: papel parado não chama ninguém", () => {
  const r = raiz();
  const m = structuredClone(MA);
  m.ambientes[0].equipe.find((x) => x.id === "lider-atendimento").parado = "sem pedidos";
  const linha = { ...base, papel: "revisor-tecnico", ambiente: "comercial" };
  assert.throws(() => anotar({ ...linha, chamador: "lider-atendimento" }, r, agora, { manifesto: m }), /chamador lider-atendimento não é do ambiente comercial/);
  assert.equal(existsSync(join(r, "registro")), false);
  assert.doesNotThrow(() => anotar({ ...linha, chamador: "lider-catalogo" }, r, agora, { manifesto: m }));
});

test("conferir: linha com --ia Google e sem cota continua legível", () => {
  const r = raiz();
  const dir = join(r, "registro", "delegacoes");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "2027-02.csv"), CAB + "2027-02-01T10:00:00-03:00,dev,Google,m,high,ok,desconhecido,lider-tecnico,s1\n");
  assert.deepEqual(conferir(join(dir, "2027-02.csv"), M), []);
});
