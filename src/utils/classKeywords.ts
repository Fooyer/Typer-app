// Catalog of the class-definition keywords per member category, as the Studio Inspector shows
// them, plus the pure helpers that turn a member's keyword list into property-grid rows and a
// grid edit back into a keyword list.
import { hasKeyword, removeKeyword, setKeyword } from "./udlEdit";
import type { UdlKeyword, UdlMemberKind } from "./udlClass";

export type KeywordType = "boolean" | "enum" | "string" | "number" | "list" | "class";

export interface KeywordSpec {
  name: string;
  type: KeywordType;
  values?: string[];
  default?: string;
  description: string;
}

export type KeywordCategory =
  | "Class"
  | "ForeignKey"
  | "Index"
  | "Method"
  | "Parameter"
  | "Projection"
  | "Property"
  | "Query"
  | "Trigger"
  | "Storage"
  | "XData";

export const CATEGORIES: KeywordCategory[] = [
  "Class",
  "ForeignKey",
  "Index",
  "Method",
  "Parameter",
  "Projection",
  "Property",
  "Query",
  "Trigger",
  "Storage",
  "XData",
];

const b = (name: string, description: string, def?: string): KeywordSpec => ({
  name,
  type: "boolean",
  description,
  ...(def ? { default: def } : {}),
});
const e = (name: string, values: string[], description: string, def?: string): KeywordSpec => ({
  name,
  type: "enum",
  values,
  description,
  ...(def ? { default: def } : {}),
});
const s = (name: string, description: string, def?: string): KeywordSpec => ({
  name,
  type: "string",
  description,
  ...(def ? { default: def } : {}),
});
const n = (name: string, description: string, def?: string): KeywordSpec => ({
  name,
  type: "number",
  description,
  ...(def ? { default: def } : {}),
});
const l = (name: string, description: string): KeywordSpec => ({ name, type: "list", description });
const c = (name: string, description: string): KeywordSpec => ({ name, type: "class", description });

const SOAP_BINDING = ["document", "rpc"];
const SOAP_USE = ["literal", "encoded"];
const LANGS = ["objectscript", "cache", "tsql", "ispl", "basic", "mvbasic", "python"];
const SQL_CATEGORIES = [
  "STRING",
  "NAME",
  "DATE",
  "INTEGER",
  "NUMERIC",
  "TIME",
  "TIMESTAMP",
  "DOUBLE",
  "FMDATE",
  "MVDATE",
  "POSIXTIME",
];
const FK_ACTIONS = ["noaction", "cascade", "setdefault", "setnull"];

const CLASS_KEYWORDS: KeywordSpec[] = [
  b("Abstract", "A classe e abstrata: nao pode ser instanciada nem ter objetos criados diretamente."),
  e(
    "ClassType",
    ["persistent", "serial", "datatype", "index", "stream", "view", "donotuse"],
    "Define o tipo da classe (persistente, serial, tipo de dado, etc.), o que determina o comportamento de compilacao.",
  ),
  e(
    "ClientDataType",
    [
      "BIGINT",
      "BINARY",
      "BINARYSTREAM",
      "BOOLEAN",
      "CHARACTERSTREAM",
      "CURRENCY",
      "DATE",
      "DECIMAL",
      "DOUBLE",
      "FDATE",
      "FTIMESTAMP",
      "HANDLE",
      "INTEGER",
      "LIST",
      "LONGVARCHAR",
      "NUMERIC",
      "STATUS",
      "TIME",
      "TIMESTAMP",
      "VARCHAR",
    ],
    "Tipo de dado usado pelos clientes (Java, .NET) para esta classe de tipo de dado.",
  ),
  l("CompileAfter", "Lista de classes que devem ser compiladas antes desta."),
  b("DdlAllowed", "Permite que a classe seja criada, alterada ou removida por comandos DDL (CREATE/ALTER/DROP TABLE)."),
  l("DependsOn", "Lista de classes das quais esta depende na geracao de codigo; elas sao compiladas primeiro."),
  b("Deprecated", "Marca a classe como obsoleta, desencorajando seu uso."),
  b("Final", "A classe nao pode ter subclasses."),
  b("Hidden", "Oculta a classe do Navegador de Classes e de ferramentas de documentacao."),
  e("Inheritance", ["left", "right"], "Ordem de heranca multipla: pela esquerda ou pela direita.", "left"),
  e("Language", ["objectscript", "cache", "tsql", "ispl", "basic", "mvbasic", "python"], "Linguagem padrao dos metodos da classe.", "objectscript"),
  b("LegacyInstanceContext", "Gera o codigo de metodos de instancia com o contexto antigo (variavel %this) por compatibilidade."),
  b("NoExtent", "A classe persistente nao mantem extensao (extent): nao ha indice de extensao nem consulta a todos os objetos."),
  e(
    "OdbcType",
    [
      "BIGINT",
      "BINARY",
      "BIT",
      "CHAR",
      "DATE",
      "DECIMAL",
      "DOUBLE",
      "GUID",
      "INTEGER",
      "LONGVARBINARY",
      "LONGVARCHAR",
      "NUMERIC",
      "SMALLINT",
      "TIME",
      "TIMESTAMP",
      "TINYINT",
      "VARBINARY",
      "VARCHAR",
    ],
    "Tipo ODBC/SQL correspondente a esta classe de tipo de dado.",
  ),
  s("Owner", "Proprietario da classe, usado para verificar privilegios SQL."),
  b("ProcedureBlock", "Os metodos ObjectScript da classe sao compilados como blocos de procedimento (variaveis locais privadas).", "True"),
  c("PropertyClass", "Classe cujos parametros e metodos sao herdados por todas as propriedades desta classe."),
  b("ServerOnly", "A classe nao e projetada para clientes externos (Java, .NET)."),
  b("Sharded", "A tabela da classe e distribuida em shards (particionamento horizontal)."),
  e("SoapBindingStyle", SOAP_BINDING, "Estilo de binding SOAP dos metodos web da classe.", "document"),
  e("SoapBodyUse", SOAP_USE, "Codificacao do corpo SOAP dos metodos web da classe.", "literal"),
  e("SqlCategory", SQL_CATEGORIES, "Categoria SQL da classe de tipo de dado."),
  s("SqlRowIdName", "Nome do campo SQL que expoe o ID da linha."),
  b("SqlRowIdPrivate", "O campo de ID da linha fica oculto (nao e incluido em SELECT *)."),
  s("SqlTableName", "Nome da tabela SQL da classe, quando diferente do nome da classe."),
  s("StorageStrategy", "Nome da definicao de armazenamento padrao da classe."),
  b("System", "Classe de sistema (uso interno)."),
  s("ViewQuery", "Consulta SQL que define a visao quando ClassType e view."),
];

const PROPERTY_KEYWORDS: KeywordSpec[] = [
  l("Aliases", "Nomes alternativos pelos quais a propriedade tambem pode ser acessada."),
  b("Calculated", "O valor da propriedade e calculado e nao e armazenado na instancia."),
  e("Cardinality", ["one", "many", "parent", "children"], "Cardinalidade do relacionamento."),
  s("ClientName", "Nome da propriedade nas projecoes para clientes (Java, .NET)."),
  e("Collection", ["list", "array"], "Tipo de colecao da propriedade."),
  b("ComputeLocalOnly", "A propriedade computada e calculada apenas no objeto local, nao no servidor."),
  b("Deprecated", "Marca a propriedade como obsoleta."),
  b("Final", "A propriedade nao pode ser sobrescrita em subclasses."),
  b("Identity", "A propriedade e um campo de identidade (valor inteiro gerado automaticamente)."),
  s("InitialExpression", "Expressao ObjectScript que fornece o valor inicial da propriedade."),
  b("Internal", "Propriedade interna, oculta da documentacao publica."),
  s("Inverse", "Nome da propriedade inversa no outro lado do relacionamento."),
  b("MultiDimensional", "A propriedade e multidimensional (como uma variavel local com subscritos)."),
  e("OnDelete", ["cascade", "none", "setnull", "noaction"], "Acao ao excluir o objeto referenciado em um relacionamento."),
  b("Private", "A propriedade so e acessivel pela propria classe e subclasses."),
  b("ReadOnly", "A propriedade e somente leitura."),
  b("Required", "A propriedade e obrigatoria: deve ter valor ao salvar."),
  b("ServerOnly", "A propriedade nao e projetada para clientes externos."),
  n("SqlColumnNumber", "Numero da coluna da propriedade na tabela SQL."),
  s("SqlComputeCode", "Codigo ObjectScript que calcula o valor do campo SQL, entre chaves."),
  b("SqlComputed", "O campo SQL e computado por SqlComputeCode."),
  l("SqlComputeOnChange", "Lista de propriedades cuja alteracao dispara o recalculo do campo computado."),
  s("SqlFieldName", "Nome do campo SQL, quando diferente do nome da propriedade."),
  s("SqlListDelimiter", "Delimitador usado para representar a lista como string no SQL."),
  e("SqlListType", ["DELIMITED", "LIST", "SUBNODE"], "Forma de armazenar e expor a lista no SQL."),
  b("Transient", "A propriedade nao e armazenada nem faz parte do esquema SQL."),
];

const METHOD_KEYWORDS: KeywordSpec[] = [
  b("Abstract", "O metodo e abstrato: nao tem implementacao e deve ser implementado nas subclasses."),
  s("ClientName", "Nome do metodo nas projecoes para clientes."),
  e("CodeMode", ["call", "code", "expression", "generator", "objectgenerator"], "Como o corpo do metodo e interpretado e compilado.", "code"),
  b("Deprecated", "Marca o metodo como obsoleto."),
  s("ExternalProcName", "Nome da procedure externa quando o metodo e exposto como procedure."),
  b("Final", "O metodo nao pode ser sobrescrito em subclasses."),
  b("ForceGenerate", "Forca a geracao do metodo mesmo em classes abstratas."),
  s("GenerateAfter", "Metodos de geracao que devem ser executados antes deste."),
  b("Internal", "Metodo interno, oculto da documentacao publica."),
  e("Language", LANGS, "Linguagem em que o corpo do metodo e escrito."),
  b("NotInheritable", "O metodo nao e herdado por subclasses."),
  s("PlaceAfter", "Metodo apos o qual este deve ser posicionado no codigo gerado."),
  b("Private", "O metodo so pode ser chamado pela propria classe e subclasses."),
  b("ProcedureBlock", "O metodo e compilado como bloco de procedimento (variaveis locais privadas)."),
  l("PublicList", "Lista de variaveis publicas visiveis dentro do bloco de procedimento."),
  l("Requires", "Lista de privilegios necessarios para executar o metodo."),
  b("ReturnResultsets", "O metodo retorna conjuntos de resultados (resultsets) dinamicos."),
  b("ServerOnly", "O metodo nao e projetado para clientes externos."),
  s("SoapAction", "Valor do cabecalho SOAPAction do metodo web."),
  e("SoapBindingStyle", SOAP_BINDING, "Estilo de binding SOAP do metodo web."),
  e("SoapBodyUse", SOAP_USE, "Codificacao do corpo SOAP do metodo web."),
  s("SoapMessageName", "Nome da mensagem SOAP de resposta."),
  s("SoapNameSpace", "Namespace SOAP do metodo web."),
  s("SoapRequestMessage", "Nome da mensagem SOAP de requisicao."),
  s("SoapTypeNameSpace", "Namespace SOAP dos tipos usados pelo metodo web."),
  s("SqlName", "Nome da procedure SQL do metodo."),
  b("SqlProc", "Expoe o metodo como stored procedure SQL."),
  b("WebMethod", "Expoe o metodo como metodo de servico web SOAP."),
  b("ZenMethod", "Metodo Zen chamavel a partir do navegador."),
];

const PARAMETER_KEYWORDS: KeywordSpec[] = [
  b("Abstract", "O parametro e abstrato: o valor deve ser definido nas subclasses."),
  s("Constraint", "Restringe os valores validos do parametro (usado em tipos de dado)."),
  b("Deprecated", "Marca o parametro como obsoleto."),
  b("Final", "O parametro nao pode ser sobrescrito em subclasses."),
  s("Flags", "Opcoes do parametro, como ENUM ou LIST, que o editor usa para validar o valor."),
  b("Internal", "Parametro interno, oculto da documentacao publica."),
];

const INDEX_KEYWORDS: KeywordSpec[] = [
  b("Abstract", "O indice e abstrato: nao gera estrutura de armazenamento."),
  s("Condition", "Expressao SQL que limita as linhas incluidas no indice (indice condicional)."),
  s("CoshardWith", "Classe com a qual os dados do indice sao co-localizados em shards."),
  l("Data", "Propriedades cujos valores sao armazenados junto ao indice, evitando acesso aos dados."),
  b("Deprecated", "Marca o indice como obsoleto."),
  b("Extent", "O indice e um indice de extensao, que lista todos os IDs da classe."),
  b("IdKey", "As propriedades do indice formam a chave de ID da classe."),
  b("Internal", "Indice interno, oculto da documentacao publica."),
  b("PrimaryKey", "O indice define a chave primaria SQL da tabela."),
  b("ShardKey", "O indice define a chave de particionamento (shard key)."),
  s("SqlName", "Nome do indice no SQL, quando diferente do nome no indice."),
  e("Type", ["bitmap", "bitslice", "index", "key", "collatedkey", "columnar"], "Tipo de estrutura do indice."),
  b("Unique", "Os valores indexados devem ser unicos."),
];

const FOREIGNKEY_KEYWORDS: KeywordSpec[] = [
  b("Deprecated", "Marca a chave estrangeira como obsoleta."),
  b("Internal", "Chave estrangeira interna, oculta da documentacao publica."),
  b("NoCheck", "Nao verifica a integridade referencial desta chave."),
  e("OnDelete", FK_ACTIONS, "Acao a executar quando a linha referenciada e excluida.", "noaction"),
  e("OnUpdate", FK_ACTIONS, "Acao a executar quando a chave da linha referenciada e alterada.", "noaction"),
  s("SqlName", "Nome da restricao de chave estrangeira no SQL."),
];

const QUERY_KEYWORDS: KeywordSpec[] = [
  s("ClientName", "Nome da consulta nas projecoes para clientes."),
  b("Deprecated", "Marca a consulta como obsoleta."),
  b("Final", "A consulta nao pode ser sobrescrita em subclasses."),
  b("Internal", "Consulta interna, oculta da documentacao publica."),
  b("Private", "A consulta so pode ser usada pela propria classe e subclasses."),
  l("Requires", "Lista de privilegios necessarios para executar a consulta."),
  e("SoapBindingStyle", SOAP_BINDING, "Estilo de binding SOAP da consulta exposta como servico web."),
  e("SoapBodyUse", SOAP_USE, "Codificacao do corpo SOAP da consulta."),
  s("SoapNameSpace", "Namespace SOAP da consulta."),
  s("SqlName", "Nome da procedure SQL da consulta."),
  b("SqlProc", "Expoe a consulta como stored procedure SQL."),
  b("SqlView", "Cria uma visao SQL a partir da consulta."),
  s("SqlViewName", "Nome da visao SQL criada a partir da consulta."),
  b("WebMethod", "Expoe a consulta como metodo de servico web."),
];

const TRIGGER_KEYWORDS: KeywordSpec[] = [
  e("CodeMode", ["code", "objectgenerator"], "Como o corpo do gatilho e interpretado.", "code"),
  e(
    "Event",
    ["INSERT", "UPDATE", "DELETE", "INSERT/UPDATE", "INSERT/DELETE", "UPDATE/DELETE", "INSERT/UPDATE/DELETE"],
    "Evento SQL que dispara o gatilho.",
  ),
  b("Final", "O gatilho nao pode ser sobrescrito em subclasses."),
  e("Foreach", ["row", "row/object", "statement"], "Frequencia de disparo: por linha, por linha/objeto ou por comando.", "row"),
  b("Internal", "Gatilho interno, oculto da documentacao publica."),
  e("Language", LANGS, "Linguagem em que o corpo do gatilho e escrito."),
  s("NewTable", "Nome da tabela de transicao com os valores novos (gatilhos por comando)."),
  s("OldTable", "Nome da tabela de transicao com os valores antigos (gatilhos por comando)."),
  n("Order", "Ordem de execucao quando ha varios gatilhos para o mesmo evento.", "0"),
  s("SqlName", "Nome do gatilho no SQL."),
  e("Time", ["BEFORE", "AFTER"], "Momento de disparo em relacao ao evento.", "BEFORE"),
  l("UpdateColumnList", "Lista de colunas cuja alteracao dispara o gatilho de UPDATE."),
];

const XDATA_KEYWORDS: KeywordSpec[] = [
  b("Deprecated", "Marca o bloco XData como obsoleto."),
  b("Internal", "Bloco XData interno, oculto da documentacao publica."),
  s("MimeType", "Tipo MIME do conteudo do bloco.", "text/xml"),
  s("SchemaSpec", "Especificacao de schema usada para validar o conteudo XML."),
  s("XMLNamespace", "Namespace XML do conteudo do bloco."),
];

const PROJECTION_KEYWORDS: KeywordSpec[] = [b("Internal", "Projecao interna, oculta da documentacao publica.")];

// Storage definitions have no keyword list: these are the XML elements of their body.
const STORAGE_KEYWORDS: KeywordSpec[] = [
  s("CounterLocation", "Global onde fica o contador usado para gerar IDs."),
  s("DataLocation", "Global onde os dados dos objetos sao armazenados."),
  s("DefaultData", "Nome do bloco de dados usado por padrao pela classe."),
  s("Description", "Descricao da definicao de armazenamento."),
  s("ExtentLocation", "Global onde fica o indice de extensao da classe."),
  n("ExtentSize", "Numero estimado de linhas, usado pelo otimizador SQL."),
  b("Final", "A definicao de armazenamento nao pode ser alterada em subclasses."),
  s("IdExpression", "Expressao ObjectScript que gera o ID dos objetos."),
  s("IdFunction", "Funcao de geracao de ID (por exemplo, sequence ou increment)."),
  s("IdLocation", "Global onde fica o contador de IDs da classe."),
  s("IndexLocation", "Global onde os indices da classe sao armazenados."),
  s("SqlChildSub", "Nome da coluna SQL do subscrito filho em classes filhas."),
  s("SqlIdExpression", "Expressao SQL usada para calcular o ID da linha."),
  s("SqlRowIdName", "Nome do campo SQL do ID da linha."),
  s("SqlRowIdProperty", "Propriedade usada como ID da linha SQL."),
  n("SqlTableNumber", "Numero interno da tabela SQL."),
  s("State", "Estado da definicao de armazenamento (por exemplo, inherited)."),
  s("StreamLocation", "Global onde os streams da classe sao armazenados."),
  e(
    "Type",
    ["%Storage.Persistent", "%Storage.SQL", "%Storage.Serial", "%Library.CacheStorage", "%Library.CacheSQLStorage"],
    "Classe que implementa a estrategia de armazenamento.",
    "%Storage.Persistent",
  ),
  s("VersionLocation", "Global onde fica a versao do objeto, para controle de concorrencia."),
];

const CATALOG: Record<KeywordCategory, KeywordSpec[]> = {
  Class: CLASS_KEYWORDS,
  ForeignKey: FOREIGNKEY_KEYWORDS,
  Index: INDEX_KEYWORDS,
  Method: METHOD_KEYWORDS,
  Parameter: PARAMETER_KEYWORDS,
  Projection: PROJECTION_KEYWORDS,
  Property: PROPERTY_KEYWORDS,
  Query: QUERY_KEYWORDS,
  Trigger: TRIGGER_KEYWORDS,
  Storage: STORAGE_KEYWORDS,
  XData: XDATA_KEYWORDS,
};

export function keywordsFor(category: KeywordCategory): KeywordSpec[] {
  return CATALOG[category];
}

export function categoryForKind(kind: UdlMemberKind): KeywordCategory {
  switch (kind) {
    case "Relationship":
      return "Property";
    case "ClassMethod":
    case "ClientMethod":
      return "Method";
    default:
      return kind;
  }
}

// --- grid rows ---

export interface KeywordRow {
  name: string;
  /** Display value: `True`/`False` for booleans, unquoted text otherwise, `""` when unset. */
  value: string;
  /** Present in the source keyword list. */
  present: boolean;
  /** Part of the catalog (false = unknown keyword found in source). */
  known: boolean;
  type: KeywordType;
  values?: string[];
  default?: string;
  description: string;
}

const eq = (a: string, b2: string) => a.toLowerCase() === b2.toLowerCase();

export function unquoteKeywordValue(raw: string): string {
  const t = raw.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1).replace(/""/g, '"');
  return t;
}

function boolFromValue(raw: string | undefined): boolean {
  if (raw === undefined) return true;
  return !/^(0|false|"0"|"false")$/i.test(raw.trim());
}

function findKw(list: UdlKeyword[], name: string): UdlKeyword | undefined {
  return list.find((k) => eq(k.name, name));
}

const notName = (name: string) => `Not ${name}`;

/** One row per catalog keyword (catalog order), followed by unknown keywords in source order. */
export function keywordRows(category: KeywordCategory, keywords: UdlKeyword[]): KeywordRow[] {
  const specs = keywordsFor(category);
  const rows: KeywordRow[] = specs.map((spec) => {
    const kw = findKw(keywords, spec.name);
    const negated = findKw(keywords, notName(spec.name));
    let value: string;
    let present = true;
    if (spec.type === "boolean") {
      if (kw) value = boolFromValue(kw.value) ? "True" : "False";
      else if (negated) value = "False";
      else {
        value = spec.default ?? "False";
        present = false;
      }
    } else if (kw && kw.value !== undefined) value = unquoteKeywordValue(kw.value);
    else {
      value = spec.default ?? "";
      present = false;
    }
    return {
      name: spec.name,
      value,
      present,
      known: true,
      type: spec.type,
      ...(spec.values ? { values: spec.values } : {}),
      ...(spec.default ? { default: spec.default } : {}),
      description: spec.description,
    };
  });
  const knownNames = new Set(specs.flatMap((k) => [k.name.toLowerCase(), notName(k.name).toLowerCase()]));
  for (const kw of keywords) {
    if (knownNames.has(kw.name.toLowerCase())) continue;
    const flag = kw.value === undefined;
    rows.push({
      name: kw.name,
      value: flag ? "True" : unquoteKeywordValue(kw.value!),
      present: true,
      known: false,
      type: flag ? "boolean" : "string",
      description: "Palavra-chave nao catalogada, mantida como esta no codigo-fonte.",
    });
  }
  return rows;
}

// --- grid edit ---

const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const NEEDS_QUOTE_RE = /[\s,=;"[\]{}]/;

/** Formats a typed value for the keyword list: quotes it when it would break the declaration. */
export function formatKeywordValue(input: string): string {
  const v = input.trim();
  if (v.startsWith("{") || v.startsWith("(")) return v;
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return v;
  if (NUMBER_RE.test(v)) return v;
  if (!NEEDS_QUOTE_RE.test(v)) return v;
  return `"${v.replace(/"/g, '""')}"`;
}

/** Replaces the first entry named `name`/`Not name` in place with `next` (or removes it when null). */
function replaceKw(list: UdlKeyword[], names: string[], next: UdlKeyword | null): UdlKeyword[] {
  const lower = names.map((x) => x.toLowerCase());
  const idx = list.findIndex((k) => lower.includes(k.name.toLowerCase()));
  const rest = list.filter((k, i) => i === idx || !lower.includes(k.name.toLowerCase()));
  if (idx === -1) return next ? [...rest, next] : rest;
  const at = rest.indexOf(list[idx]);
  if (next) return rest.map((k, i) => (i === at ? next : k));
  return rest.filter((_, i) => i !== at);
}

/**
 * Applies a grid edit (keyword name + new text) to a keyword list and returns the new list.
 * Booleans: True -> flag, False -> removed (or `Not X` when the default is True).
 * Anything else: empty or default -> removed, otherwise `Name = value` with quoting.
 */
export function applyKeywordEdit(
  category: KeywordCategory,
  keywords: UdlKeyword[],
  name: string,
  newValue: string,
): UdlKeyword[] {
  const spec = keywordsFor(category).find((k) => eq(k.name, name));
  const names = [name, notName(name)];
  const canonical = spec?.name ?? name;
  const value = newValue.trim();
  if (spec?.type === "boolean") {
    const on = /^(true|1|yes|sim)$/i.test(value);
    const defaultOn = spec.default !== undefined && eq(spec.default, "True");
    if (on) return replaceKw(keywords, names, defaultOn ? null : { name: canonical });
    return replaceKw(keywords, names, defaultOn ? { name: notName(canonical) } : null);
  }
  if (value === "" || (spec?.default !== undefined && eq(value, spec.default))) {
    return replaceKw(keywords, names, null);
  }
  return replaceKw(keywords, [name], { name: canonical, value: formatKeywordValue(value) });
}

// Re-exported so the Inspector can use the same primitives without a second import.
export { hasKeyword, removeKeyword, setKeyword };
