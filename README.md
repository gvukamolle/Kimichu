# Kimichu

**Kimi directly in Obsidian.** Kimi Code CLI integration for working with notes — full power of Kimi without web interface limitations.

---

## What is this?

Kimichu is an Obsidian plugin that integrates Kimi Code CLI directly into your note vault:
- **Kimi** (Moonshot AI) — powerful analysis, reasoning, thinking mode for complex tasks

Not just a chatbot, but a full-featured agent with access to your vault. It **sees your notes**, can **edit them**, **search the web**, and work within the context of your knowledge base.

### Why is this cool?

- **Direct work with notes** — mention files via `@`, the agent sees their content and can edit them
- **Fine-tuned agent** — permissions, models, Thinking mode, personalization
- **Skills system** — 6 built-in skills for Obsidian + custom skill support
- **Usage statistics** — token tracking, visual limits, daily history
- **One-click editing** — AI responses can be instantly inserted into notes (replace, append, copy)
- **Web search and analysis** — Kimi can search and read web pages (configurable permissions)
- **Thinking mode** — deep analysis for complex tasks through Kimi K2.5 Thinking
- **8 interface languages** — Russian, English, French, German, Spanish, Hindi, Chinese, Japanese
- **Slash commands** — quick actions: `/summarize`, `/translate`, `/rewrite` and more + custom commands
- **Model selection** — Kimi K2.5 / Kimi K2.5 Thinking

---

## Features

### Fine-tuned Agent

**Models:**
| Model | Characteristic |
|-------|---------------|
| **Kimi K2.5** | Fast and balanced — optimal for most tasks |
| **Kimi K2.5 Thinking** | Deep analysis with reasoning — for complex tasks |

**Permissions:**
| Permission | Description |
|------------|-------------|
| `fileRead` | Read files from vault |
| `fileWrite` | Create new files |
| `fileEdit` | Edit existing files |
| `webSearch` | Search the internet |
| `webFetch` | Load and analyze web pages |
| `task` | Run sub-agents for complex tasks |
| `thinking` | Deep analysis mode |

**Thinking mode:**
Enable for tasks requiring deep analysis — Kimi will "think out loud" before responding. Especially useful for:
- Complex analytical tasks
- Multi-step reasoning
- Tasks with ambiguous requirements

**Personalization:**
Customize the agent:
- Your name and role
- Work context (what you do)
- Preferred communication style
- Current focus/projects

### Skills System

6 built-in skills for working with Obsidian:

| Skill | Description |
|-------|-------------|
| `obsidian-markdown` | Creating and editing Markdown notes |
| `obsidian-canvas` | Working with Canvas (visual boards) |
| `obsidian-base` | Working with Bases (structured DBs) |
| `obsidian-links` | Understanding the link graph (backlinks, outlinks) |
| `obsidian-tags` | Working with tags and hierarchies |
| `obsidian-dataview` | Writing Dataview queries |

**Custom skills:**
Create your own skills in `.kimichu/skills/<skill-name>/SKILL.md`

### Working with Notes
- Mention files via `@` — agent sees content
- Attach files and images
- "Replace", "Append", "Copy" buttons for quick response insertion
- Create new notes from AI responses

### Built-in Commands
| Command | Description |
|---------|-------------|
| `/summarize` | Brief summary of a note |
| `/translate` | Translate to specified language |
| `/rewrite` | Rewrite more clearly |
| `/expand` | Develop and expand ideas |
| `/fix` | Fix errors and typos |
| `/bullets` | Convert to bullet list |
| `/questions` | Generate questions on the topic |
| `/difficulty` | Explain simpler or more complex |
| `/compact` | Compress conversation context |

### Usage Statistics
- **Token tracking** — input/output tokens for each session
- **Cache tokens** — display of cache_read and cache_creation tokens
- **Visual limits** — progress bars for usage limits
- **Daily history** — view usage for recent days

---

## Requirements

- **Kimi API key or OAuth** — for accessing Kimi models
- **Kimi Code CLI** — free tool from Moonshot AI
- **Python 3.12+ and uv** — for CLI operation
- **Obsidian Desktop** — plugin works only on desktop version

---

## Installation

### Quick Start (Recommended)

**Kimichu includes built-in onboarding** that automatically guides you through the entire setup process:

1. **Install Plugin:**
   - **From Community Plugins:** Settings → Community plugins → Search "Kimichu" → Install → Enable
   - **Manual:** Download release from GitHub, extract to `<vault>/.obsidian/plugins/kimichu/`

2. **First Launch:**
   - Open Kimichu chat view
   - Plugin will automatically detect missing dependencies
   - Follow the interactive setup wizard with platform-specific instructions

**The onboarding will help you install:**
- Python 3.12+ and uv (if not installed) — with instructions for macOS/Windows/Linux
- Kimi Code CLI — with one-click terminal commands
- API key or OAuth authentication — guided authorization flow

### Manual Installation (Advanced Users)

If you prefer manual setup:

**1. Install Python 3.12+ and uv** (if not installed)
- **macOS/Linux:**
```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```
- **Windows:**
```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

**2. Install Kimi CLI:**
```bash
uv tool install kimi-cli
```

**3. Authentication:**
```bash
kimi auth
```
Follow the prompts to enter your API key or complete OAuth authorization.

**4. Install Plugin** (see Quick Start above)

---

## Usage

### Basic
Just type in chat — Kimi will respond. Use `@` to mention files from your vault.

### Commands
Start a message with `/` to see available commands. For example:
- `/summarize` — create summary of current note
- `/translate english` — translate to English

### Context
- **@file.md** — Kimi sees file content
- **File attachment** — drag file to chat or use button
- **Selected text** — select text in note, right-click and choose "Kimichu: Mention in request"

### Response Buttons
After Kimi's response, buttons appear:
- **Replace** — replace content of current note
- **Append** — add to end of note
- **Copy** — copy to clipboard
- **New page** — create new note with response

---

## Configuration

Open **Settings → Kimichu** for configuration:

### Models
- **Kimi K2.5** — fast, balanced, optimal for most tasks
- **Kimi K2.5 Thinking** — deep analysis with reasoning, for complex tasks

### Permissions
Control Kimi's capabilities:
- **Files** — read, write, edit
- **Web** — search and load pages
- **Sub-agents** — run additional tasks
- **Thinking mode** — deep analysis

### Skills
Choose skills needed for your work:
- Markdown, Canvas, Bases, Links, Tags, Dataview
- Create your own skills

### Personalization
Set up context for more relevant responses:
- Name and role
- Work context
- Communication style
- Current projects

### Commands
- Enable/disable built-in commands
- Create custom slash commands with arbitrary prompts

### Interface Language
Choice of 8 languages: Russian, English, French, German, Spanish, Hindi, Chinese, Japanese.

---

## Troubleshooting

### CLI not found
Run `uv tool install kimi-cli` and check `kimi --version`

### Authorization error
Run `kimi auth` in terminal and re-authorize

### Token expired
CLI automatically refreshes tokens. If not working — re-authorize via `kimi auth`

### Plugin not appearing
Reload Obsidian (`Cmd/Ctrl + R`)

### High token usage
Check statistics in settings, use standard model (K2.5) instead of Thinking mode

---

## Development

### Building from source

```bash
git clone https://github.com/gvukamolle/Kimichu.git
cd Kimichu
npm install
npm run build
```

### Installing to vault

```bash
npm run install-plugin [path-to-vault]
```

Default path: `/Users/timofeygrushko/Documents/Big Base`

After installation, reload Obsidian (`Cmd/Ctrl + R`) and enable the plugin in settings.

### Available scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Watch mode — auto-rebuild on changes |
| `npm run build` | Production build (type check + bundle) |
| `npm run install-plugin` | Install plugin to vault via symlink |
| `npm run lint` | Run ESLint |

---

## Author

[Timofey Grushko](https://github.com/gvukamolle)

## License

MIT
