import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verificar, argsGit, argsHooksPath, lerPares, PADRAO_CHAVES, HOOKSPATH_PERMITIDOS, FECHADA_POR_ESCOPO, argsFechada } from "./checar-git-config.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "checar-git-config.mjs");

// Saída do git com -z, medida no git 2.55: cada campo termina em NUL; a origem vem antes do nome ou do valor.
const z = (...campos) => campos.map((c) => `${c}\0`).join("");

// Ambiente do git isolado: config global vazia e sem system, para o teste não depender do que o usuário tem.
function cenario() {
  const raiz = mkdtempSync(join(tmpdir(), "checar-git-config-"));
  const global = join(raiz, "global.gitconfig");
  writeFileSync(global, "");
  const repo = join(raiz, "produto");
  // Hermético: sem GIT_*, BASH_ENV, ENV, BASH_FUNC_*, XDG_CONFIG_HOME e CLAUDE_ENV_FILE do ambiente real, e com HOME
  // igual ao USERPROFILE (a checagem recusa o que diverge); o ambiente do git continua isolado pelo GIT_CONFIG_GLOBAL abaixo.
  const envBase = Object.fromEntries(Object.entries(process.env).filter(([n]) => !/^(GIT_|BASH_ENV$|ENV$|BASH_FUNC_|XDG_CONFIG_HOME$|CLAUDE_ENV_FILE$)/i.test(n)));
  envBase.HOME = raiz; envBase.USERPROFILE = raiz;
  const envGit = { ...envBase, GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...a) => {
    const r = spawnSync("git", a, { encoding: "utf8", env: envGit });
    assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`);
  };
  spawnSync("git", ["init", "-q", repo], { env: envGit });
  return { raiz, global, repo, env: envBase, envGit, git, limpar: () => rmSync(raiz, { recursive: true, force: true }) };
}

test("repositório sem alias, include, includeIf nem core.hooksPath, e sem GIT_CONFIG*, passa", () => {
  const c = cenario();
  try {
    c.git("-C", c.repo, "config", "user.name", "x");
    const r = verificar(c.repo, { env: c.env, envGit: c.envGit });
    assert.deepEqual(r, { ok: true, motivos: [], notas: [] });
  } finally { c.limpar(); }
});

for (const [nome, chave, valor] of [
  ["alias.x", "alias.x", "merge"],
  ["include.path", "include.path", "../outro"],
  ["includeIf.*", "includeIf.gitdir:/a/.path", "../outro"],
  ["core.fsmonitor", "core.fsmonitor", "true"],
]) {
  test(`${nome} no repositório do produto recusa, com o nome da chave e o escopo, sem o valor`, () => {
    const c = cenario();
    try {
      c.git("-C", c.repo, "config", chave, `${valor}-SEGREDO123`);
      const r = verificar(c.repo, { env: c.env, envGit: c.envGit });
      assert.equal(r.ok, false);
      assert.equal(r.motivos.length, 1);
      assert.match(r.motivos[0], new RegExp(chave.toLowerCase().split(":")[0].replace(/\./g, "\\.")));
      assert.match(r.motivos[0], /local do repositório/);
      assert.doesNotMatch(r.motivos.join("\n"), /SEGREDO123/, "o valor nunca aparece");
    } finally { c.limpar(); }
  });
}

test("alias no escopo global recusa (escopo global no motivo)", () => {
  const c = cenario();
  try {
    c.git("config", "--file", c.global, "alias.p", "push");
    const r = verificar(c.repo, { env: c.env, envGit: c.envGit });
    assert.equal(r.ok, false);
    assert.match(r.motivos[0], /alias\.p/);
    assert.match(r.motivos[0], /escopo: global/);
  } finally { c.limpar(); }
});

for (const nome of ["GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_KEY_0", "git_config_value_0"]) {
  test(`a variável de ambiente ${nome} recusa, só pelo nome (o valor nunca aparece)`, () => {
    const c = cenario();
    try {
      const r = verificar(c.repo, { env: { ...c.env, [nome]: "VALOR-SECRETO-9" }, envGit: c.envGit });
      assert.equal(r.ok, false);
      assert.match(r.motivos[0], new RegExp(nome, "i"));
      assert.doesNotMatch(r.motivos.join("\n"), /VALOR-SECRETO-9/);
    } finally { c.limpar(); }
  });
}

test("o comando montado usa --name-only e o padrão nunca casa credential.*", () => {
  const a = argsGit("/x");
  assert.ok(a.includes("--name-only"), "falta --name-only");
  assert.ok(a.includes("--get-regexp"));
  assert.equal(a.join(" ").toLowerCase().includes("credential"), false, "o comando não cita credential");
  const re = new RegExp(PADRAO_CHAVES);
  for (const k of ["credential.helper", "credential.https://x.username", "user.name", "remote.origin.url", "core.autocrlf", "core.hookspath", "core.sshcommandx", "diff.tool", "merge.tool", "merge.conflictstyle", "remote.origin.pushurl", "sequence.x", "core.pagerx", "core.editorial",
    "gpg.format", "gpg.ssh.allowedsignersfile", "commit.gpgsign", "diff.externalx", "init.defaultbranch", "submodule.x.url", "http.proxy", "protocol.version", "sendemail.to", "trailer.x.key", "color.pager"]) {
    assert.equal(re.test(k), false, `o padrão não pode casar ${k}`);
  }
  for (const k of ["alias.x", "include.path", "includeif.gitdir:/a/.path", "core.fsmonitor"]) assert.equal(re.test(k), true, k);
});

// Chaves de execução, conferidas pela existência do nome (em qualquer escopo), sem ler nem imprimir valor.
// Os nomes saem do git em minúsculas (seção e variável); a subseção mantém a caixa.
const CHAVES_EXEC = [
  ["core.sshCommand", "core.sshcommand"], ["core.pager", "core.pager"], ["core.editor", "core.editor"], ["core.askPass", "core.askpass"],
  ["sequence.editor", "sequence.editor"], ["diff.*.command", "diff.Drv.command"], ["diff.*.textconv", "diff.Drv.textconv"],
  ["filter.*", "filter.Lfs.clean"], ["merge.*.driver", "merge.Drv.driver"], ["remote.*.uploadpack", "remote.origin.uploadpack"],
  ["remote.*.receivepack", "remote.origin.receivepack"], ["remote.*.vcs", "remote.origin.vcs"],
  ["core.gitProxy", "core.gitproxy"], ["core.alternateRefsCommand", "core.alternaterefscommand"], ["diff.external", "diff.external"],
  ["pager.*", "pager.log"], ["hook.*", "hook.Meu.command"], ["interactive.diffFilter", "interactive.difffilter"],
  ["gpg.program", "gpg.program"], ["gpg.*.program", "gpg.ssh.program"], ["gpg.ssh.defaultKeyCommand", "gpg.ssh.defaultkeycommand"],
  ["trailer.*.command", "trailer.Sig.command"], ["trailer.*.cmd", "trailer.Sig.cmd"], ["tar.*.command", "tar.tar.gz.command"],
  ["difftool.*.cmd", "difftool.X.cmd"], ["mergetool.*.path", "mergetool.X.path"], ["guitool.*.cmd", "guitool.X.cmd"],
  ["browser.*.cmd", "browser.X.cmd"], ["man.*.path", "man.X.path"], ["submodule.*.update", "submodule.libs/x.update"],
  ["init.templateDir", "init.templatedir"], ["uploadpack.packObjectsHook", "uploadpack.packobjectshook"],
  ["gc.recentObjectsHook", "gc.recentobjectshook"], ["sendemail.smtpServer", "sendemail.smtpserver"],
  ["sendemail.*.toCmd", "sendemail.casa.tocmd"], ["imap.tunnel", "imap.tunnel"], ["instaweb.httpd", "instaweb.httpd"],
  ["protocol.allow", "protocol.allow"], ["protocol.ext.allow", "protocol.ext.allow"],
];
test("chaves de execução: o padrão casa cada uma e continua sem casar o que não executa", () => {
  const re = new RegExp(PADRAO_CHAVES);
  for (const [, nomeGit] of CHAVES_EXEC) assert.equal(re.test(nomeGit), true, nomeGit);
  for (const k of ["filter.x.smudge", "filter.x.process", "filter.x.required", "remote.a.b.uploadpack", "diff.a.b.command"]) assert.equal(re.test(k), true, k);
  for (const k of ["remote.origin.url", "remote.origin.fetch", "diff.algorithm", "merge.ff", "core.autocrlf"]) assert.equal(re.test(k), false, k);
});

// O dublê abaixo devolve a chave sem olhar o padrão; aqui é o git de verdade que aplica o padrão (ERE, e não RegExp).
test("chaves de execução no repositório: o git acha cada uma, e cada uma dá um motivo", () => {
  const c = cenario();
  try {
    for (const [, nomeGit] of CHAVES_EXEC) c.git("-C", c.repo, "config", nomeGit, "x");
    const r = verificar(c.repo, { env: c.env, envGit: c.envGit });
    assert.equal(r.motivos.length, CHAVES_EXEC.length);
    for (const [, nomeGit] of CHAVES_EXEC) assert.equal(r.motivos.filter((m) => m.includes(` ${nomeGit} existe`)).length, 1, nomeGit);
  } finally { c.limpar(); }
});

for (const [rotulo, nomeGit] of CHAVES_EXEC) {
  test(`a chave ${rotulo} presente (em qualquer escopo) recusa, com o nome no motivo e sem o valor`, () => {
    for (const origem of ["file:.git/config", "file:C:/home/x/.gitconfig", "file:C:/Program Files/Git/etc/gitconfig"]) {
      const exec = (cmd, args) => (args.includes("--get-regexp")
        ? { status: 0, stdout: z(origem, nomeGit), stderr: "" }
        : { status: 1, stdout: "VALOR-SECRETO-31", stderr: "" });
      const r = verificar("/p", { env: {}, exec });
      assert.equal(r.ok, false, `${nomeGit} em ${origem}`);
      assert.equal(r.motivos.length, 1);
      assert.ok(r.motivos[0].includes(nomeGit), `o nome ${nomeGit} está no motivo: ${r.motivos[0]}`);
      assert.match(r.motivos[0], /escopo: /);
      assert.doesNotMatch(JSON.stringify(r), /VALOR-SECRETO-31/);
    }
  });

  test(`com a chave ${rotulo} ausente (git sai 1, nenhuma chave casou) a checagem passa`, () => {
    const r = verificar("/p", { env: {}, exec: () => ({ status: 1, stdout: "", stderr: "" }) });
    assert.deepEqual(r, { ok: true, motivos: [], notas: [] });
  });
}

// Lista fechada por NOME + ESCOPO + VALOR. system: as 5 de fábrica do Git for Windows; global: as 4 filter.lfs de
// `git lfs install`. O valor é lido só para comparar, nunca exibido.
const SYS = "file:C:/Program Files/Git/etc/gitconfig", GLB = "file:C:/home/x/.gitconfig";
const V = { "diff.astextplain.textconv": "astextplain", "filter.lfs.clean": "git-lfs clean -- %f", "filter.lfs.smudge": "git-lfs smudge -- %f", "filter.lfs.process": "git-lfs filter-process", "filter.lfs.required": "true" };
const LFS4 = ["filter.lfs.clean", "filter.lfs.smudge", "filter.lfs.process", "filter.lfs.required"];
// entradas: [origem, nome, valor]; a chamada com --name-only devolve só nomes, a outra devolve nome e valor
const execFechada = (entradas) => (cmd, args) => {
  if (!args.includes("--get-regexp")) return { status: 1, stdout: "", stderr: "" };
  const so = args.includes("--name-only");
  if (so) return { status: 0, stdout: entradas.map(([o, n]) => z(o, n)).join(""), stderr: "" };
  // O git responde conforme os argumentos. Com -z (doc de git-config, opção -z): "<origem>\0<chave>\n<valor>\0" por registro.
  // Sem -z: "<origem>\t<chave> <valor>\n", onde um valor com quebra de linha viraria duas linhas.
  if (args.includes("-z")) return { status: 0, stdout: entradas.map(([o, n, v]) => `${o}\0${n}\n${v}\0`).join(""), stderr: "" };
  return { status: 0, stdout: entradas.map(([o, n, v]) => `${o}\t${n} ${v}\n`).join(""), stderr: "" };
};
// saída crua da chamada do valor, para os casos que o git produziria com valor estranho ou registro ilegível
const execValorCru = (nome, origem, cru) => (cmd, args) => {
  if (!args.includes("--get-regexp")) return { status: 1, stdout: "", stderr: "" };
  if (args.includes("--name-only")) return { status: 0, stdout: z(origem, nome), stderr: "" };
  return { status: 0, stdout: cru, stderr: "" };
};
// só motivos e notas (o "ok: true" do JSON não conta); os nomes das chaves saem antes porque "astextplain" faz parte de um nome
const semValor = (r) => {
  let t = [...r.motivos, ...r.notas].join("\n");
  for (const n of Object.keys(V)) t = t.split(n).join("");
  for (const v of [...Object.values(V), "VALOR-ALTERADO-X"]) assert.equal(t.includes(v), false, `valor ${v} vazou`);
};
test("a lista fechada tem system com as 5 chaves e global com as 4 filter.lfs, com os valores padrão", () => {
  assert.deepEqual(Object.keys(FECHADA_POR_ESCOPO.system).sort(), Object.keys(V).sort());
  assert.deepEqual(Object.keys(FECHADA_POR_ESCOPO.global).sort(), [...LFS4].sort());
  for (const [n, v] of Object.entries(V)) assert.equal(FECHADA_POR_ESCOPO.system[n], v);
  for (const n of LFS4) assert.equal(FECHADA_POR_ESCOPO.global[n], V[n]);
  assert.deepEqual(argsFechada("/p").slice(0, 6), ["-C", "/p", "config", "--show-origin", "-z", "--get-regexp"]);
  assert.equal(argsFechada("/p").includes("--name-only"), false);
});
// A chamada do valor usa -z e a saída é partida por NUL: o valor com quebra de linha não pode passar.
test("valor padrão + quebra de linha + outro texto recusa, sem o valor no motivo", () => {
  for (const quebra of ["\n", "\r\n", "\n\n"]) {
    const r = verificar("/p", { env: {}, exec: execFechada([[GLB, "filter.lfs.clean", `git-lfs clean -- %f${quebra}OUTRO-COMANDO-X`]]) });
    assert.equal(r.ok, false, JSON.stringify(quebra));
    assert.ok(r.motivos.some((m) => m.includes("filter.lfs.clean")));
    assert.doesNotMatch(JSON.stringify(r), /OUTRO-COMANDO-X|git-lfs clean/);
  }
});
test("valor padrão com \\r no fim recusa", () => {
  const r = verificar("/p", { env: {}, exec: execFechada([[GLB, "filter.lfs.clean", "git-lfs clean -- %f\r"]]) });
  assert.equal(r.ok, false);
});
test("registro ilegível na chamada do valor recusa em vez de ser descartado", () => {
  const bom = `${GLB}\0filter.lfs.clean\ngit-lfs clean -- %f\0`;
  const casos = {
    "sem origem (só um campo)": "filter.lfs.clean\ngit-lfs clean -- %f\0",
    "origem sem chave (NUL sobrando)": `${GLB}\0`,
    "chave vazia": `${GLB}\0\ngit-lfs clean -- %f\0`,
    "origem vazia": `\0filter.lfs.clean\ngit-lfs clean -- %f\0`,
    "registro bom seguido de lixo sem NUL final": `${bom}${GLB}\0filter.lfs.clean`,
    "registro bom seguido de linha solta": `${bom}lixo\0`,
    "saída vazia com status 0": "",
  };
  for (const [rotulo, cru] of Object.entries(casos)) {
    const r = verificar("/p", { env: {}, exec: execValorCru("filter.lfs.clean", GLB, cru) });
    assert.equal(r.ok, false, rotulo);
  }
});
test("o controle com o formato -z (padrão, um registro por nome) segue passando", () => {
  const r = verificar("/p", { env: {}, exec: execFechada([[GLB, "filter.lfs.clean", "git-lfs clean -- %f"]]) });
  assert.equal(r.ok, true, r.motivos.join("|"));
});
test("system com as 5 chaves e valores padrão passa; nenhuma nota nem motivo traz o valor", () => {
  for (const origem of [SYS, "file:C:\\Program Files\\Git\\mingw64\\etc\\gitconfig"]) {
    const r = verificar("/p", { env: {}, exec: execFechada(Object.entries(V).map(([n, v]) => [origem, n, v])) });
    assert.equal(r.ok, true, r.motivos.join("|"));
    assert.deepEqual(r.motivos, []);
    assert.equal(r.notas.length, 5);
    semValor(r);
  }
});
test("global com as 4 filter.lfs padrão passa; junto com o system também", () => {
  const g = LFS4.map((n) => [GLB, n, V[n]]);
  for (const origem of [GLB, "file:C:/home/x/.config/git/config"]) {
    const r = verificar("/p", { env: {}, exec: execFechada(LFS4.map((n) => [origem, n, V[n]])) });
    assert.equal(r.ok, true, r.motivos.join("|"));
    assert.equal(r.notas.length, 4);
    semValor(r);
  }
  const r = verificar("/p", { env: {}, exec: execFechada([...g, ...Object.entries(V).map(([n, v]) => [SYS, n, v])]) });
  assert.equal(r.ok, true, r.motivos.join("|"));
});
test("valor alterado recusa, em system e em global, sem exibir o valor", () => {
  for (const [origem, nomes] of [[SYS, Object.keys(V)], [GLB, LFS4]]) {
    for (const nome of nomes) {
      const r = verificar("/p", { env: {}, exec: execFechada([[origem, nome, "VALOR-ALTERADO-X"]]) });
      assert.equal(r.ok, false, `${nome} em ${origem}`);
      assert.ok(r.motivos[0].includes(nome));
      semValor(r);
    }
  }
});
test("valor padrão com sobra (espaço ou texto a mais) recusa", () => {
  for (const extra of ["git-lfs clean -- %f ", "git-lfs clean -- %f && x", "GIT-LFS clean -- %f", ""]) {
    const r = verificar("/p", { env: {}, exec: execFechada([[GLB, "filter.lfs.clean", extra]]) });
    assert.equal(r.ok, false, JSON.stringify(extra));
  }
});
test("nome a mais recusa, em system e em global (os da lista passam, o extra não)", () => {
  for (const origem of [SYS, GLB]) {
    for (const nome of ["filter.lfs.other", "filter.x.clean", "diff.astextplain.command", "diff.other.textconv", "core.pager", "core.sshcommand", "alias.x"]) {
      const r = verificar("/p", { env: {}, exec: execFechada([[origem, "filter.lfs.required", "true"], [origem, nome, "x"]]) });
      assert.equal(r.ok, false, `${nome} em ${origem}`);
      assert.ok(r.motivos.some((m) => m.includes(nome)));
    }
  }
});
test("o nome do system em escopo global recusa (diff.astextplain.textconv só vale em system)", () => {
  const r = verificar("/p", { env: {}, exec: execFechada([[GLB, "diff.astextplain.textconv", "astextplain"]]) });
  assert.equal(r.ok, false);
});
test("local, worktree, linha de comando e arquivo qualquer recusam, mesmo com nome e valor padrão", () => {
  for (const origem of ["file:.git/config", "file:.git/config.worktree", "file:C:/p/.git/config", "command line:", "standard input:", "file:C:/home/x/outro.cfg", "file:C:/home/x/projeto/.gitconfig.bak", "file:rel/.gitconfig"]) {
    for (const nome of Object.keys(V)) {
      const r = verificar("/p", { env: {}, exec: execFechada([[origem, nome, V[nome]]]) });
      assert.equal(r.ok, false, `${nome} em ${origem}`);
      assert.ok(r.motivos[0].includes(nome));
    }
  }
});
test("a chamada do valor falha ou sai com erro: recusa por segurança, e o motivo diz que o valor não foi lido", () => {
  for (const falha of [{ status: 128, stdout: "", stderr: "fatal" }, { status: null, error: new Error("ENOENT") }]) {
    const exec = (cmd, args) => (args.includes("--name-only") ? { status: 0, stdout: z(SYS, "filter.lfs.clean"), stderr: "" } : args.includes("--get-regexp") ? falha : { status: 1, stdout: "", stderr: "" });
    const r = verificar("/p", { env: {}, exec });
    assert.equal(r.motivos.length, 1);
    assert.match(r.motivos[0], /filter\.lfs\.clean .*não se deixou ler/);
    assert.doesNotMatch(r.motivos[0], /fora da lista fechada/);
  }
});
test("saída do git que não se deixa ler recusa, na chamada dos nomes e na do core.hooksPath", () => {
  for (const cru of ["", "file:.git/config\talias.x\n", "file:.git/config\0", "\0alias.x\0", "file:.git/config\0alias.x"]) {
    for (const [chamada, texto] of [["--name-only", /checar a configuração/], ["core.hooksPath", /core\.hooksPath/]]) {
      const exec = (cmd, args) => (args.includes(chamada) ? { status: 0, stdout: cru, stderr: "" } : { status: 1, stdout: "", stderr: "" });
      const r = verificar("/p", { env: {}, exec });
      assert.equal(r.motivos.length, 1, `${chamada}: ${JSON.stringify(cru)}`);
      assert.match(r.motivos[0], texto);
      assert.match(r.motivos[0], /não se deixou ler/);
    }
  }
});
test("sem nada da lista fechada o git só é chamado duas vezes (a do valor é sob demanda)", () => {
  const vistos = [];
  verificar("/p", { env: {}, exec: (c, a) => { vistos.push(a); return { status: 1, stdout: "", stderr: "" }; } });
  assert.equal(vistos.length, 2);
});

test("o motivo cita as chaves de execução na lista do que recusa", () => {
  const exec = (cmd, args) => (args.includes("--get-regexp") ? { status: 0, stdout: z("file:.git/config", "core.pager"), stderr: "" } : { status: 1, stdout: "", stderr: "" });
  const r = verificar("/p", { env: {}, exec });
  assert.match(r.motivos[0], /core\.pager/);
  assert.match(r.motivos[0], /sshCommand|chaves de execução/);
});

// core.hooksPath tem chamada própria, que pede SÓ essa chave; só o valor é comparado, com lista fechada e comparação exata.
test("a chamada do hooksPath pede só core.hooksPath e a lista fechada é .husky/_ e .husky", () => {
  assert.deepEqual(argsHooksPath("/x"), ["-C", "/x", "config", "--show-origin", "-z", "--get-all", "core.hooksPath"]);
  assert.deepEqual([...HOOKSPATH_PERMITIDOS].sort(), [".husky", ".husky/_"]);
  assert.equal(argsHooksPath("/x").join(" ").toLowerCase().includes("credential"), false);
});

for (const valor of [".husky/_", ".husky"]) {
  test(`core.hooksPath=${valor} no repositório passa, e a saída diz só "na lista" (sem o valor)`, () => {
    const c = cenario();
    try {
      c.git("-C", c.repo, "config", "core.hooksPath", valor);
      const r = verificar(c.repo, { env: c.env, envGit: c.envGit });
      assert.equal(r.ok, true, r.motivos.join("\n"));
      assert.deepEqual(r.motivos, []);
      assert.equal(r.notas.length, 1);
      assert.match(r.notas[0], /^core\.hooksPath na lista \(escopo: local do repositório/);
      assert.equal(r.notas[0].includes(valor), false, "o valor não aparece na nota");
    } finally { c.limpar(); }
  });
}

// Os três últimos: sem -z, uma quebra de linha dentro do valor viraria outra linha da saída, e só a ".husky" seria vista.
for (const valor of ["/tmp/h", ".husky/", "./.husky", ".husky/_/x", "../.husky", ".HUSKY", "C:/h", ".husky/_/", ".husky/_SEGREDO123", ".husky\r", ".husky\n", ".husky\n/tmp/h\t.husky"]) {
  test(`core.hooksPath fora da lista (${JSON.stringify(valor)}) recusa, e o valor nunca aparece nos motivos`, () => {
    const c = cenario();
    try {
      c.git("-C", c.repo, "config", "core.hooksPath", valor);
      const r = verificar(c.repo, { env: c.env, envGit: c.envGit });
      assert.equal(r.ok, false);
      assert.equal(r.motivos.length, 1);
      assert.match(r.motivos[0], /^core\.hooksPath fora da lista \(escopo: local do repositório/);
      assert.equal(r.motivos[0].includes(valor), false, "o valor não aparece");
    } finally { c.limpar(); }
  });
}

test("o valor fora da lista não aparece nos motivos (comparação exata, sem aparar nem normalizar)", () => {
  const exec = (cmd, args) => {
    if (args.includes("core.hooksPath")) return { status: 0, stdout: z("file:.git/config", "/tmp/CAMINHO-SECRETO-7"), stderr: "" };
    return { status: 1, stdout: "", stderr: "" };
  };
  const r = verificar("/p", { env: {}, exec });
  assert.equal(r.ok, false);
  assert.doesNotMatch(JSON.stringify(r), /CAMINHO-SECRETO-7/);
  const ok = verificar("/p", { env: {}, exec: (c, a) => (a.includes("core.hooksPath") ? { status: 0, stdout: z("file:.git/config", ".husky/_"), stderr: "" } : { status: 1, stdout: "", stderr: "" }) });
  assert.equal(ok.ok, true);
});

test("dois escopos para core.hooksPath, um na lista e outro fora, recusam", () => {
  const c = cenario();
  try {
    c.git("config", "--file", c.global, "core.hooksPath", ".husky/_");
    c.git("-C", c.repo, "config", "core.hooksPath", "/tmp/hSEGREDO123");
    const r = verificar(c.repo, { env: c.env, envGit: c.envGit });
    assert.equal(r.ok, false);
    assert.equal(r.motivos.length, 1);
    assert.match(r.motivos[0], /escopo: local do repositório/);
    assert.doesNotMatch(JSON.stringify(r), /SEGREDO123/);
  } finally { c.limpar(); }
});

test("o código do git na chamada do hooksPath que não seja 0 nem 1 recusa por segurança", () => {
  const exec = (cmd, args) => (args.includes("core.hooksPath") ? { status: 128, stdout: "", stderr: "fatal" } : { status: 1, stdout: "", stderr: "" });
  assert.equal(verificar("/p", { env: {}, exec }).ok, false);
});

test("pela linha de comando, hooksPath na lista sai 0 e fora da lista sai 1 sem o valor no stderr", () => {
  const c = cenario();
  try {
    const env = { ...c.env, HOME: c.raiz, USERPROFILE: c.raiz };
    c.git("-C", c.repo, "config", "core.hooksPath", ".husky/_");
    const r0 = spawnSync(process.execPath, [SCRIPT, c.repo], { encoding: "utf8", env });
    assert.equal(r0.status, 0, r0.stderr);
    assert.doesNotMatch(r0.stdout + r0.stderr, /husky/);
    c.git("-C", c.repo, "config", "core.hooksPath", "/tmp/hSEGREDO123");
    const r1 = spawnSync(process.execPath, [SCRIPT, c.repo], { encoding: "utf8", env });
    assert.equal(r1.status, 1);
    assert.match(r1.stderr, /^FALHA: core\.hooksPath fora da lista/m);
    assert.doesNotMatch(r1.stdout + r1.stderr, /SEGREDO123/);
  } finally { c.limpar(); }
});

test("chave credential.* no repositório não recusa nem é lida", () => {
  const c = cenario();
  try {
    c.git("-C", c.repo, "config", "credential.helper", "store-SEGREDO123");
    const r = verificar(c.repo, { env: c.env, envGit: c.envGit });
    assert.deepEqual(r, { ok: true, motivos: [], notas: [] });
  } finally { c.limpar(); }
});

test("o git chamado recebe exatamente os argumentos montados (nada além de nomes)", () => {
  const vistos = [];
  const exec = (cmd, args) => { vistos.push({ cmd, args }); return { status: 1, stdout: "", stderr: "" }; };
  const r = verificar("/produto", { env: {}, exec });
  assert.equal(r.ok, true);
  assert.deepEqual(vistos, [{ cmd: "git", args: argsGit("/produto") }, { cmd: "git", args: argsHooksPath("/produto") }]);
});

test("git que sai com erro (código diferente de 0 e 1) ou não roda recusa por segurança", () => {
  assert.equal(verificar("/p", { env: {}, exec: () => ({ status: 128, stdout: "", stderr: "fatal" }) }).ok, false);
  assert.equal(verificar("/p", { env: {}, exec: () => ({ error: new Error("ENOENT"), status: null }) }).ok, false);
});

test("lerPares separa a origem do nome (ou do valor); o que não se deixa ler vira null", () => {
  assert.deepEqual(lerPares(z("file:C:/a/.git/config", "alias.x", "file:C:/João/.gitconfig", "a\nb\tc")), [
    ["file:C:/a/.git/config", "alias.x"], ["file:C:/João/.gitconfig", "a\nb\tc"],
  ]);
  for (const cru of ["", "a", "a\0", "a\0b", "\0b\0"]) assert.equal(lerPares(cru), null, JSON.stringify(cru));
});

// Sem -z o git põe entre aspas e escapa o caminho com acento, e a lista fechada não reconheceria o global de quem o tem no perfil.
test("perfil com acento: as filter.lfs padrão do global passam", () => {
  const c = cenario();
  try {
    const casa = join(c.raiz, "João");
    mkdirSync(casa);
    const env = { ...c.env, HOME: casa, USERPROFILE: casa };
    const envGit = { ...env, GIT_CONFIG_NOSYSTEM: "1" };
    for (const [n, v] of LFS4.map((n) => [n, V[n]])) c.git("config", "--file", join(casa, ".gitconfig"), n, v);
    const r = verificar(c.repo, { env, envGit });
    assert.deepEqual(r.motivos, []);
    assert.equal(r.notas.length, 4);
  } finally { c.limpar(); }
});

test("pela linha de comando, sai 0 se limpo e 1 com FALHA no stderr se houver alias", () => {
  const c = cenario();
  try {
    const rodar = () => spawnSync(process.execPath, [SCRIPT, c.repo], { encoding: "utf8", env: c.envGit });
    // O envGit tem GIT_CONFIG_GLOBAL e GIT_CONFIG_NOSYSTEM: o próprio script recusaria por causa da variável. Para o teste
    // do código de saída, só o ambiente sem GIT_CONFIG* e com HOME apontando para uma pasta vazia.
    const env = { ...c.env, HOME: c.raiz, USERPROFILE: c.raiz };
    const r0 = spawnSync(process.execPath, [SCRIPT, c.repo], { encoding: "utf8", env });
    assert.equal(r0.status, 0, r0.stderr);
    c.git("-C", c.repo, "config", "alias.x", "merge");
    const r1 = spawnSync(process.execPath, [SCRIPT, c.repo], { encoding: "utf8", env });
    assert.equal(r1.status, 1);
    assert.match(r1.stderr, /^FALHA: .*alias\.x/m);
    assert.equal(rodar().status, 1, "e a variável GIT_CONFIG_GLOBAL sozinha recusa");
  } finally { c.limpar(); }
});

// BASH_ENV, ENV, BASH_FUNC_* e XDG_CONFIG_HOME por nome; HOME por valor comparado, nunca exibido.
const limpo = () => ({ status: 1, stdout: "", stderr: "" });
const ENV_OK = { HOME: "C:\\casa\\x", USERPROFILE: "C:\\casa\\x" };
for (const nome of ["BASH_ENV", "ENV", "BASH_FUNC_git%%", "BASH_FUNC_ls%%", "XDG_CONFIG_HOME", "bash_env", "xdg_config_home"]) {
  test(`ambiente: a variável ${nome} presente recusa, só pelo nome (o valor nunca aparece)`, () => {
    const r = verificar("/p", { env: { ...ENV_OK, [nome]: "VALOR-SECRETO-32" }, exec: limpo });
    assert.equal(r.ok, false);
    assert.equal(r.motivos.length, 1);
    assert.ok(r.motivos[0].includes(nome), r.motivos[0]);
    assert.doesNotMatch(JSON.stringify(r), /VALOR-SECRETO-32/);
  });
}
// O git roda outro programa, ou passa a usar outro repositório, por variável de ambiente, sem passar pela configuração.
for (const nome of ["GIT_SSH", "GIT_SSH_COMMAND", "GIT_PAGER", "GIT_EDITOR", "GIT_SEQUENCE_EDITOR", "GIT_ASKPASS", "GIT_EXTERNAL_DIFF", "GIT_PROXY_COMMAND", "GIT_EXEC_PATH", "GIT_TEMPLATE_DIR", "GIT_ALLOW_PROTOCOL", "GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "git_pager"]) {
  test(`ambiente: a variável ${nome} presente recusa, só pelo nome (o valor nunca aparece)`, () => {
    const r = verificar("/p", { env: { ...ENV_OK, [nome]: "VALOR-SECRETO-34" }, exec: limpo });
    assert.equal(r.motivos.length, 1);
    assert.ok(r.motivos[0].includes(nome), r.motivos[0]);
    assert.doesNotMatch(JSON.stringify(r), /VALOR-SECRETO-34/);
  });
}
test("ambiente: GIT_EDITOR e GIT_SEQUENCE_EDITOR com um comando que não faz nada passam (o Claude Code define GIT_EDITOR=true); outro valor, ou o mesmo em outra variável, recusa", () => {
  for (const nome of ["GIT_EDITOR", "GIT_SEQUENCE_EDITOR"]) {
    for (const valor of ["true", ":"]) assert.equal(verificar("/p", { env: { ...ENV_OK, [nome]: valor }, exec: limpo }).ok, true, `${nome}=${valor}`);
    for (const valor of ["", "TRUE", "true ", "true; id", "/tmp/true", "vim"]) assert.equal(verificar("/p", { env: { ...ENV_OK, [nome]: valor }, exec: limpo }).ok, false, `${nome}=${JSON.stringify(valor)}`);
  }
  for (const nome of ["GIT_PAGER", "GIT_SSH", "GIT_ASKPASS"]) assert.equal(verificar("/p", { env: { ...ENV_OK, [nome]: "true" }, exec: limpo }).ok, false, nome);
});
test("ambiente: variáveis do git que não rodam programa nem trocam o repositório não recusam", () => {
  for (const nome of ["GIT_AUTHOR_NAME", "GIT_COMMITTER_EMAIL", "GIT_TERMINAL_PROMPT", "GIT_SSH_VARIANT", "MY_GIT_PAGER", "GIT_PAGERX"]) {
    assert.equal(verificar("/p", { env: { ...ENV_OK, [nome]: "x" }, exec: limpo }).ok, true, nome);
  }
});
test("ambiente: nomes parecidos mas diferentes não recusam (ENVIRONMENT, MY_ENV, BASH_ENVX, XDG_CONFIG_HOME_X, BASH_FUNCTION)", () => {
  for (const nome of ["ENVIRONMENT", "MY_ENV", "BASH_ENVX", "XDG_CONFIG_HOMEX", "BASH_FUNCTION", "XDG_DATA_HOME"]) {
    const r = verificar("/p", { env: { ...ENV_OK, [nome]: "x" }, exec: limpo });
    assert.equal(r.ok, true, `${nome}: ${r.motivos.join("|")}`);
  }
});
test("ambiente: HOME igual ao USERPROFILE, nas duas grafias, passa", () => {
  for (const [home, perfil] of [["C:\\casa\\x", "C:\\casa\\x"], ["/c/casa/x", "C:\\casa\\x"], ["C:/casa/x", "C:\\casa\\x"], ["/c/casa/x/", "C:\\casa\\x"], ["/c/CASA/X", "C:\\casa\\x"], ["/tmp/a", "/tmp/a"]]) {
    const r = verificar("/p", { env: { HOME: home, USERPROFILE: perfil }, exec: limpo });
    assert.equal(r.ok, true, `${home} vs ${perfil}: ${r.motivos.join("|")}`);
    assert.deepEqual(r, { ok: true, motivos: [], notas: [] });
  }
});
test("ambiente: HOME diferente do perfil recusa, e o motivo não contém o valor", () => {
  for (const home of ["/c/casa/OUTRO-SEGREDO-32", "C:\\fabricada\\SEGREDO-32", "/tmp/h-SEGREDO-32", "/c/casa/x/sub-SEGREDO-32"]) {
    const r = verificar("/p", { env: { HOME: home, USERPROFILE: "C:\\casa\\x" }, exec: limpo });
    assert.equal(r.ok, false, home);
    assert.equal(r.motivos.length, 1);
    assert.match(r.motivos[0], /\bHOME\b/);
    assert.doesNotMatch(r.motivos[0], /SEGREDO-32/);
    assert.doesNotMatch(JSON.stringify(r), /SEGREDO-32|OUTRO|fabricada|casa/, "nem o valor do HOME nem o do perfil aparecem");
  }
});
test("ambiente: HOME definido sem USERPROFILE não dá para comparar e recusa; sem HOME nem nada disso passa", () => {
  const r = verificar("/p", { env: { HOME: "/c/casa/x" }, exec: limpo });
  assert.equal(r.ok, false);
  assert.doesNotMatch(JSON.stringify(r), /casa/);
  assert.deepEqual(verificar("/p", { env: {}, exec: limpo }), { ok: true, motivos: [], notas: [] });
  assert.deepEqual(verificar("/p", { env: { USERPROFILE: "C:\\casa\\x" }, exec: limpo }), { ok: true, motivos: [], notas: [] });
});
// CLAUDE_ENV_FILE injeta um script em todo comando Bash; recusa por nome, sem imprimir o valor.
for (const nome of ["CLAUDE_ENV_FILE", "claude_env_file"]) {
  test(`ambiente: a variável ${nome} presente recusa, só pelo nome (o valor nunca aparece)`, () => {
    const r = verificar("/p", { env: { ...ENV_OK, [nome]: "C:\\SEGREDO-33\\env.sh" }, exec: limpo });
    assert.equal(r.ok, false);
    assert.equal(r.motivos.length, 1);
    assert.ok(r.motivos[0].includes(nome), r.motivos[0]);
    assert.doesNotMatch(JSON.stringify(r), /SEGREDO-33/);
  });
}
test("ambiente: CLAUDE_ENV_FILE ausente passa; nomes parecidos não recusam", () => {
  assert.deepEqual(verificar("/p", { env: ENV_OK, exec: limpo }), { ok: true, motivos: [], notas: [] });
  for (const nome of ["CLAUDE_ENV_FILES", "MY_CLAUDE_ENV_FILE", "CLAUDE_ENV", "CLAUDE_CONFIG_DIR"]) {
    assert.equal(verificar("/p", { env: { ...ENV_OK, [nome]: "x" }, exec: limpo }).ok, true, nome);
  }
});
test("ambiente: CLAUDE_ENV_FILE junto de BASH_ENV gera dois motivos", () => {
  const r = verificar("/p", { env: { ...ENV_OK, CLAUDE_ENV_FILE: "a", BASH_ENV: "b" }, exec: limpo });
  assert.equal(r.motivos.length, 2);
});

test("ambiente: várias variáveis juntas geram um motivo por variável", () => {
  const r = verificar("/p", { env: { ...ENV_OK, BASH_ENV: "a", ENV: "b", XDG_CONFIG_HOME: "c", "BASH_FUNC_git%%": "d" }, exec: limpo });
  assert.equal(r.ok, false);
  assert.equal(r.motivos.length, 4);
});
