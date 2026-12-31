// Papéis de um ambiente, sem efeito no import (não lê o manifesto), para o portão (capacidade.mjs), o registro
// (registro.mjs) e o validador (manifesto.mjs) usarem a mesma regra.

// Lista de ids de um ambiente: o maestro e a equipe ativa.
export function papeisDoAmbiente(amb) {
  return ["maestro", ...(amb?.equipe ?? []).filter((m) => m.parado === undefined).map((m) => m.id)];
}

export function paradosDoAmbiente(amb) {
  return Array.isArray(amb?.equipe) ? amb.equipe.filter((m) => m.parado !== undefined) : [];
}

// Os ids de membro se repetem entre ambientes (há um "revisor" em cada um), então a chave é o par ambiente+id. Sem
// ambiente, só o papel global (o maestro); com ele, o membro da equipe. Papel retirado (papeis_retirados) não é lido
// aqui: não passa no portão nem no registro.
export function papelNoAmbiente(m, id, ambiente) {
  const global = (m.papeis ?? []).find((p) => p.id === id);
  if (ambiente === undefined) {
    if (global) return global;
    const com = (m.ambientes ?? []).filter((a) => (a.equipe ?? []).some((x) => x.id === id)).map((a) => a.id);
    throw new Error(`papel desconhecido: ${id}${com.length ? ` (é membro de equipe: use --ambiente ${com.join(", ")})` : ""}`);
  }
  const amb = (m.ambientes ?? []).find((a) => a.id === ambiente);
  if (!amb) throw new Error(`ambiente desconhecido: ${ambiente} (ambientes: ${(m.ambientes ?? []).map((a) => a.id).join(", ")})`);
  const lista = papeisDoAmbiente(amb);
  if (!lista.includes(id)) throw new Error(`papel ${id} não é do ambiente ${ambiente} (papéis: ${lista.join(", ")})`);
  const p = id === "maestro" ? global : amb.equipe.find((x) => x.id === id);
  if (!p) throw new Error(`papel ${id} do ambiente ${ambiente} não está no manifesto`);
  return p;
}
