//! Reads release notes: the highlights of an update (from `latest.json`) and the "What's new"
//! entry for this version (from `apps/desktop/CHANGELOG.md`, bundled into the app).
//!
//! Only headings, "- " bullets and **bold** are understood. The update window renders the result
//! as text nodes, so nothing in the notes is ever run as HTML.

use serde::Serialize;

/// The changelog bundled into the app (`apps/desktop/CHANGELOG.md`).
pub const CHANGELOG: &str = include_str!("../../CHANGELOG.md");

const HIGHLIGHT_MAX_CHARS: usize = 80;

/// A run of text, bold or not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Run {
    pub text: String,
    pub bold: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Section {
    /// "New", "Improved" or "Fixed".
    pub title: String,
    pub items: Vec<Vec<Run>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub version: String,
    /// "YYYY-MM-DD" when the heading has one.
    pub date: Option<String>,
    pub sections: Vec<Section>,
}

/// "**Tray menu.** Opens from..." gives a bold run then a plain run. An unpaired ** stays as text.
pub fn runs(text: &str) -> Vec<Run> {
    let mut parts: Vec<String> = text.split("**").map(str::to_string).collect();
    if parts.len().is_multiple_of(2) {
        // An odd number of markers: the last one has no partner, so keep it literally.
        let last = parts.pop().unwrap_or_default();
        if let Some(prev) = parts.last_mut() {
            prev.push_str("**");
            prev.push_str(&last);
        }
    }
    parts
        .into_iter()
        .enumerate()
        .filter(|(_, t)| !t.is_empty())
        .map(|(i, text)| Run { text, bold: i % 2 == 1 })
        .collect()
}

/// Splits "0.2.0 (2026-12-01)" into the version and the date.
fn version_heading(h: &str) -> Option<(String, Option<String>)> {
    let (version, rest) = match h.split_once(' ') {
        Some((v, rest)) => (v, rest.trim()),
        None => (h, ""),
    };
    let parts: Vec<&str> = version.split('.').collect();
    if parts.len() != 3 || !parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())) {
        return None;
    }
    let date = rest.strip_prefix('(').and_then(|r| r.strip_suffix(')')).map(str::to_string);
    Some((version.to_string(), date))
}

/// The entry for `version` in a changelog laid out as `## X.Y.Z (date)`, then `### Section` and
/// "- " bullets. An indented line carries on the bullet above it.
pub fn entry(md: &str, version: &str) -> Option<Entry> {
    let mut found: Option<Entry> = None;
    for line in md.lines() {
        let t = line.trim();
        if let Some(h) = t.strip_prefix("## ") {
            if found.is_some() {
                break;
            }
            if let Some((v, date)) = version_heading(h.trim()) {
                if v == version {
                    found = Some(Entry { version: v, date, sections: Vec::new() });
                }
            }
            continue;
        }
        let Some(e) = found.as_mut() else { continue };
        if let Some(title) = t.strip_prefix("### ") {
            e.sections.push(Section { title: title.trim().to_string(), items: Vec::new() });
        } else if let Some(b) = t.strip_prefix("- ") {
            if e.sections.is_empty() {
                e.sections.push(Section { title: "Changes".into(), items: Vec::new() });
            }
            if let Some(s) = e.sections.last_mut() {
                s.items.push(runs(b.trim()));
            }
        } else if !t.is_empty() && line.starts_with(' ') {
            if let Some(last) = e.sections.last_mut().and_then(|s| s.items.last_mut()) {
                last.push(Run { text: format!(" {t}"), bold: false });
            }
        }
    }
    if let Some(e) = found.as_mut() {
        e.sections.retain(|s| !s.items.is_empty());
    }
    found
}

/// At most 3 short highlights from release notes: the first bullets of the "New" section, or of
/// the first section with bullets when there is no "New". A bullet that starts with a bold phrase
/// gives just that phrase; any other bullet gives its first sentence. One line each.
pub fn highlights(notes: &str) -> Vec<String> {
    let mut sections: Vec<(String, Vec<&str>)> = Vec::new();
    for line in notes.lines() {
        let t = line.trim();
        if let Some(h) = t.strip_prefix('#') {
            sections.push((h.trim_start_matches('#').trim().to_string(), Vec::new()));
        } else if let Some(b) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
            if line.len() - line.trim_start().len() > 3 {
                continue; // a nested bullet
            }
            if sections.is_empty() {
                sections.push((String::new(), Vec::new()));
            }
            if let Some(last) = sections.last_mut() {
                last.1.push(b.trim());
            }
        }
    }
    let pick = sections
        .iter()
        .find(|(title, items)| title.eq_ignore_ascii_case("new") && !items.is_empty())
        .or_else(|| sections.iter().find(|(_, items)| !items.is_empty()));
    let Some((_, items)) = pick else { return Vec::new() };
    items.iter().filter_map(|b| short_line(b)).take(3).collect()
}

/// "**Tray menu.** Opens from..." gives "Tray menu"; "Faster start. Also..." gives "Faster start".
fn short_line(bullet: &str) -> Option<String> {
    let text = match bullet.strip_prefix("**").and_then(|rest| rest.split_once("**")) {
        Some((lead, _)) => lead.to_string(),
        None => {
            let plain = bullet.replace("**", "");
            match plain.find(". ") {
                Some(i) => plain[..i].to_string(),
                None => plain,
            }
        }
    };
    let text = text.trim().trim_end_matches(['.', ':']).trim();
    if text.is_empty() {
        return None;
    }
    if text.chars().count() <= HIGHLIGHT_MAX_CHARS {
        return Some(text.to_string());
    }
    let cut: String = text.chars().take(HIGHLIGHT_MAX_CHARS - 1).collect();
    let head = cut.rsplit_once(' ').map_or(cut.as_str(), |(head, _)| head).trim_end_matches([',', ';', ' ']);
    Some(format!("{head}…"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(text: &str, bold: bool) -> Run {
        Run { text: text.into(), bold }
    }

    #[test]
    fn bold_runs() {
        assert_eq!(runs("**Tray.** Opens the menu"), [r("Tray.", true), r(" Opens the menu", false)]);
        assert_eq!(runs("plain"), [r("plain", false)]);
        assert_eq!(runs("a **b"), [r("a **b", false)]);
        assert_eq!(runs("<b>x</b>"), [r("<b>x</b>", false)], "HTML stays text");
    }

    #[test]
    fn finds_one_version() {
        let md = "# Changelog\n\nIntro.\n\n## 0.2.0 (2026-12-01)\n### New\n- **One.** First.\n  More of one.\n- Two\n\n### Fixed\n- A fix.\n\n### Improved\n\n## 0.1.0 (2026-11-28)\n### New\n- Old.\n";
        let e = entry(md, "0.2.0").unwrap();
        assert_eq!(e.date.as_deref(), Some("2026-12-01"));
        assert_eq!(e.sections.len(), 2, "empty sections are dropped");
        assert_eq!(e.sections[0].title, "New");
        assert_eq!(e.sections[0].items[0], [r("One.", true), r(" First.", false), r(" More of one.", false)]);
        assert_eq!(e.sections[1].items, [vec![r("A fix.", false)]]);
        assert_eq!(entry(md, "0.1.0").unwrap().sections[0].items.len(), 1);
        assert!(entry(md, "0.3.0").is_none());
    }

    #[test]
    fn highlights_are_three_short_lines() {
        let notes = "Personal 0.2.0 adds things.\n\n### New\n- **One thing.** More.\n- **Two things, after.** More\n  carries on.\n- **Three.** x\n- **Four.** Not shown.\n\n### Fixed\n- A fix.\n";
        assert_eq!(highlights(notes), ["One thing", "Two things, after", "Three"]);
        let notes = "Summary.\n\n### Improved\n- Faster start. It opens sooner.\n- Smaller download\n";
        assert_eq!(highlights(notes), ["Faster start", "Smaller download"]);
        let notes = "### Fixed\n- A fix.\n\n### New\n- **Later New wins.** Yes.\n";
        assert_eq!(highlights(notes), ["Later New wins"]);
        let long = "word ".repeat(40);
        let h = highlights(&format!("- {long}\n- second\n"));
        assert!(h[0].chars().count() <= HIGHLIGHT_MAX_CHARS && h[0].ends_with('…'), "{}", h[0]);
        assert_eq!(h[1], "second");
        assert!(highlights("Just a paragraph.\n\n### New\n").is_empty());
        assert!(highlights("").is_empty());
    }

    /// The release workflow and the update window read CHANGELOG.md in this shape, newest first,
    /// and every version needs an entry and release notes (docs/desktop-releases/X.Y.Z.md).
    #[test]
    fn changelog_has_this_version_in_the_shape_the_app_reads() {
        let mut versions: Vec<Vec<u32>> = Vec::new();
        for line in CHANGELOG.lines().skip_while(|l| !l.starts_with("## ")) {
            if let Some(h) = line.strip_prefix("## ") {
                let (v, date) = version_heading(h).unwrap_or_else(|| panic!("bad version heading: {line}"));
                let d = date.unwrap_or_else(|| panic!("a version heading needs a date, like ## 1.2.3 (2026-01-31): {line}"));
                let ok = d.len() == 10 && d.chars().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() });
                assert!(ok, "bad date in: {line}");
                assert_eq!(h, format!("{v} ({d})"), "bad version heading: {line}");
                versions.push(v.split('.').map(|p| p.parse().unwrap()).collect());
            } else if let Some(section) = line.strip_prefix("### ") {
                assert!(["New", "Improved", "Fixed"].contains(&section), "unknown section: {line}");
            } else {
                assert!(line.is_empty() || line.starts_with("- ") || line.starts_with("  "), "unexpected line: {line}");
            }
        }
        assert!(versions.windows(2).all(|w| w[0] > w[1]), "CHANGELOG.md must list versions newest first, each once");
        let current = env!("CARGO_PKG_VERSION");
        let parts: Vec<u32> = current.split('.').map(|p| p.parse().unwrap()).collect();
        assert!(versions.contains(&parts), "Add a section for {current} to apps/desktop/CHANGELOG.md first.");
        assert!(entry(CHANGELOG, current).is_some_and(|e| !e.sections.is_empty()), "The {current} entry has no bullets.");
        let notes = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../../../docs/desktop-releases/{current}.md"));
        assert!(notes.is_file(), "Write docs/desktop-releases/{current}.md first.");
        let text = std::fs::read_to_string(notes).unwrap();
        assert!(!highlights(&text).is_empty(), "docs/desktop-releases/{current}.md needs a ### New section with bullets.");
    }
}
