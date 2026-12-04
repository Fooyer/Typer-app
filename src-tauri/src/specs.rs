//! Rust port of `electron/specs.ts`. "Specs" (.md planning/notes files) are plain local files
//! rather than IRIS server documents — see the original file's doc comment for why.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
pub struct SpecFileEntry {
    pub name: String,
    #[serde(rename = "relPath")]
    pub rel_path: String,
    pub path: String,
    #[serde(rename = "modifiedAt")]
    pub modified_at: f64,
}

fn default_specs_dir(app: &AppHandle, connection_id: &str, namespace: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("specs").join(connection_id).join(namespace))
}

#[cfg(test)]
const MARKER: &str = "<!-- typer:modelo -->";

struct SddTemplateFile {
    name: &'static str,
    content: &'static str,
}

const SDD_TEMPLATE_FILES: &[SddTemplateFile] = &[
    SddTemplateFile {
        name: "projeto/constituicao.md",
        content: "<!-- typer:modelo -->\n# Constituição do Projeto\n\nPrincípios e restrições que valem para toda funcionalidade. As specs de cada funcionalidade devem\nrespeitar o que está aqui.\n\n## Objetivo do projeto\n[Uma ou duas frases sobre o que este projeto faz e para quem.]\n\n## Princípios\n- [Ex: compatibilidade retroativa é obrigatória em APIs públicas]\n\n## Padrões de código\n- [Ex: toda classe nova segue o padrão de nomenclatura Pacote.Subpacote.Nome]\n- [Ex: tratamento de erros e log]\n\n## Restrições técnicas\n- [Ex: versão mínima do IRIS, dependências permitidas]\n\n## Definição de pronto\nUma tarefa só está pronta quando seguiu a ordem de TDD:\ncritério de aceite → caso de teste → teste falhando → código → teste passando.\n- [ ] Todo requisito tem critério de aceite testável (Dado/Quando/Então).\n- [ ] Todo critério tem um caso de teste (CT) em `testes.md`.\n- [ ] O teste foi escrito e visto falhar antes do código.\n- [ ] O teste passa e a tarefa só é marcada com `[x]` depois disso.\n\n## Fora de escopo\n- [O que o projeto deliberadamente não faz]\n",
    },
    SddTemplateFile {
        name: "projeto/visao-geral.md",
        content: "<!-- typer:modelo -->\n# Visão Geral\n\nO que o sistema faz, em linguagem de negócio.\n\n## O que o sistema faz\n[Descrição curta do sistema e de quem o usa.]\n\n## Módulos\n- [Módulo — responsabilidade]\n\n## Glossário\n- [Termo] — [significado]\n",
    },
    SddTemplateFile {
        name: "projeto/arquitetura.md",
        content: "<!-- typer:modelo -->\n# Arquitetura\n\nComo o código está organizado e quais convenções ele segue.\n\n## Pacotes e camadas\n- [Pacote — responsabilidade]\n\n## Fluxos principais\n- [Fluxo: entrada → classes envolvidas → saída]\n\n## Convenções observadas no código\n- [Ex: nomes, tratamento de erro, acesso a dados]\n\n## Pontos de atenção\n- [Dívidas técnicas, áreas frágeis]\n",
    },
];

const FEATURE_TEMPLATE_FILES: &[SddTemplateFile] = &[
    SddTemplateFile {
        name: "spec.md",
        content: "<!-- typer:modelo -->\n# Especificação\n\nO que precisa ser construído e por quê, em linguagem de negócio, sem detalhe de implementação.\n\n## Problema\n[Que problema real está sendo resolvido?]\n\n## Requisitos funcionais\n### RF-01 [Nome do requisito]\n[O sistema deve...]\n\nCritérios de aceite:\n- Dado [contexto], quando [ação], então [resultado esperado].\n\n### RF-02 [Nome do requisito]\n[O sistema deve...]\n\nCritérios de aceite:\n- Dado [contexto], quando [ação], então [resultado esperado].\n\n## Requisitos não funcionais\n- [Ex: performance, segurança, auditoria]\n\n## Fora de escopo\n- [O que esta spec explicitamente não cobre]\n",
    },
    SddTemplateFile {
        name: "testes.md",
        content: "<!-- typer:modelo -->\n# Casos de Teste\n\nEscritos antes do plano: um caso de teste por critério de aceite da `spec.md`. Nenhum plano sem casos de teste.\n\n| ID | Critério de origem | Entrada | Resultado esperado | Classe/Método de teste |\n|----|--------------------|---------|--------------------|------------------------|\n| CT-01 | RF-01, critério 1 | [entrada] | [resultado esperado] | [Pacote.Teste.Classe:TestMetodo] |\n| CT-02 | RF-02, critério 1 | [entrada] | [resultado esperado] | [Pacote.Teste.Classe:TestMetodo] |\n",
    },
    SddTemplateFile {
        name: "plano.md",
        content: "<!-- typer:modelo -->\n# Plano Técnico\n\nComo a especificação será implementada. Só escreva depois de `testes.md`.\n\n## Abordagem\n[Visão geral da solução técnica.]\n\n## Classes envolvidas\n- [Pacote.Classe — responsabilidade]\n\n## Cobertura de testes\nQual classe `%UnitTest.TestCase` cobre cada caso de teste:\n- CT-01 → [Pacote.Teste.Classe, método TestMetodo]\n- CT-02 → [Pacote.Teste.Classe, método TestMetodo]\n\n## Decisões\n- [Decisão] — [por quê, o que foi descartado e por quê]\n\n## Riscos\n- [O que pode dar errado e como mitigar]\n",
    },
    SddTemplateFile {
        name: "tarefas.md",
        content: "<!-- typer:modelo -->\n# Tarefas\n\nCada fatia segue a ordem: teste (vermelho) → código (verde) → refatorar.\n\nRegra: só marque `[x]` com o teste passando. Para rodar:\n`do ##class(%UnitTest.Manager).RunTest(\"Pacote.Teste.Classe\")`\n\n## Fatia 1: [nome da fatia] (CT-01)\n- [ ] Teste (vermelho): escrever [Pacote.Teste.Classe] e vê-lo falhar\n- [ ] Código (verde): implementar o mínimo para o teste passar\n- [ ] Refatorar: limpar sem quebrar o teste\n\n## Fatia 2: [nome da fatia] (CT-02)\n- [ ] Teste (vermelho): escrever [Pacote.Teste.Classe] e vê-lo falhar\n- [ ] Código (verde): implementar o mínimo para o teste passar\n- [ ] Refatorar: limpar sem quebrar o teste\n",
    },
    SddTemplateFile {
        name: "notas.md",
        content: "<!-- typer:modelo -->\n# Notas e Decisões\n\nLog livre de pesquisa, dúvidas em aberto e decisões tomadas ao longo do caminho.\n\n## Perguntas em aberto\n- [Pergunta]\n\n## Decisões tomadas\n- [Data] — [decisão e motivo]\n",
    },
];

fn write_new_file(path: &Path, content: &str) -> Result<(), String> {
    if path.exists() {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(path, content).map_err(|e| e.to_string())
}

/// Writes the SDD scaffold (`projeto/*.md`) into `dir`, skipping any file that already exists.
pub fn seed_sdd_scaffold(dir: &Path) -> Result<(), String> {
    for file in SDD_TEMPLATE_FILES {
        write_new_file(&dir.join(file.name), file.content)?;
    }
    Ok(())
}

#[tauri::command]
pub fn specs_seed_sdd_template(dir: String) -> Result<(), String> {
    seed_sdd_scaffold(Path::new(&dir))
}

/// Creates the directory (default or a previously chosen custom one) if needed and returns its
/// absolute path. Newly-created folders (never one that already existed) are seeded with the SDD
/// template.
#[tauri::command]
pub fn specs_resolve_dir(
    app: AppHandle,
    connection_id: String,
    namespace: String,
    custom_dir: Option<String>,
) -> Result<String, String> {
    let dir = match custom_dir.filter(|d| !d.trim().is_empty()) {
        Some(custom) => PathBuf::from(custom),
        None => default_specs_dir(&app, &connection_id, &namespace)?,
    };
    let already_existed = dir.exists();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if !already_existed {
        seed_sdd_scaffold(&dir)?;
    }
    Ok(dir.to_string_lossy().into_owned())
}

fn collect_md(dir: &Path, rel_prefix: &str, out: &mut Vec<SpecFileEntry>) {
    let Ok(read) = fs::read_dir(dir) else { return };
    for entry in read.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.to_lowercase().ends_with(".md") {
            continue;
        }
        let modified_at = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as f64)
            .unwrap_or(0.0);
        let rel_path = format!("{rel_prefix}{name}");
        out.push(SpecFileEntry { name, rel_path, path: path.to_string_lossy().into_owned(), modified_at });
    }
}

fn subdirs(dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(read) = fs::read_dir(dir) else { return Vec::new() };
    read.flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
        .collect()
}

#[tauri::command]
pub fn specs_list(dir: String) -> Result<Vec<SpecFileEntry>, String> {
    let dir = PathBuf::from(dir);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut files = Vec::new();
    collect_md(&dir, "", &mut files);
    collect_md(&dir.join("projeto"), "projeto/", &mut files);
    for (name, path) in subdirs(&dir.join("funcionalidades")) {
        collect_md(&path, &format!("funcionalidades/{name}/"), &mut files);
    }
    files.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    Ok(files)
}

/// Resolves a spec path relative to `root` (accepting `/` or `\\`), ensuring a `.md` extension and
/// rejecting anything that could leave `root`: empty segments, `.`/`..`, absolute paths, drive letters.
pub fn resolve_spec_path(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let invalid = || format!("Caminho de spec inválido: \"{rel}\".");
    let normalized = rel.trim().replace('\\', "/");
    if normalized.is_empty() {
        return Err(invalid());
    }
    let segments: Vec<&str> = normalized.split('/').collect();
    for seg in &segments {
        if seg.is_empty() || *seg == "." || *seg == ".." || seg.contains(':') || seg.trim() != *seg {
            return Err(invalid());
        }
    }
    let mut path = root.to_path_buf();
    for (i, seg) in segments.iter().enumerate() {
        if i + 1 == segments.len() {
            path.push(ensure_md_extension(seg));
        } else {
            path.push(seg);
        }
    }
    if !path.starts_with(root) {
        return Err(invalid());
    }
    Ok(path)
}

fn slugify(name: &str) -> String {
    let mut slug = String::new();
    for c in name.trim().chars().flat_map(|c| c.to_lowercase()) {
        let mapped = match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'å' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            other => other,
        };
        if mapped.is_ascii_alphanumeric() {
            slug.push(mapped);
        } else if !slug.ends_with('-') {
            slug.push('-');
        }
    }
    slug.trim_matches('-').to_string()
}

fn next_feature_number(features_dir: &Path) -> u32 {
    subdirs(features_dir)
        .iter()
        .filter_map(|(name, _)| name.split('-').next().and_then(|n| n.parse::<u32>().ok()))
        .max()
        .map_or(1, |n| n + 1)
}

fn create_feature_in(root: &Path, name: &str) -> Result<PathBuf, String> {
    let slug = slugify(name);
    if slug.is_empty() {
        return Err(format!("Nome de funcionalidade inválido: \"{name}\"."));
    }
    let features = root.join("funcionalidades");
    let folder = features.join(format!("{:03}-{slug}", next_feature_number(&features)));
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    for file in FEATURE_TEMPLATE_FILES {
        write_new_file(&folder.join(file.name), file.content)?;
    }
    Ok(folder.join("spec.md"))
}

/// Creates `funcionalidades/NNN-slug/` with the five feature files; returns the path of its `spec.md`.
#[tauri::command]
pub fn specs_create_feature(dir: String, name: String) -> Result<String, String> {
    Ok(create_feature_in(Path::new(&dir), &name)?.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn specs_read(file_path: String) -> Result<String, String> {
    fs::read_to_string(file_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn specs_write(file_path: String, content: String) -> Result<(), String> {
    fs::write(file_path, content).map_err(|e| e.to_string())
}

fn ensure_md_extension(name: &str) -> String {
    if name.to_lowercase().ends_with(".md") { name.to_string() } else { format!("{name}.md") }
}

/// Rejects anything but a bare file name — no `/`, `\`, or `..` segments — since the list this
/// backs is deliberately flat.
fn sanitize_file_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed == "."
        || trimmed == ".."
    {
        return Err(format!("Nome de arquivo inválido: \"{name}\"."));
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
pub fn specs_create(dir: String, name: String) -> Result<String, String> {
    let file_name = ensure_md_extension(&sanitize_file_name(&name)?);
    let path = PathBuf::from(&dir).join(&file_name);
    if path.exists() {
        return Err(format!("\"{file_name}\" já existe."));
    }
    fs::write(&path, "").map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn specs_delete(file_path: String) -> Result<(), String> {
    fs::remove_file(file_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn specs_rename(file_path: String, new_name: String) -> Result<String, String> {
    let file_name = ensure_md_extension(&sanitize_file_name(&new_name)?);
    let old_path = PathBuf::from(&file_path);
    let new_path = old_path.parent().unwrap_or(Path::new("")).join(&file_name);
    fs::rename(&old_path, &new_path).map_err(|e| e.to_string())?;
    Ok(new_path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn specs_choose_directory(
    app: AppHandle,
    current_dir: Option<String>,
) -> Result<Option<String>, String> {
    crate::dialogs::choose_directory(app, current_dir).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    fn temp_root() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "typer-specs-test-{}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn resolver_rejects_unsafe_paths() {
        let root = Path::new("root");
        for bad in ["../x", "a/../../b", "C:\\x", "/abs", "", "projeto//x", "./x", "a/./b", "\\abs"] {
            assert!(resolve_spec_path(root, bad).is_err(), "should reject {bad:?}");
        }
    }

    #[test]
    fn resolver_accepts_relative_paths() {
        let root = Path::new("root");
        assert_eq!(resolve_spec_path(root, "projeto/constituicao").unwrap(), root.join("projeto").join("constituicao.md"));
        assert_eq!(
            resolve_spec_path(root, "funcionalidades\\001-a\\spec.md").unwrap(),
            root.join("funcionalidades").join("001-a").join("spec.md")
        );
    }

    #[test]
    fn lists_recursively_with_rel_path() {
        let root = temp_root();
        fs::create_dir_all(root.join("projeto")).unwrap();
        fs::create_dir_all(root.join("funcionalidades/001-a")).unwrap();
        fs::create_dir_all(root.join("outra")).unwrap();
        fs::create_dir_all(root.join("funcionalidades/001-a/fundo")).unwrap();
        for f in ["solto.md", "projeto/constituicao.md", "funcionalidades/001-a/spec.md", "funcionalidades/001-a/x.txt", "outra/ignorado.md", "funcionalidades/001-a/fundo/y.md"] {
            fs::write(root.join(f), "x").unwrap();
        }
        let list = specs_list(root.to_string_lossy().into_owned()).unwrap();
        let rels: Vec<&str> = list.iter().map(|e| e.rel_path.as_str()).collect();
        assert_eq!(rels, ["funcionalidades/001-a/spec.md", "projeto/constituicao.md", "solto.md"]);
        assert_eq!(list[0].name, "spec.md");
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn slugifies_names() {
        assert_eq!(slugify("  Cadastro de Usuário!  "), "cadastro-de-usuario");
        assert_eq!(slugify("Ação / Emissão"), "acao-emissao");
        assert_eq!(slugify("***"), "");
    }

    #[test]
    fn numbers_features() {
        let root = temp_root();
        let features = root.join("funcionalidades");
        assert_eq!(next_feature_number(&features), 1);
        fs::create_dir_all(features.join("001-a")).unwrap();
        fs::create_dir_all(features.join("004-b")).unwrap();
        fs::create_dir_all(features.join("sem-numero")).unwrap();
        assert_eq!(next_feature_number(&features), 5);
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn seeding_does_not_overwrite() {
        let root = temp_root();
        fs::create_dir_all(root.join("projeto")).unwrap();
        fs::write(root.join("projeto/constituicao.md"), "meu").unwrap();
        seed_sdd_scaffold(&root).unwrap();
        assert_eq!(fs::read_to_string(root.join("projeto/constituicao.md")).unwrap(), "meu");
        for f in ["visao-geral.md", "arquitetura.md"] {
            assert!(fs::read_to_string(root.join("projeto").join(f)).unwrap().starts_with(MARKER));
        }
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn templates_follow_tdd_rule() {
        let constituicao = SDD_TEMPLATE_FILES[0].content;
        assert!(constituicao.contains("Definição de pronto"));
        assert!(constituicao.contains("teste falhando"));
    }

    #[test]
    fn create_feature_writes_five_files() {
        let root = temp_root();
        let spec = create_feature_in(&root, "Login do Usuário").unwrap();
        assert_eq!(spec, root.join("funcionalidades/001-login-do-usuario/spec.md"));
        for f in ["spec.md", "testes.md", "plano.md", "tarefas.md", "notas.md"] {
            let content = fs::read_to_string(spec.parent().unwrap().join(f)).unwrap();
            assert!(content.starts_with(MARKER), "{f}");
        }
        let second = create_feature_in(&root, "Outra").unwrap();
        assert!(second.to_string_lossy().contains("002-outra"));
        assert!(create_feature_in(&root, "!!!").is_err());
        fs::remove_dir_all(&root).ok();
    }
}
