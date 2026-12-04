# Plano de implementação: UX do workbench, workspaces e ambientes

Branch: `feat/ux-workbench`. Cada tarefa abaixo vira **um commit** (Conventional Commits, em inglês).
Status: `[ ]` pendente · `[x]` concluída.

## Decisões de arquitetura

1. **Só front-end nas fases 0–3.** Não há linker MSVC nesta máquina e o CI (`release.yml`) só roda
   em tags, então mudanças em Rust não podem ser verificadas localmente. Tudo que for metadado novo
   (workspaces, ambiente da conexão, sessão, layout) fica em `localStorage`, no mesmo padrão dos
   módulos `src/utils/*Preference.ts`. A única tarefa com Rust é a T4.4, que fica por último.
2. **Lógica pura em `src/utils/` com testes Vitest.** Componentes chamam essas funções; os testes
   cobrem as funções (parse de URL, modelo de workspace, sessão, estado da árvore, parser do
   Inspector). Não há testes de componente nesta rodada.
3. **Registro único de comandos** (`src/commands/`): menus, paleta de comandos, atalhos e Command
   Center leem a mesma lista. Nenhum atalho novo fica espalhado em `App.tsx`.
4. **Ícones SVG com `lucide-react`** (licença ISC) através de um componente `Icon`, usando
   `currentColor` para seguir o tema. Os emojis da UI saem.
5. **Workspace = lista de raízes** `{ connectionId, namespace, label?, readOnly? }`. O estado por raiz
   (documentos, filtro, pastas expandidas, carregamento) sai do `ConnectionsPanel` para um hook por
   raiz. As abas já carregam `connectionId`/`namespace`, então salvar continua igual.
6. **Ambiente por conexão** (`dev | test | prod`, cor opcional) guardado em `localStorage` por
   `connectionId`. Prod liga confirmações antes de salvar/compilar/executar SQL.

## Checagens antes de cada commit

`npx tsc --noEmit` · `npm test` (Vitest, a partir da T0.1) · sem ESLint (decisão do dono).
Rust: não verificável localmente (ver decisão 1).
Verificação visual: o app só funciona dentro do Tauri (`pnpm tauri dev`); o dono valida no fim de
cada fase.

---

## Fase 0: fundações

- [x] **T0.1 Vitest.** Adicionar `vitest` (dev), scripts `test` e `typecheck` no `package.json`.
  Primeiros testes para `utils/glob.ts` e `utils/documentTree.ts`.
  *Aceite:* `npm test` roda e passa; `tsc` passa.
- [x] **T0.2 Ícones.** `lucide-react` + `src/components/Icon.tsx`. Trocar emojis em
  `FileExplorer`, `ConnectionsPanel` (ações das seções, lista de conexões), `SpecsPanel`, abas
  (`App.tsx`), `WelcomePanel`. Ícone por tipo de arquivo (`.cls`, `.mac/.int`, `.inc`, CSP, `.md`,
  outros) e pasta aberta/fechada.
  *Aceite:* nenhum emoji restante como ícone de UI; ícones mudam de cor com o tema.

## Fase 1: ganhos rápidos

- [x] **T1.1 Formulário de conexão.** Campo `pathPrefix` (hoje existe no tipo mas não no form);
  botão "Testar" dentro do modal (antes de salvar); ação "Duplicar" na lista; colar URL
  (`https://host:port/prefix`) preenche host/porta/https/prefixo (`utils/serverUrl.ts`, testado).
- [x] **T1.2 Layout e sessão.** `utils/session.ts` (testado): salvar largura da sidebar, altura e
  estado do output, painel aberto, abas abertas (código: conexão/ns/doc; spec: caminho; SQL: texto),
  aba ativa. Restaurar ao abrir (documentos são buscados de novo; abas cujo servidor falhar entram
  com aviso no output, não quebram a restauração). Conteúdo não salvo **não** é restaurado.
- [x] **T1.3 Explorador: barra e estado.** Barra compacta: filtro com ícone de funil que abre menu
  com "Mostrar arquivos do sistema" (texto longo vira tooltip). Botões Recolher tudo e Atualizar.
  Pastas expandidas persistidas por conexão+namespace (`utils/treeState.ts`, testado). Ao filtrar,
  expandir pastas com resultados e destacar o trecho. Trocar `window.confirm` do mover pelo modal
  próprio.
- [x] **T1.4 Explorador: teclado, ARIA, revelar.** ↑/↓, ←/→ (recolher/expandir/ir ao pai),
  Enter, Home/End, digitar para pular; `role="tree"`/`treeitem`/`aria-expanded`/`aria-selected`.
  Destacar o arquivo da aba ativa e comando "Revelar no explorador" (expande e rola até ele).
- [x] **T1.5 Abas.** Menu de contexto (Fechar, Fechar outras, Fechar à direita, Fechar todas,
  Copiar nome, Revelar no explorador); arrastar para reordenar; Ctrl+W fecha; Ctrl+Tab /
  Ctrl+Shift+Tab alternam. Fechar várias respeita o fluxo de "alterações não salvas".

## Fase 2: barra de título, comandos e status

- [x] **T2.1 Registro de comandos + paleta.** `src/commands/registry.ts` com
  `{ id, title, category, shortcut?, when?, run }`; atalhos globais saem do `useEffect` do
  `App.tsx` para um despachante único. Paleta (Ctrl+Shift+P) com busca fuzzy (`utils/fuzzy.ts`,
  testado). Menus montados a partir do registro. Novo menu **Editar** (desfazer, refazer,
  localizar, substituir, ir para linha, via ações do Monaco) e **Ajuda** (atalhos, versão,
  verificar atualizações, sobre). Menus do Studio agrupados em um menu "Controle de Código".
  "Importar Tema" e "Configurações" juntos no lugar certo.

  Dividida em 4 commits (ordem obrigatória; cada um deixa o app funcionando):

  - [x] **T2.1a Núcleo puro (só utils + testes).**
    `utils/fuzzy.ts`: `fuzzyScore(query, text)` → `{ score, matches: number[] } | null`
    (subsequência sem diferenciar maiúsculas; bônus para início de palavra e letras seguidas;
    `matches` alimenta o destaque). `utils/keybinding.ts`: `normalizeShortcut("ctrl+shift+p")` →
    `"Ctrl+Shift+P"`, `eventToShortcut(KeyboardEvent)` (Ctrl/Meta viram `Ctrl`, ordem fixa
    Ctrl+Alt+Shift+tecla; `Tab`, `F1`…`F12`, setas), `matchesShortcut(event, shortcut)`.
    `src/commands/registry.ts`: tipos `Command { id, title, category, shortcut?, global?, when?,
    checked?, run }` (`global` padrão `true`; `false` = atalho só exibido porque o Monaco já trata,
    ex.: Ctrl+Z/Ctrl+F) e funções puras `findCommandForEvent(commands, event)` (ignora `global:false`
    e `when()` falso) e `buildMenus(layout, commands)`, onde `layout` lista ids/separadores/submenus
    por menu e vira `MenuDef[]` (`when()` falso → `disabled`).
    *Aceite:* testes de fuzzy (ordem de ranking, sem match, acentos/maiúsculas), keybinding
    (normalização, Meta≡Ctrl, Shift+Tab) e registro (despacho, `when`, `global:false`, menu com id
    desconhecido falha no teste). Nada muda na UI.
  - [x] **T2.1b Despachante + menus a partir do registro.** Hook `useCommands()` em
    `src/commands/` monta a lista a cada render (closures sobre o estado atual) e guarda num ref; **um**
    listener `keydown` em captura, registrado uma vez, lê o ref (corrige as deps velhas do
    `useEffect` atual). Migrar Ctrl+S, Ctrl+W, Ctrl+Tab/Ctrl+Shift+Tab, Ctrl+Shift+F, Ctrl+O e todos os
    itens atuais de Arquivo/Ver/Agente para comandos; `menus` em `App.tsx` passa a sair de
    `buildMenus`. Menus do servidor (Studio) continuam dinâmicos, anexados depois.
    *Aceite:* mesmos menus, rótulos e atalhos de antes; nenhum `keydown` de atalho global restante em
    `App.tsx`; checagem manual de Ctrl+S/W/Tab com o foco no Monaco.
  - [x] **T2.1c Paleta de comandos.** `CommandPalette.tsx` (Ctrl+Shift+P e F1): lista os comandos com
    `when()` verdadeiro, ordenados por `fuzzyScore`, mostra categoria, atalho e trecho destacado;
    ↑/↓/Enter/Esc; últimos 5 usados no topo com a busca vazia (`localStorage`). Reaproveitar o estilo
    do `QuickOpenClassModal`.
    *Aceite:* todo comando do registro aparece e executa; foco volta ao editor ao fechar.
  - [x] **T2.1d Menus Editar e Ajuda + reorganização.** `CodeEditorHandle.runAction(id)` (via
    `editor.trigger`): desfazer, refazer, localizar (`actions.find`), substituir
    (`editor.action.startFindReplaceAction`), ir para linha (`editor.action.gotoLine`), todos com
    `global:false` e `when` = aba de código ativa. **Ajuda:** Atalhos de teclado (modal gerado do
    registro), Verificar atualizações (`updater.check`), Sobre (versão do app). Menus do Studio viram
    submenus de um único menu **Controle de Código** (só aparece se houver itens). **Arquivo →
    Preferências ▸** Configurações…, Tema ▸, Importar Tema… (saem de Ver/Arquivo).
    *Aceite:* barra final = Arquivo · Editar · Ver · Agente · [Controle de Código] · Ajuda.
- [x] **T2.2 MenuBar acessível.** Alt foca a barra; ←/→ entre menus, ↑/↓ nos itens, Enter/Esc,
  → abre submenu; separadores; `role="menubar"/"menu"/"menuitem"`.
- [x] **T2.3 Barra de título.** Centro: Command Center ("Buscar… — conexão / namespace") que abre
  Quick Open; digitar `>` vira paleta. Chip de contexto (conexão · namespace, cor do ambiente) com
  dropdown para trocar namespace. Direita: alternar sidebar e painel inferior. Voltar/avançar
  (Alt+←/→) com histórico de navegação (`utils/navHistory.ts`, testado) alimentado por abrir
  documento e ir para definição.
- [x] **T2.4 Barra de status.** Conexão + namespace (cor do ambiente), linha/coluna, só leitura /
  motivo, estado da última compilação, atividade do agente, versão/atualização.
- [x] **T2.5 Activity bar.** Coluna vertical à esquerda: Explorador, Busca, Servidores, Specs.
  A busca em arquivos sai da aba do output e vira view da sidebar (reaproveitando `SearchPanel`).
  Conexões viram a view "Servidores". View ativa persistida.

## Fase 3: workspaces e ambientes

- [x] **T3.1 Ambiente da conexão.** `utils/connectionMeta.ts` (testado): `{ environment, color? }`
  por `connectionId`. Campo no formulário; tag colorida na lista de servidores, no chip da barra de
  título e na barra de status. Limpar metadado ao excluir a conexão.
- [x] **T3.2 Modelo de workspace.** `utils/workspaces.ts` (testado): CRUD de workspaces e raízes,
  workspace ativo, migração (sem workspace salvo → cria "Padrão" vazio; se houver última conexão
  da sessão, adiciona como raiz). Remover raízes de conexões excluídas.
- [x] **T3.3 Explorador multi-root.** Refatorar `ConnectionsPanel` → explorador de workspace:
  cada raiz é um nó de topo "Conexão · NAMESPACE" com tag de ambiente, carregamento/erro próprios,
  menu de contexto (Atualizar, Remover do workspace, Só leitura, Trocar namespace). Hook
  `useRootDocuments`. Novo arquivo/classe/exportar operam na raiz do nó clicado. Conectar a um
  servidor pela view Servidores = adicionar raiz ao workspace ativo.

  Dividida em 3 commits (ordem obrigatória; cada um deixa o app funcionando). Decisão: a barra do
  explorador (filtro, arquivos de sistema, recolher, atualizar) fica **uma só, no topo**, e vale para
  todas as raízes; documentos, carregamento, erro e pastas expandidas são por raiz.

  - [x] **T3.3a Extrair `RootExplorer` (sem mudar comportamento).** `components/RootExplorer.tsx`
    recebe `{ connectionId, namespace, filter, showSystemFiles, activeDocument }` e cuida de uma
    raiz: hook `useRootDocuments` (lista, carregando, erro, recarregar; atualiza o índice de classes),
    `FileExplorer`, menu de contexto, novo arquivo/classe, renomear, mover, excluir, exportar. Handle
    imperativo `{ refresh, reveal, collapseAll, openExportDialog }`. O `ConnectionsPanel` mantém
    servidores, formulário, seletor de namespace e a barra, e renderiza um `RootExplorer`. Lógica
    pura que sair no caminho vai para `utils/` com teste.
    *Aceite:* explorador, atalhos e handle do painel (`refreshDocuments`, `revealDocument`,
    `openExportDialog`, `getActiveContext`, `changeNamespace`) iguais a antes.
  - [x] **T3.3b Várias raízes.** O explorador lista as raízes do workspace ativo (`useWorkspaces`),
    cada uma com cabeçalho recolhível "Conexão · NAMESPACE" + `EnvTag` + carregando/erro. **Raiz
    ativa** = a última clicada (padrão: a primeira); chip da barra de título, barra de status, Specs,
    `getActiveContext` e `changeNamespace` (= `updateRoot` do namespace) seguem a raiz ativa.
    Conectar na view Servidores = `addRoot` (namespace padrão validado por `listNamespaces`) e torná-la
    ativa. `refreshDocuments`/`revealDocument` vão para a raiz com o mesmo connectionId+namespace.
    Excluir conexão → `pruneConnections`. Índice de classes = união das raízes carregadas.
    Workspace vazio → mensagem apontando para Servidores.
  - [x] **T3.3c Menu da raiz.** Clique direito no cabeçalho: Atualizar, Novo arquivo, Nova classe,
    Exportar…, Trocar namespace (lista vinda do servidor), Só leitura (só alterna a flag; o bloqueio é
    da T3.6), Remover do workspace.
- [x] **T3.4 Gerenciar workspaces.** Seletor de workspace na barra de título; modal para criar,
  renomear, excluir e adicionar raiz (conexão + namespace, lista de namespaces vinda do servidor).
- [x] **T3.5 Abas e escopo.** Abas mostram a cor da raiz; título desambiguado quando o mesmo
  documento está aberto em duas raízes (`User.Foo.cls — DEV`). Quick Open e Busca ganham seletor
  de escopo (raiz atual / todas / uma raiz). SQL, API Tester e Agente usam a raiz da aba ativa ou
  pedem para escolher.

  Dividida em 3 commits (ordem obrigatória). A "raiz" de uma aba é a do workspace ativo com o mesmo
  `connectionId` + `namespace` da aba (abas não guardam id de raiz).

  - [x] **T3.5a Abas.** Faixa/ponto na cor do ambiente da conexão da aba (`connectionMeta`). Quando o
    mesmo `docName` está aberto em mais de uma conexão+namespace, o título ganha sufixo
    (`User.Foo.cls — DEV`): rótulo da raiz, senão o menor entre namespace / nome da conexão que
    distingue. Lógica pura em `utils/tabTitles.ts` (testado).
  - [x] **T3.5b Escopo no Quick Open e na Busca.** Seletor "Raiz atual / Todas as raízes / <raiz>".
    Quick Open lista classes por raiz (índice de classes por fonte) e abre na raiz escolhida; a
    Busca roda em cada raiz do escopo e agrupa resultados por raiz; abrir resultado usa a raiz dele.
  - [x] **T3.5c SQL, API Tester e Agente.** Usam a raiz da aba ativa; sem raiz na aba ativa e com
    mais de uma raiz no workspace, um seletor rápido pergunta qual. A aba SQL abre com a conexão e o
    namespace da raiz já escolhidos.
- [x] **T3.6 Segurança em produção.** Em raiz de conexão `prod`: faixa colorida na barra de
  título/abas, confirmação antes de salvar+compilar e antes de executar SQL; raiz "Só leitura"
  bloqueia edição (editor readOnly com motivo).

## Fase 4: recursos grandes

- [x] **T4.1 Comparar entre raízes.** "Comparar com…" no explorador e na aba: escolhe outra raiz,
  busca o mesmo documento e abre aba de diff (Monaco DiffEditor). Documento inexistente na outra
  raiz → mensagem clara.
- [x] **T4.2 Importar XML.** Arquivo → Importar XML…: seleciona arquivos `.xml`, converte via
  `POST /api/atelier/v7/{ns}/cvt/xml/doc` usando o `callRoute` existente (exige API ≥ 7; abaixo
  disso, mensagem explicando). Mostra a lista de documentos, confirma, salva e compila.
- [x] **T4.3 Inspector de classe.** Painel lateral da aba `.cls`: lista parâmetros, propriedades,
  métodos, índices etc. com suas keywords; clicar navega no editor; editar valores simples
  (tipo, keywords, valor de parâmetro) reescreve o trecho no buffer (fica sujo até salvar).
  Parser UDL em `utils/udlClass.ts` (testado).

  Dividida em 2 commits (ordem obrigatória).

  - [x] **T4.3a Parser + painel só leitura.** `parseUdlClass` (cabeçalho, membros, keywords, faixas
    de linha do cabeçalho e do corpo); painel à direita com grupos, filtro, destaque do membro sob o
    cursor e clique para navegar. Comando "Alternar Inspector de classe" (Ver), estado persistido.
  - [x] **T4.3b Edição.** Editar tipo, keywords e valor de parâmetro reescreve só as linhas do
    cabeçalho do membro (`startLine..headerEndLine`) no buffer da aba, que fica suja até salvar.
    Respeita aba/raiz só leitura.
- [x] **T4.4 Importar servidores do Studio.** Comando Rust que lê
  `HKLM\SOFTWARE\(WOW6432Node\)Intersystems\Cache\Servers` (via `reg query`, sem crate nova) e
  devolve host/porta/nome; tela de pré-visualização para escolher quais criar.
  **Risco:** não compila localmente; precisa de Build Tools do VS instalados ou de um build de CI.

## Fase 5: acabamento visual e Inspector do Studio

O "design system" é a linguagem visual do próprio app (tokens de `:root` em `style.css`, estilo
VS Code): superfícies chapadas, raio de 4px, cabeçalhos de 11px em caixa alta como
`.sidebar-section-header`/`.output-panel-header`, botões `--bg-button`, entradas `--bg-input`.

- [x] **T5.1 SQL e Agente no padrão visual.** Extrair primitivos compartilhados (`.ui-toolbar`,
  `.ui-btn`, `.ui-btn-primary`, `.ui-select`, `.ui-input`, `.ui-table`, `.ui-panel-header`) a partir
  do que o resto do app já usa, e reescrever o visual do `SqlRunner` e do `AgentPanel` com eles:
  sem cores fixas fora dos tokens, sem cartões arredondados de 6–12px, densidade do workbench.
  Mesma funcionalidade e mesmos textos. Funciona nos temas claro e escuro.
- [x] **T5.2 Agente à direita.** Configuração "Posição do agente: aba do editor | painel à direita"
  (em Configurações, persistida em `localStorage` num `utils/agentDockPreference.ts` testado). No
  modo painel, abrir o agente mostra uma coluna redimensionável à direita da área do editor (largura
  persistida), para a raiz da aba ativa, com botão de fechar; abas de agente já abertas continuam.
- [x] **T5.3 Inspector estilo Studio.** Vista lateral (barra de atividades) ligada à aba `.cls`
  ativa, igual à janela Inspector do Studio: combo de categoria (Class, ForeignKey,
  Index, Method, Parameter, Projection, Property, Query, Trigger, Storage, XData), lista de membros
  e grade Keyword | Valor com todas as keywords conhecidas da categoria (booleanos em True/False,
  enumerados em lista, texto livre), descrição da keyword embaixo. Storage: keywords do `<Storage>`
  (Type, DataLocation, IdLocation, IndexLocation, StreamLocation, DefaultData, SqlRowIdName,
  ExtentSize, ...) e editor dos nós `<Data>` (nome, Attribute, Structure, Subscript, lista de
  `<Value name="n">`). Editar reescreve o buffer da aba `.cls` (undo, fica suja até salvar) e
  respeita somente leitura. Parser/gerador do XML de Storage em `utils/udlStorage.ts` (testado).
  Como no Studio: Data Nodes, SQL Storage Map e New Storage wizard abrem em diálogos; valores
  explícitos em negrito, alterados desde o último salvamento em azul.

## Fase 6: specs gerais e por funcionalidade, TDD de specs

Hoje o painel Specs é uma pasta plana de `.md` com um template SDD único (`00-constituicao` …
`04-notas`): não dá para separar o que vale para o projeto inteiro do que é de uma funcionalidade,
e o agente lê tudo em toda conversa. Rust agora compila e testa localmente (`cargo check`,
`cargo test`), então a decisão 1 não vale mais para esta fase.

### Estrutura da pasta de specs

```
<pasta de specs>/
  projeto/                         specs gerais: valem para toda funcionalidade
    constituicao.md                princípios, restrições, padrões de código, definição de pronto
    visao-geral.md                 o que o sistema faz, módulos, glossário
    arquitetura.md                 pacotes, camadas, fluxos, convenções observadas no código
  funcionalidades/
    001-<slug>/                    uma pasta por funcionalidade, numerada
      spec.md                      o quê e por quê; critérios de aceite em Dado/Quando/Então
      testes.md                    casos de teste derivados dos critérios, escritos antes do plano
      plano.md                     como; classes envolvidas; qual classe de teste cobre cada caso
      tarefas.md                   cada tarefa em ciclo teste (vermelho) → código (verde) → refatorar
      notas.md                     dúvidas e decisões
  *.md                             arquivos soltos (pastas antigas) aparecem em "Outros"
```

Arquivos de template começam com `<!-- typer:modelo -->`. O marcador diz "ainda não preenchido": o
painel usa para recomendar a geração pela IA, e o agente remove a linha ao preencher.

### TDD de specs (padrão)

A ordem é obrigatória, no template e no prompt do agente:

1. `spec.md`: cada requisito tem pelo menos um critério de aceite testável (Dado/Quando/Então).
2. `testes.md`: um caso de teste por critério (ID `CT-01`…, critério de origem, entrada, resultado
   esperado). Nenhum plano sem casos de teste.
3. `plano.md`: diz qual classe `%UnitTest.TestCase` cobre cada `CT`.
4. `tarefas.md`: para cada fatia, primeiro a tarefa do teste (propor a classe de teste e ver
   falhar), depois a do código, depois a refatoração. Tarefa só fica `[x]` com o teste passando.
5. O agente propõe a classe de teste **antes** da classe de implementação e não marca tarefa como
   feita sem dizer como o teste rodou (`##class(%UnitTest.Manager).RunTest(...)`). Se não puder
   rodar, diz isso em vez de marcar.

### Tarefas

- [x] **T6.1 Backend de specs hierárquico (Rust).** `specs.rs`: `specs_list` recursivo (até
  `funcionalidades/<pasta>/`), entrada ganha `relPath` (`projeto/constituicao.md`); nomes aceitam
  subpastas, rejeitando `..`, caminho absoluto e qualquer coisa fora da raiz (`resolve_spec_path`,
  usado também pela ponte do agente, que cria as subpastas ao gravar). Template novo de `projeto/`
  semeado em pasta nova (pastas existentes não são tocadas). Comando
  `specs_create_feature(dir, nome)`: próximo número livre, slug, os 5 arquivos.
  *Testes:* `cargo test` para sanitização (`../x`, `C:\x`, `a/../../b`), listagem recursiva,
  numeração e slug, semente que não sobrescreve.
- [ ] **T6.2 Painel agrupado (front).** `utils/specsTree.ts` (Vitest): agrupar entradas em
  Projeto / Funcionalidades (uma pasta recolhível por funcionalidade) / Outros; detectar o
  marcador de modelo. `SpecsPanel`: árvore agrupada, ação "Nova funcionalidade…" (cria e abre o
  `spec.md`), "Criar template SDD" passa a semear `projeto/`. Shim e tipos de plataforma.
- [ ] **T6.3 Recomendar geração pela IA.** Quando `projeto/` não existe ou ainda tem o marcador,
  o painel mostra um aviso "As specs gerais ainda estão vazias. Peça ao agente para ler o projeto e
  escrevê-las." com o botão **Gerar com o agente**, também no menu da pasta. O botão abre o agente
  da raiz com um prompt pronto **no campo de mensagem, sem enviar** (novo prop `draftPrompt` no
  `AgentPanel`): o usuário revisa e envia. O prompt pede para listar o namespace, ler uma amostra
  representativa por pacote e escrever os 3 arquivos de `projeto/`, marcando como "a confirmar" o
  que foi inferido e não lido.
- [x] **T6.4 Prompt do agente.** Reescrever a seção 2 de `agents_instructions`: hierarquia (ler
  sempre `projeto/`; ler a pasta da funcionalidade em que está trabalhando; não ler todas as
  funcionalidades, por custo), a ordem de TDD acima, onde registrar padrões de código
  (`projeto/constituicao.md` ou `arquitetura.md`), e o roteiro de geração inicial.
  Descrições das ferramentas `specs_*` no `typer-mcp` aceitando caminhos relativos.

Fora de escopo: migrar automaticamente arquivos soltos de pastas antigas para a nova estrutura
(continuam visíveis em "Outros"); executar `%UnitTest` pelo agente (exigiria uma ferramenta de
execução no servidor).

## Riscos

- `App.tsx` (1.8k linhas) e `ConnectionsPanel.tsx` (943) concentram estado; T2.1 e T3.3 são as
  tarefas mais arriscadas. Fazer em passos pequenos e verificar no app ao fim de cada fase.
- Sem testes de componente, regressões visuais só aparecem no `pnpm tauri dev`.
- `cvt/xml/doc` depende da versão do IRIS do usuário.
