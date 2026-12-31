// Ambientes no manifesto: os papéis efetivos de cada ambiente (uma função só, papeisDoAmbiente) e as regras do validador
// para equipes, pastas e produtos. O ponto de partida é o manifesto de exemplo, com uma mudança por teste.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PASTA_PROIBIDA, validar, validarAmbientes, papeisDoAmbiente, paradosDoAmbiente, segmentoValido } from "./manifesto.mjs";

const SEDE = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFESTO = () => JSON.parse(readFileSync(join(SEDE, "manifesto.json"), "utf8"));
const TIPOS = () => JSON.parse(readFileSync(join(SEDE, "produtos", "tipos.json"), "utf8"));
const erroCom = (erros, ...partes) => erros.some((e) => partes.every((x) => e.includes(x)));
const amb = (m, id) => m.ambientes.find((a) => a.id === id);
const DESENHO = "docs/desenho.md";

const FALLBACK_EQUIPE = [{ fornecedor: "claude", modelo: "sonnet", esforco: "medium" }];

// Troca a equipe da loja por uma pequena, de teste: um líder, um programador do Codex e um revisor do Antigravity.
function comEquipe(m) {
  const comum = {
    perfil: "papeis/ambientes/webshop/gerente-da-loja.md",
    skills: [], leitura_mcp: [], restricoes: "Só trabalha no ambiente.",
  };
  Object.assign(amb(m, "webshop"), {
    departamentos: ["dep"],
    regras: ["Só trabalha no ambiente."],
    equipe: [
      { ...comum, id: "lider-x", nome: "Líder X", departamento: "dep", reports_to: "maestro", fornecedor: "claude", modelo: "sonnet", esforco: "medium", fallback: [], delega: true },
      { ...comum, id: "membro-x", nome: "Membro X", departamento: "dep", reports_to: "lider-x", fornecedor: "codex", modelo: "gpt-6.2-sol", esforco: "high", fallback: FALLBACK_EQUIPE, pastas: ["scripts"] },
      { ...comum, id: "revisor-x", nome: "Revisor X", departamento: null, reports_to: "maestro", fornecedor: "antigravity", modelo: "gemini-4-carbon", esforco: "high", fallback: FALLBACK_EQUIPE, pastas: ["docs"], chamado_por: ["lider-x"], so_leitura: true, modo_agy: "plan" },
    ],
  });
  return m;
}

const PARADO = "Aguardando o primeiro pedido.";
const MODO_AGY = 'modo_agy precisa ser "plan", "google" ou "area" em membro do Antigravity';
const AGY_GOOGLE = 'modo_agy "google" exige mcps só do Google';
const antigravity = (membro) => Object.assign(membro, {
  fornecedor: "antigravity", modelo: "gemini-4-neon", esforco: "medium", modo_agy: "plan",
});

test("o exemplo é válido, com três ambientes e um produto em cada", () => {
  const m = MANIFESTO();
  assert.deepEqual(validarAmbientes(m, TIPOS(), SEDE), []);
  assert.deepEqual(m.ambientes.map((a) => [a.id, a.nome, a.pasta, a.tipo]), [
    ["newsroom", "Newsroom", "Newsroom", "publicacao"],
    ["webshop", "Web Shop", "WebShop", "loja-virtual"],
    ["platform", "Platform", "Platform", "ferramenta-interna"],
  ]);
  assert.deepEqual(m.ambientes.map((a) => a.produtos.map((p) => p.id)), [["boletim"], ["loja"], ["hq"]]);
});

test("ambientes: todo ambiente tem equipe própria e os papéis dele são o maestro mais os membros ativos", () => {
  for (const a of MANIFESTO().ambientes) {
    assert.ok(a.equipe.length, a.id);
    assert.deepEqual(papeisDoAmbiente(a), ["maestro", ...a.equipe.filter((p) => p.parado === undefined).map((p) => p.id)], a.id);
  }
  // A lista devolvida é cópia: mexer nela não muda o manifesto.
  const m = MANIFESTO();
  const antes = structuredClone(m);
  papeisDoAmbiente(amb(m, "webshop")).push("x");
  assert.deepEqual(m, antes);
});

test("o Muse não tem pastas nem modo_agy", () => {
  const m = MANIFESTO();
  const membro = amb(m, "newsroom").equipe.find((p) => p.fornecedor === "muse");
  assert.deepEqual(validarAmbientes(m, TIPOS(), SEDE), []);
  membro.pastas = ["boletim/rascunhos"];
  assert.ok(erroCom(validarAmbientes(m, TIPOS(), SEDE), membro.id, "pastas só vale para Codex e Antigravity"));
  delete membro.pastas;
  membro.modo_agy = "plan";
  assert.ok(erroCom(validarAmbientes(m, TIPOS(), SEDE), membro.id, "modo_agy só vale em membro do Antigravity"));
});

test("trava_leitura_codex: ligada só na redação", () => {
  const m = MANIFESTO();
  assert.deepEqual(m.ambientes.filter((a) => a.trava_leitura_codex !== undefined).map((a) => [a.id, a.trava_leitura_codex]), [["newsroom", true]]);
  assert.deepEqual(validarAmbientes(m, TIPOS(), SEDE), []);
});

for (const [rotulo, mudar, esperado] of [
  ["false", (m) => { amb(m, "newsroom").trava_leitura_codex = false; }, "ambiente newsroom: trava_leitura_codex"],
  ["em ambiente sem pastas_so_claude", (m) => { amb(m, "webshop").trava_leitura_codex = true; }, "ambiente webshop: trava_leitura_codex"],
  ["sem pastas_so_claude", (m) => { delete amb(m, "newsroom").pastas_so_claude; }, "ambiente newsroom: trava_leitura_codex"],
  ["pasta só do Claude com apóstrofo", (m) => { amb(m, "newsroom").pastas_so_claude.push("boletim/d'arc"); }, "ambiente newsroom: trava_leitura_codex não aceita apóstrofo"],
  ["pasta de um membro do Codex com apóstrofo", (m) => { amb(m, "newsroom").equipe.find((p) => p.id === "arquivista").pastas = ["boletim/d'arquivo"]; }, "ambiente newsroom: trava_leitura_codex não aceita apóstrofo"],
  ["pasta do ambiente com apóstrofo", (m) => { amb(m, "newsroom").pasta = "News'room"; }, "ambiente newsroom: trava_leitura_codex não aceita apóstrofo"],
]) {
  test(`validador recusa trava_leitura_codex: ${rotulo}`, () => {
    const m = MANIFESTO();
    mudar(m);
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    assert.ok(erroCom(erros, esperado), JSON.stringify(erros));
  });
}

test("validador recusa membro do Codex com git sob a trava", () => {
  const m = MANIFESTO();
  amb(m, "newsroom").equipe.find((p) => p.id === "arquivista").git = true;
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.ok(erroCom(erros, "membro arquivista: trava_leitura_codex não atende membro com git"), JSON.stringify(erros));
});

test("pasta só do Claude: recusa membro de outra IA dentro dela, em qualquer grafia", () => {
  for (const pasta of ["boletim/fontes/x", "BOLETIM/Fontes", "boletim\\fontes"]) {
    const m = MANIFESTO();
    amb(m, "newsroom").equipe.find((p) => p.id === "arquivista").pastas = [pasta];
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    assert.ok(erroCom(erros, "arquivista", "que é só do Claude"), `${pasta}: ${JSON.stringify(erros)}`);
  }
});

test("segmentoValido: um nome de pasta só, sem barra, dois pontos, .., ponto no começo nem nome que o Windows reescreve", () => {
  for (const ok of ["Newsroom", "WebShop", "Loja & Cia", "hq", "Sede (principal)", "a.b"]) assert.ok(segmentoValido(ok), ok);
  for (const ruim of ["", " ", "..", ".", ".claude", "a/b", "a\\b", "C:", "c:x", "../x", "x/..", "Loja ", " Loja", "Loja.",
    "a*b", "a?b", "a<b", "a>b", "a|b", 'a"b', "a\u0000b", "a\tb", "CON", "nul", "com1", "LPT9.txt", null, undefined, 3, ["Loja"]]) {
    assert.equal(segmentoValido(ruim), false, JSON.stringify(ruim));
  }
});

// Cada regra do validador, a partir do exemplo com uma mudança.
const REGRAS = [
  ...["sede", "ambientes"].flatMap((campo) => ['"', "%", "$", "`", "!", "'", "\u0000", "\t", "\n", "\u001f"].map((caractere) => [
    `caminhos.${campo} com ${JSON.stringify(caractere)}`,
    (m) => { m.caminhos[campo] = `C:/pasta/x${caractere}y`; },
    [`caminhos.${campo}`],
  ])),
  ["pasta do ambiente com %", (m) => { amb(m, "webshop").pasta = "A%B"; }, ["ambiente webshop", "pasta"]],
  ["pasta do produto com $", (m) => { amb(m, "webshop").produtos[0].pasta = "x$y"; }, ["produto loja", "pasta"]],
  ["pasta 8.3 do ambiente", (m) => { amb(m, "webshop").pasta = "WEBSHO~1"; }, ["ambiente webshop", "pasta"]],
  ["pasta 8.3 do produto", (m) => { amb(m, "newsroom").produtos[0].pasta = "BOLETI~2"; }, ["produto boletim", "pasta"]],
  ["pasta 8.3 de membro", (m) => { amb(comEquipe(m), "webshop").equipe[1].pastas = ["arquivo\\RASCUN~1/notas"]; }, ["membro membro-x", "pastas"]],
  ["pastas_so_claude sem equipe", (m) => { delete amb(m, "webshop").equipe; amb(m, "webshop").pastas_so_claude = ["arquivo"]; }, ["ambiente webshop: pastas_so_claude"]],
  ["caminhos relativo", (m) => { m.caminhos.ambientes = "environments"; }, ["caminhos.ambientes", "absoluto"]],
  ["caminhos com contrabarra", (m) => { m.caminhos.sede = "C:\\agent-studio\\hq"; }, ["caminhos.sede", "/"]],
  ["caminhos com ..", (m) => { m.caminhos.ambientes = "C:/agent-studio/../x"; }, ["caminhos.ambientes"]],
  ...["sede", "ambientes"].map((campo) => [
    `caminhos.${campo} com nome curto 8.3`,
    (m) => { m.caminhos[campo] = "C:/AGENTS~1/x"; },
    [`caminhos.${campo}`, "8.3"],
  ]),
  ...["C:/", "C:/hq/", "C:/hq/aux", "C:/nul/x", "C:/hq./x", "C:/hq /x", "C:/a<b/x", "C:/a:b", "C:/a|b/x"].map((caminho) => [
    `caminhos.sede em ${caminho}`,
    (m) => { m.caminhos.sede = caminho; },
    ["caminhos.sede"],
  ]),
  ["caminhos ausente", (m) => { delete m.caminhos; }, ["caminhos"]],
  ["ambientes não é lista", (m) => { m.ambientes = {}; }, ["ambientes precisa ser uma lista"]],
  ["id repetido", (m) => { amb(m, "platform").id = "webshop"; }, ["ambiente webshop", "id repetido"]],
  ["id fora do formato", (m) => { amb(m, "platform").id = "Loja X"; }, ["ambiente Loja X", "id"]],
  ["id que o Windows reserva", (m) => { amb(m, "platform").id = "aux"; }, ["ambiente aux: id"]],
  ["produto com id que o Windows reserva", (m) => { amb(m, "webshop").produtos[0].id = "con"; }, ["produto con: id"]],
  ["nome repetido", (m) => { amb(m, "platform").nome = "WEB SHOP"; }, ["nome repetido"]],
  ["pasta repetida sem diferenciar maiúsculas", (m) => { amb(m, "platform").pasta = "WEBSHOP"; }, ["pasta repetida"]],
  ["pasta com barra", (m) => { amb(m, "platform").pasta = "Platform/x"; }, ["ambiente platform", "pasta"]],
  ["pasta com ..", (m) => { amb(m, "platform").pasta = ".."; }, ["ambiente platform", "pasta"]],
  ["pasta com dois pontos", (m) => { amb(m, "platform").pasta = "C:"; }, ["ambiente platform", "pasta"]],
  ["pasta começando por ponto", (m) => { amb(m, "platform").pasta = ".claude"; }, ["ambiente platform", "pasta"]],
  ["tipo desconhecido", (m) => { amb(m, "platform").tipo = "novo"; }, ["ambiente platform", "tipo desconhecido (novo)"]],
  ["tipo ausente (nem null)", (m) => { delete amb(m, "platform").tipo; }, ["ambiente platform", "tipo"]],
  ["sem equipe", (m) => { delete amb(m, "webshop").equipe; }, ["ambiente webshop", "equipe ausente"]],
  ["produtos vazio", (m) => { amb(m, "webshop").produtos = []; }, ["ambiente webshop", "produtos"]],
  ["produto com pasta inválida", (m) => { amb(m, "webshop").produtos[0].pasta = "../Loja"; }, ["produto loja", "pasta"]],
  ["produto com id repetido em outro ambiente", (m) => { amb(m, "platform").produtos[0].id = "loja"; }, ["produto loja", "mais de um ambiente"]],
  ["produto com pasta repetida no ambiente", (m) => { amb(m, "webshop").produtos.push({ id: "vitrine", nome: "Vitrine", pasta: "LOJA" }); }, ["ambiente webshop", "pasta repetida"]],
  ["produto com nome repetido no ambiente", (m) => { amb(m, "webshop").produtos.push({ id: "vitrine", nome: "LOJA VIRTUAL", pasta: "vitrine" }); }, ["ambiente webshop", "nome repetido"]],
  ["produto do manifesto fora de todo ambiente", (m) => { m.produtos.push({ id: "vitrine", nome: "Vitrine", tipo: "loja-virtual" }); }, ["produto vitrine", "nenhum ambiente"]],
  ["produto do ambiente que não está em produtos", (m) => { amb(m, "webshop").produtos.push({ id: "vitrine", nome: "Vitrine", pasta: "vitrine" }); }, ["produto vitrine", "não está em produtos"]],
  ["id repetido em produtos", (m) => { m.produtos.push({ id: "loja", nome: "Loja virtual", tipo: "loja-virtual" }); }, ["produto loja: id repetido em produtos"]],
  ["id em produtos que o Windows reserva", (m) => { m.produtos.push({ id: "nul", nome: "Nulo", tipo: "loja-virtual" }); }, ["produto nul: id"]],
  ["produto com outro nome no ambiente", (m) => { amb(m, "webshop").produtos[0].nome = "Loja"; }, ["produto loja", "nome"]],
  ["tipo do ambiente diferente do tipo do produto", (m) => { amb(m, "webshop").tipo = "publicacao"; }, ["produto loja", "tipo loja-virtual", "tipo publicacao"]],
  ["produto de outro tipo que o do ambiente", (m) => { m.produtos.find((p) => p.id === "loja").tipo = "publicacao"; }, ["tipo publicacao, mas o ambiente webshop é do tipo loja-virtual"]],
];

for (const [nome, mudar, partes] of REGRAS) {
  test(`validarAmbientes acusa: ${nome}`, () => {
    const m = MANIFESTO();
    mudar(m);
    const erros = validarAmbientes(m, TIPOS());
    assert.ok(erroCom(erros, ...partes), `esperado erro com ${JSON.stringify(partes)}; veio ${JSON.stringify(erros)}`);
  });
}

test("caminhos: pasta oculta e nome com espaço ou acento são aceitos", () => {
  for (const caminho of ["C:/hq", "D:/Meus Projetos/sede", "C:/.agentes/hq", "C:/estúdio/a.b"]) {
    const m = MANIFESTO();
    Object.assign(m.caminhos, { sede: caminho, ambientes: caminho });
    assert.deepEqual(validarAmbientes(m, TIPOS()), [], caminho);
  }
});

test("validar chama validarAmbientes (o erro de ambiente aparece no validador)", () => {
  const m = MANIFESTO();
  amb(m, "webshop").pasta = "..";
  assert.ok(erroCom(validar(m, SEDE), "ambiente webshop", "pasta"));
});

test("validarAmbientes aceita a equipe de teste", () => {
  assert.deepEqual(validarAmbientes(comEquipe(MANIFESTO()), TIPOS(), SEDE), []);
});

test("papeisDoAmbiente devolve maestro e os membros na ordem da equipe", () => {
  const m = comEquipe(MANIFESTO());
  assert.deepEqual(papeisDoAmbiente(amb(m, "webshop")), ["maestro", "lider-x", "membro-x", "revisor-x"]);
});

test("papeisDoAmbiente omite membros parados", () => {
  const m = comEquipe(MANIFESTO());
  const ambiente = amb(m, "webshop");
  ambiente.equipe[1].parado = PARADO;
  assert.deepEqual(papeisDoAmbiente(ambiente), ["maestro", "lider-x", "revisor-x"]);
});

test("paradosDoAmbiente devolve os membros parados em ordem, ou lista vazia sem equipe", () => {
  const m = comEquipe(MANIFESTO());
  const ambiente = amb(m, "webshop");
  const [, membro, revisor] = ambiente.equipe;
  membro.parado = PARADO;
  revisor.parado = "Aguardando revisão.";
  assert.deepEqual(paradosDoAmbiente(ambiente), [membro, revisor]);
  assert.deepEqual(paradosDoAmbiente({}), []);
});

const AREA_EXIGE_PASTAS = 'modo_agy "area" exige pastas';
const AREA_RESTRITA = 'modo_agy "area" não vale em revisor nem em so_leitura';

for (const [nome, mudar, esperado, indice = 1] of [
  ["aceita com pastas", () => {}],
  ["recusa sem pastas", (membro) => { delete membro.pastas; }, AREA_EXIGE_PASTAS],
  ["recusa pastas vazias", (membro) => { membro.pastas = []; }, AREA_EXIGE_PASTAS],
  ["recusa MCPs", (membro) => { membro.mcps = ["workspace-sheets"]; }, 'modo_agy "area" não aceita mcps'],
  ["aceita parado sem pastas", (membro) => { membro.parado = PARADO; delete membro.pastas; }],
  ["recusa só leitura", (membro) => { membro.so_leitura = true; }, AREA_RESTRITA],
  ["recusa revisor", (membro) => { delete membro.so_leitura; }, AREA_RESTRITA, 2],
  ["recusa Codex", (membro) => Object.assign(membro, {
    fornecedor: "codex", modelo: "gpt-6.2-sol", esforco: "high",
  }), "modo_agy só vale em membro do Antigravity"],
  ["recusa auto", (membro) => { membro.modo_agy = "auto"; }, MODO_AGY],
]) {
  test(`modo_agy area: ${nome}`, () => {
    const m = comEquipe(MANIFESTO());
    const membro = antigravity(amb(m, "webshop").equipe[indice]);
    membro.modo_agy = "area";
    mudar(membro);
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    if (esperado) assert.ok(erroCom(erros, `membro ${membro.id}`, esperado), JSON.stringify(erros));
    else assert.deepEqual(erros, []);
  });
}

// O membro com acesso ao Google não pode enxergar o que é de outro.
for (const [alvo, pastaAlvo, configurar] of [
  ["membro git", "repos/rotina", (a, m) => { Object.assign(m, { git: true, pastas: ["repos/rotina"] }); }],
  ["membro Codex sem git", "automacao/rotina", (a, m) => { m.pastas = ["automacao/rotina"]; }],
  ["pasta só do Claude", "privado/notas", (a) => { a.pastas_so_claude = ["privado/notas"]; }],
  ["membro Antigravity em plan", "equipe/docs", (a, m, r) => { r.pastas = ["equipe/docs"]; }],
]) {
  for (const [caso, pasta] of [
    ["é igual à pasta", pastaAlvo.toUpperCase().replaceAll("/", "\\")],
    ["contém a pasta", pastaAlvo.split("/")[0].toUpperCase()],
    ["fica dentro da pasta", `${pastaAlvo}/agenda`],
  ]) {
    const aceita = alvo === "membro Antigravity em plan" && caso === "fica dentro da pasta";
    test(`modo google ${aceita ? "aceita" : "recusa"} pasta que ${caso} de ${alvo}`, () => {
      const m = comEquipe(MANIFESTO());
      const a = amb(m, "webshop");
      const [, membro, revisor] = a.equipe;
      configurar(a, membro, revisor);
      a.equipe.push(Object.assign(antigravity({ ...membro }), {
        id: "agenda-x", nome: "Agenda X", git: undefined,
        modo_agy: "google", mcps: ["workspace-sheets"], pastas: [pasta],
      }));
      const erros = validarAmbientes(m, TIPOS(), SEDE);
      if (aceita) {
        assert.deepEqual(erros, []);
        return;
      }
      assert.ok(erroCom(erros, "membro agenda-x", 'modo_agy "google"', pastaAlvo),
        `esperado conflito de ${pasta} com ${pastaAlvo}; vieram ${JSON.stringify(erros)}`);
    });
  }
}

test("validarAmbientes recusa pasta que contém um item só do Claude", () => {
  const m = comEquipe(MANIFESTO());
  const a = amb(m, "webshop");
  a.pastas_so_claude = ["arquivo/sigiloso"];
  antigravity(a.equipe[1]).pastas = ["ARQUIVO"];
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.ok(erroCom(erros, "membro membro-x", "arquivo/sigiloso", "só do Claude"), JSON.stringify(erros));
});

test("validarAmbientes recusa id de membro git com prefixo de produto do ambiente", () => {
  const m = comEquipe(MANIFESTO());
  const a = amb(m, "webshop");
  const produto = a.produtos[0].id;
  const [, membro] = a.equipe;
  Object.assign(membro, { id: `${produto}-rotina`, git: true });
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.ok(erroCom(erros, `membro ${membro.id}`, "prefixo", produto, ".areas"), JSON.stringify(erros));
});

const EQUIPE_VALIDA = [
  ["Codex parado sem pastas", (a, l, m) => { m.parado = PARADO; delete m.pastas; }],
  ["Antigravity parado sem pastas", (a, l, m) => { antigravity(m); m.parado = PARADO; delete m.pastas; }],
  ["líder parado com subordinado e revisor parados", (a) => { for (const membro of a.equipe) membro.parado = PARADO; }],
  ["git true em Codex", (a, l, m) => { m.git = true; }],
  ["Codex em a e ab", (a, l, m) => { m.pastas = ["a"]; a.equipe.push({ ...m, id: "outro-codex", pastas: ["ab"] }); }],
  ["modo google com workspace-sheets", (a, l, m) => {
    Object.assign(antigravity(m), { modo_agy: "google", mcps: ["workspace-sheets"] });
  }],
  ["Antigravity em fontes-extras com fontes só do Claude", (a, l, m) => {
    a.pastas_so_claude = ["fontes"];
    antigravity(m).pastas = ["fontes-extras"];
  }],
];

for (const [nome, mudar] of EQUIPE_VALIDA) {
  test(`validarAmbientes aceita ${nome}`, () => {
    const m = comEquipe(MANIFESTO());
    const ambiente = amb(m, "webshop");
    mudar(ambiente, ...ambiente.equipe);
    assert.deepEqual(validarAmbientes(m, TIPOS(), SEDE), []);
  });
}

const SOBREPOSICAO_CODEX = "pasta do Codex igual ou dentro da de outro membro do Codex";

function comCodexNaMesmaPasta(idAmbiente) {
  const m = comEquipe(MANIFESTO());
  const ambiente = amb(m, "webshop");
  ambiente.id = idAmbiente;
  const membro = ambiente.equipe[1];
  ambiente.equipe.push({ ...membro, id: "outro-codex", nome: "Outro Codex" });
  m.ambientes = [ambiente];
  m.produtos = m.produtos.filter((p) => ambiente.produtos.some(({ id }) => id === p.id));
  return m;
}

// "constructor" é nome de propriedade de todo objeto: não pode mudar o resultado de nenhuma regra.
for (const idAmbiente of ["webshop", "constructor"]) {
  test(`validarAmbientes recusa dois Codex na mesma pasta em ${idAmbiente}`, () => {
    const erros = validarAmbientes(comCodexNaMesmaPasta(idAmbiente), TIPOS(), SEDE);
    assert.deepEqual(erros, [
      `membro membro-x: ${SOBREPOSICAO_CODEX}`,
      `membro outro-codex: ${SOBREPOSICAO_CODEX}`,
    ]);
  });
}

test("validarAmbientes recusa Codex dentro de pasta só do Claude, um erro por membro", () => {
  const m = comCodexNaMesmaPasta("webshop");
  m.ambientes[0].pastas_so_claude = ["scripts"];
  assert.deepEqual(validarAmbientes(m, TIPOS(), SEDE).filter((erro) => erro.includes("só do Claude")), [
    "membro membro-x: pastas dentro de scripts, que é só do Claude",
    "membro outro-codex: pastas dentro de scripts, que é só do Claude",
  ]);
});

for (const [primeira, segunda] of [["scripts", "Scripts/"], ["a", "a/b"], ["A\\B", "a/b/c"]]) {
  test(`validarAmbientes acusa os dois Codex em ${primeira} e ${segunda}`, () => {
    const m = comEquipe(MANIFESTO());
    const { equipe } = amb(m, "webshop");
    const membro = equipe[1];
    membro.pastas = [primeira];
    equipe.push({ ...membro, id: "outro-codex", pastas: [segunda], parado: PARADO });
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    for (const id of [membro.id, "outro-codex"]) {
      const mensagem = `membro ${id}: ${SOBREPOSICAO_CODEX}`;
      assert.ok(erros.includes(mensagem), `esperado ${mensagem}; veio ${JSON.stringify(erros)}`);
    }
  });
}

for (const pasta of ['a"b', "a%b", "a$b", "a`b", "a!b"]) {
  test(`PASTA_PROIBIDA detecta ${pasta}`, () => {
    assert.ok(PASTA_PROIBIDA.test(pasta), `esperado caminho proibido: ${pasta}`);
  });
  test(`segmentoValido recusa ${pasta}`, () => {
    assert.equal(segmentoValido(pasta), false, `esperado segmento inválido: ${pasta}`);
  });
}

test("filtros de pasta aceitam espaços e &", () => {
  for (const pasta of ["Loja & Cia", "Agent Studio/x"]) assert.equal(PASTA_PROIBIDA.test(pasta), false, pasta);
  assert.ok(segmentoValido("Loja & Cia"));
  const m = MANIFESTO();
  m.caminhos.ambientes = "C:/agent studio/ambientes";
  assert.deepEqual(validarAmbientes(m, TIPOS()), []);
});

// data e data/raw valem em qualquer nível, não só no começo do caminho.
for (const pasta of ["data", "data/", "data/raw", "loja/data", "loja/data/raw", "loja\\data\\raw\\x",
  "LOJA/DATA/RAW", "C:/x", "../x", "a/.b"]) {
  test(`PASTA_PROIBIDA detecta o caminho ${pasta}`, () => {
    assert.ok(PASTA_PROIBIDA.test(pasta), `esperado caminho proibido: ${pasta}`);
  });
}

for (const pasta of ["data/processed", "loja/data/processed", "loja/docs", "database", "loja/data/rawish", "planilhas"]) {
  test(`PASTA_PROIBIDA aceita o caminho ${pasta}`, () => {
    assert.equal(PASTA_PROIBIDA.test(pasta), false, `esperado caminho permitido: ${pasta}`);
  });
}

test("validarAmbientes recusa Codex em data/processed de subpasta", () => {
  const m = comEquipe(MANIFESTO());
  const [, membro] = amb(m, "webshop").equipe;
  membro.pastas = ["loja/data/processed"];
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.ok(erroCom(erros, "membro membro-x: pastas contém caminho inválido"), JSON.stringify(erros));
});

test("validarAmbientes aceita data/raw de subpasta em pastas_so_claude e recusa o Antigravity que a contém", () => {
  const m = comEquipe(MANIFESTO());
  const a = amb(m, "webshop");
  a.pastas_so_claude = ["loja/data/raw"];
  antigravity(a.equipe[1]).pastas = ["loja"];
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.equal(erroCom(erros, "ambiente webshop: pastas_so_claude"), false, JSON.stringify(erros));
  assert.ok(erroCom(erros, "membro membro-x", "contêm loja/data/raw, que é só do Claude"), JSON.stringify(erros));
});

// Contornos do veto a data/raw. O membro-x da equipe de teste é do Codex.
function errosComPasta(fornecedor, pasta, pastasSoClaude) {
  const m = comEquipe(MANIFESTO());
  const a = amb(m, "webshop");
  const [, membro] = a.equipe;
  if (fornecedor === "antigravity") antigravity(membro);
  membro.pastas = [pasta];
  if (pastasSoClaude) a.pastas_so_claude = pastasSoClaude;
  return validarAmbientes(m, TIPOS(), SEDE);
}
const PASTA_INVALIDA = "membro membro-x: pastas contém caminho inválido";

for (const pasta of ["loja\\data\\processed", "LOJA/DATA/PROCESSED"]) {
  test(`contorno do veto: Codex recusado em ${pasta}`, () => {
    const erros = errosComPasta("codex", pasta);
    assert.ok(erroCom(erros, PASTA_INVALIDA), JSON.stringify(erros));
  });
}
test("contorno do veto: Codex aceito em loja/database", () => {
  assert.deepEqual(errosComPasta("codex", "loja/database"), []);
});

test("contorno do veto: Antigravity aceito em loja/data/processed", () => {
  assert.deepEqual(errosComPasta("antigravity", "loja/data/processed"), []);
});

for (const pasta of ["C:/x", "/x", "../x", "a/.b", "a$b", "loja/data/raw/", "loja/$raw", "data//raw"]) {
  test(`contorno do veto: pastas_so_claude recusa ${pasta}`, () => {
    const m = comEquipe(MANIFESTO());
    amb(m, "webshop").pastas_so_claude = [pasta];
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    assert.ok(erroCom(erros, "ambiente webshop: pastas_so_claude"), JSON.stringify(erros));
  });
}

for (const fornecedor of ["codex", "antigravity"]) {
  for (const pasta of ["loja/data//raw", "loja/data ", "loja/data."]) {
    test(`contorno do veto: ${fornecedor} recusado em ${JSON.stringify(pasta)}`, () => {
      const erros = errosComPasta(fornecedor, pasta);
      assert.ok(erroCom(erros, PASTA_INVALIDA), JSON.stringify(erros));
    });
  }
}

test("contorno do veto: Codex em loja recusado com loja/data/raw só do Claude", () => {
  const erros = errosComPasta("codex", "loja", ["loja/data/raw"]);
  assert.ok(erroCom(erros, "membro membro-x", "contêm loja/data/raw, que é só do Claude"), JSON.stringify(erros));
});

const REGRAS_EQUIPE = [
  ["motivo de parado vazio", (a, l, m) => { m.parado = ""; }, ["membro membro-x: parado precisa ser texto não vazio"]],
  ["líder parado com subordinado ativo", (a, l, m, r) => { l.parado = r.parado = PARADO; },
    ["membro lider-x: líder parado com membro ativo"]],
  ["reports_to de ativo apontando para líder parado", (a, l, m, r) => { l.parado = r.parado = PARADO; },
    ["membro membro-x: reports_to aponta para líder parado"]],
  ["chamado_por de revisor ativo apontando para líder parado", (a, l, m) => { l.parado = m.parado = PARADO; },
    ["membro revisor-x: chamado_por com líder parado"]],
  ["líder parado chamado apenas por revisor ativo", (a, l, m) => { l.parado = m.parado = PARADO; },
    ["membro lider-x: líder parado com membro ativo"]],
  ["git true em Antigravity", (a, l, m) => { antigravity(m).git = true; }, ["membro membro-x: git só aceita true em membro do Codex"]],
  ["git como texto em Codex", (a, l, m) => { m.git = "sim"; }, ["membro membro-x: git só aceita true em membro do Codex"]],
  ["modo google sem mcps", (a, l, m) => { antigravity(m).modo_agy = "google"; }, [`membro membro-x: ${AGY_GOOGLE}`]],
  ["modo google com lista de mcps vazia", (a, l, m) => {
    Object.assign(antigravity(m), { modo_agy: "google", mcps: [] });
  }, [`membro membro-x: ${AGY_GOOGLE}`]],
  ...[["context7"], ["workspace-sheets", "context7"]].map((mcps) => [
    `modo google com ${mcps.join(" e ")}`,
    (a, l, m) => { Object.assign(antigravity(m), { modo_agy: "google", mcps }); },
    [`membro membro-x: ${AGY_GOOGLE}`],
  ]),
  ["modo google em revisor", (a, l, m, r) => {
    Object.assign(r, { modo_agy: "google", mcps: ["workspace-sheets"] });
  }, [`membro revisor-x: ${AGY_GOOGLE}`]],
  ...["fontes", "fontes/sigilosas", "Fontes\\sigilosas"].map((pasta) => [
    `Antigravity em ${pasta} só do Claude`,
    (a, l, m) => { a.pastas_so_claude = ["fontes"]; antigravity(m).pastas = [pasta]; },
    ["membro membro-x: pastas dentro de fontes, que é só do Claude"],
  ]),
  ["Codex parado dentro de pasta só do Claude", (a, l, m) => {
    a.pastas_so_claude = ["fontes"];
    Object.assign(m, { parado: PARADO, pastas: ["fontes/x"] });
  }, ["membro membro-x: pastas dentro de fontes, que é só do Claude"]],
  ["pastas_so_claude com ../x", (a) => { a.pastas_so_claude = ["../x"]; }, ["ambiente webshop: pastas_so_claude"]],
  ["pastas_so_claude vazia", (a) => { a.pastas_so_claude = []; }, ["ambiente webshop: pastas_so_claude"]],
  ["equipe vazia", (a) => { a.equipe = []; }, ["equipe precisa ser uma lista não vazia"]],
  ["id inválido", (a, l) => { l.id = "Lider X"; }, ["membro Lider X: id"]],
  ...["aux", "nul", "com1"].map((id) => [`id ${id}, que o Windows reserva`, (a, l, m) => { m.id = id; }, [`membro ${id}: id`]]),
  ["id repetido", (a, l, m) => { m.id = l.id; }, ["membro lider-x: id repetido"]],
  ["id maestro", (a, l, m) => { m.id = "maestro"; }, ["membro maestro: maestro é reservado"]],
  ["chefe inexistente", (a, l, m) => { m.reports_to = "fantasma"; }, ["membro membro-x: reports_to"]],
  ["líder no Codex", (a, l, m) => {
    Object.assign(l, { fornecedor: m.fornecedor, modelo: m.modelo, esforco: m.esforco, fallback: m.fallback, pastas: m.pastas });
  }, ["membro lider-x: líder precisa ser do Claude"]],
  ["delegação por não líder", (a, l, m) => { m.delega = true; }, ["membro membro-x: delega só para líder"]],
  ["departamento diferente do líder", (a, l, m) => {
    a.departamentos.push("outro");
    m.departamento = "outro";
  }, ["membro membro-x: departamento"]],
  ["departamento fora da lista", (a, l) => { l.departamento = "outro"; }, ["membro lider-x: departamento"]],
  ["revisor sem chamado_por", (a, l, m, r) => { delete r.chamado_por; }, ["membro revisor-x: chamado_por"]],
  ["revisor chamado por não líder", (a, l, m, r) => { r.chamado_por = [m.id]; }, ["membro revisor-x: chamado_por"]],
  ["Codex sem pasta", (a, l, m) => { delete m.pastas; }, ["membro membro-x: pastas"]],
  ["Codex com duas pastas", (a, l, m) => { m.pastas.push("docs"); }, ["membro membro-x: pastas"]],
  ["Perplexity com pasta", (a, l, m) => {
    Object.assign(m, { fornecedor: "perplexity", modelo: "research-deep", esforco: null });
  }, ["membro membro-x: pastas"]],
  ...["data/raw", "DATA\\Raw\\x", ".env", ".claude", ".cache", "scripts/.cache", "../fora", "C:/x", "."].map((pasta) => [
    `pasta proibida ${pasta}`, (a, l, m) => { m.pastas = [pasta]; }, ["membro membro-x: pastas"],
  ]),
  // O Codex edita e copia a pasta dele; nada de data/ para ele.
  ["codex em data/processed", (a, l, m) => { m.pastas = ["data/processed"]; }, ["membro membro-x: pastas"]],
  ["codex em DATA\\processed", (a, l, m) => { m.pastas = ["DATA\\processed"]; }, ["membro membro-x: pastas"]],
  ["restrições vazias", (a, l) => { l.restricoes = ""; }, ["membro lider-x: restricoes"]],
  ["modo_agy inválido", (a, l, m, r) => { r.modo_agy = "auto"; }, [`membro revisor-x: ${MODO_AGY}`]],
  // Revisor só lê, roda em plan e é do Antigravity, outra IA que a de quem escreve.
  ["revisor sem so_leitura", (a, l, m, r) => { delete r.so_leitura; }, ["membro revisor-x: revisor precisa de so_leitura"]],
  ["revisor do Antigravity sem modo plan", (a, l, m, r) => { delete r.modo_agy; }, ["membro revisor-x: revisor precisa de so_leitura"]],
  ["membro do Antigravity sem modo", (a, l, m) => { antigravity(m); delete m.modo_agy; }, [`membro membro-x: ${MODO_AGY}`]],
  ["revisor fora do Antigravity", (a, l, m, r) => { Object.assign(r, { fornecedor: "codex", modelo: "gpt-6.2-sol", esforco: "high", pastas: ["scripts"] }); delete r.modo_agy; }, ["membro revisor-x: revisor precisa ser do Antigravity"]],
  ...["data", "DATA/", "data/x$(whoami)", "docs`x`", "docs!x", "docs$HOME"].map((p) => [`pastas com ${p}`, (a, l, m) => { m.pastas = [p]; }, ["membro membro-x: pastas"]]),
  ["modo_agy em Codex", (a, l, m) => { m.modo_agy = "plan"; }, ["membro membro-x: modo_agy"]],
  ["perfil inexistente", (a, l) => { l.perfil = "papeis/ambientes/webshop/inexistente.md"; }, ["membro lider-x: perfil inexistente"]],
  ["Codex sem fallback", (a, l, m) => { delete m.fallback; }, ["membro membro-x: fornecedor externo exige fallback"]],
  ["fallback com reserva nula", (a, l, m) => { m.fallback = [null]; }, ["membro membro-x: fallback"]],
  ["Perplexity como ferramenta do Codex", (a, l, m) => { m.leitura_mcp = ["mcp__research-connector__search"]; }, ["membro membro-x:", "Toda IA é um papel, não uma ferramenta"]],
  ["regra vazia", (a) => { a.regras = [""]; }, ["ambiente webshop: regras"]],
  ["id de departamento inválido", (a) => { a.departamentos.push("Dep X"); }, ["ambiente webshop: departamentos"]],
  ["líder subordinado a outro membro", (a, l, m, r) => { l.reports_to = r.id; }, ["membro lider-x: reports_to"]],
  ["líder sem delegação", (a, l) => { delete l.delega; }, ["membro lider-x: delega"]],
  ["chamado_por fora de revisor", (a, l, m) => { m.chamado_por = [l.id]; }, ["membro membro-x: chamado_por"]],
  ["Antigravity sem pasta", (a, l, m, r) => { r.pastas = []; }, ["membro revisor-x: pastas"]],
  ["pasta com segmento inválido", (a, l, m) => { m.pastas = ["scripts/CON"]; }, ["membro membro-x: pastas"]],
  ["so_leitura falso", (a, l, m, r) => { r.so_leitura = false; }, ["membro revisor-x: so_leitura"]],
  ["pendência vazia", (a, l) => { l.pendencias = [" "]; }, ["membro lider-x: pendencias"]],
];

for (const [nome, mudar, partes] of REGRAS_EQUIPE) {
  test(`validarAmbientes recusa equipe com ${nome}`, () => {
    const m = comEquipe(MANIFESTO());
    const ambiente = amb(m, "webshop");
    mudar(ambiente, ...ambiente.equipe);
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    assert.ok(erroCom(erros, ...partes), `esperado erro com ${JSON.stringify(partes)}; veio ${JSON.stringify(erros)}`);
  });
}

test("validarAmbientes recusa equipe com id de papel global", () => {
  const m = comEquipe(MANIFESTO());
  m.papeis.push({ id: "membro-x" });
  assert.ok(erroCom(validarAmbientes(m, TIPOS(), SEDE), "membro membro-x: colide com papel global"));
});

test("validarAmbientes recusa regras e departamentos em ambiente sem equipe", () => {
  const m = MANIFESTO();
  const loja = amb(m, "webshop");
  delete loja.equipe;
  Object.assign(loja, { regras: ["Só no ambiente."], departamentos: ["dep"] });
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.ok(erroCom(erros, "ambiente webshop: regras"), JSON.stringify(erros));
  assert.ok(erroCom(erros, "ambiente webshop: departamentos"), JSON.stringify(erros));
});

test("validarAmbientes recusa crase e quebra de linha nas regras e no nome do ambiente", () => {
  for (const [campo, valor] of [["regras", ["linha um\nlinha dois"]], ["regras", ["com `crase`"]], ["regras", ["com \r retorno"]], ["nome", "Web\nShop"], ["nome", "Web`Shop"]]) {
    const m = MANIFESTO();
    Object.assign(amb(m, "webshop"), { [campo]: valor });
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    assert.ok(erroCom(erros, "ambiente webshop: regras e nome não aceitam crase nem quebra de linha"), `${campo}: ${JSON.stringify(erros)}`);
  }
  const m = MANIFESTO();
  Object.assign(amb(m, "webshop"), { regras: ['Com "aspas" e & e $ sem crase.'] });
  assert.ok(!erroCom(validarAmbientes(m, TIPOS(), SEDE), "não aceitam crase"));
});

// Produto na raiz do ambiente, sem pasta própria: exige um desenho escrito em docs/.
function comProdutoNaRaiz(m) {
  const produto = amb(m, "webshop").produtos[0];
  delete produto.pasta;
  Object.assign(produto, { na_raiz: true, desenho: DESENHO });
  return produto;
}

test("validarAmbientes aceita produto único na raiz com desenho existente", () => {
  const raiz = mkdtempSync(join(tmpdir(), "desenho-"));
  cpSync(join(SEDE, "papeis"), join(raiz, "papeis"), { recursive: true });
  mkdirSync(join(raiz, "docs"));
  writeFileSync(join(raiz, DESENHO), "# Desenho\n");
  const m = MANIFESTO();
  comProdutoNaRaiz(m);
  assert.deepEqual(validarAmbientes(m, TIPOS(), raiz), []);
});

const REGRAS_PRODUTO_NA_RAIZ = [
  ["com pasta", (p) => { p.pasta = "Loja"; }, "na_raiz"],
  ["com mais de um produto", (p, a) => { a.produtos.push({ id: "vitrine", nome: "Vitrine", pasta: "vitrine" }); }, "na_raiz"],
  ["sem desenho", (p) => { delete p.desenho; }, "desenho"],
  ["com desenho fora de docs", (p) => { p.desenho = "../x.md"; }, "desenho"],
  ["com desenho inexistente", (p) => { p.desenho = "docs/inexistente.md"; }, "desenho"],
  ["com desenho em produto com pasta", (p) => { delete p.na_raiz; p.pasta = "loja"; }, "desenho"],
];

for (const [nome, mudar, campo] of REGRAS_PRODUTO_NA_RAIZ) {
  test(`validarAmbientes recusa produto na raiz ${nome}`, () => {
    const m = MANIFESTO();
    mudar(comProdutoNaRaiz(m), amb(m, "webshop"));
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    assert.ok(erroCom(erros, `produto loja: ${campo}`), JSON.stringify(erros));
  });
}

test("validar confere no disco o desenho e o perfil de ambiente", () => {
  const m = comEquipe(MANIFESTO());
  comProdutoNaRaiz(m).desenho = "docs/inexistente.md";
  amb(m, "webshop").equipe[0].perfil = "papeis/ambientes/webshop/inexistente.md";
  const erros = validar(m, SEDE);
  assert.ok(erroCom(erros, "produto loja: desenho"), JSON.stringify(erros));
  assert.ok(erroCom(erros, "membro lider-x: perfil inexistente"), JSON.stringify(erros));
});

test("validarAmbientes recusa motivo vazio de produto parado", () => {
  const m = MANIFESTO();
  m.produtos.find((p) => p.id === "boletim").parado = "";
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.ok(erroCom(erros, "produto boletim: parado"), JSON.stringify(erros));
});

test("validarAmbientes recusa produto parado presente em ambiente", () => {
  const m = MANIFESTO();
  m.produtos.find((p) => p.id === "boletim").parado = "pausado pelo fundador";
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.ok(erroCom(erros, "produto boletim: parado"), JSON.stringify(erros));
});

test("validarAmbientes aceita produto parado fora de todo ambiente e exige vínculo se voltar a ficar ativo", () => {
  const m = MANIFESTO();
  const produto = { id: "vitrine", nome: "Vitrine", tipo: "loja-virtual", parado: "pausado pelo fundador" };
  m.produtos.push(produto);
  assert.deepEqual(validarAmbientes(m, TIPOS(), SEDE), []);
  delete produto.parado;
  const erros = validarAmbientes(m, TIPOS(), SEDE);
  assert.ok(erroCom(erros, "produto vitrine", "não está em nenhum ambiente"), JSON.stringify(erros));
});

// O ambiente que administra muda a configuração dos outros e não atende produto.
test("validarAmbientes: o ambiente que administra só tem o produto da sede", () => {
  const ERRO = "administra só aceita o produto da sede em produtos";
  assert.ok(!erroCom(validarAmbientes(MANIFESTO(), TIPOS(), SEDE), "ambiente platform", ERRO));
  const m = MANIFESTO();
  amb(m, "platform").produtos.push({ id: "outro", nome: "Outro", pasta: "outro" });
  assert.ok(erroCom(validarAmbientes(m, TIPOS(), SEDE), "ambiente platform", ERRO));
});

test("validarAmbientes: administra só aceita true, com equipe, e em um só ambiente", () => {
  const ERRO = "administra só aceita true, em ambiente com equipe";
  const falso = MANIFESTO();
  amb(falso, "platform").administra = "sim";
  assert.ok(erroCom(validarAmbientes(falso, TIPOS(), SEDE), "ambiente platform", ERRO));
  const semEquipe = MANIFESTO();
  delete amb(semEquipe, "platform").equipe;
  assert.ok(erroCom(validarAmbientes(semEquipe, TIPOS(), SEDE), "ambiente platform", ERRO));
  const dois = MANIFESTO();
  amb(dois, "webshop").administra = true;
  assert.ok(erroCom(validarAmbientes(dois, TIPOS(), SEDE), "só um ambiente pode ter administra (webshop, platform)"));
});

test("sem_git e raiz_real_liberada só aceitam true", () => {
  const m = MANIFESTO();
  amb(m, "webshop").sem_git = true;
  assert.deepEqual(validarAmbientes(m, TIPOS(), SEDE), []);
  for (const campo of ["sem_git", "raiz_real_liberada"]) {
    const ruim = MANIFESTO();
    amb(ruim, "webshop")[campo] = false;
    assert.ok(erroCom(validarAmbientes(ruim, TIPOS(), SEDE), `ambiente webshop: ${campo} só aceita true`), campo);
  }
});

// As duas permissões extras do ambiente que administra são propriedades do membro, não exceções escritas no código.
for (const [rotulo, id, idMembro, valor, campo] of [
  ["commit_na_sede em quem não é líder", "platform", "porteiro", true, "commit_na_sede"],
  ["commit_na_sede fora do ambiente que administra", "webshop", "gerente-da-loja", true, "commit_na_sede"],
  ["commit_na_sede diferente de true", "platform", "lider-da-plataforma", "sim", "commit_na_sede"],
  ["so_junta em quem não é do Copilot", "platform", "automatizador", true, "so_junta"],
  ["so_junta fora do ambiente que administra", "webshop", "dev-checkout", true, "so_junta"],
  ["so_junta falso", "platform", "porteiro", false, "so_junta"],
]) {
  test(`validarAmbientes recusa ${rotulo}`, () => {
    const m = MANIFESTO();
    amb(m, id).equipe.find((p) => p.id === idMembro)[campo] = valor;
    const erros = validarAmbientes(m, TIPOS(), SEDE);
    assert.ok(erroCom(erros, `membro ${idMembro}: ${campo}`), JSON.stringify(erros));
  });
}

test("tema_da_pesquisa só vale como texto em papel do Perplexity", () => {
  const ERRO = "tema_da_pesquisa só vale como texto, em papel do Perplexity";
  const fora = MANIFESTO();
  amb(fora, "newsroom").equipe.find((p) => p.id === "editor-chefe").tema_da_pesquisa = "assunto";
  assert.ok(erroCom(validarAmbientes(fora, TIPOS(), SEDE), "membro editor-chefe", ERRO));
  const vazio = MANIFESTO();
  amb(vazio, "newsroom").equipe.find((p) => p.id === "reporter-de-pesquisa").tema_da_pesquisa = " ";
  assert.ok(erroCom(validarAmbientes(vazio, TIPOS(), SEDE), "membro reporter-de-pesquisa", ERRO));
});
