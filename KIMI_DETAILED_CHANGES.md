# Детальный анализ изменений для каждого файла

## src/ClaudeService.ts → src/KimiService.ts

### Полный редизайн сервиса

```typescript
// СТАРАЯ СТРУКТУРА (ClaudeService)
// - Использует spawn с args: ["-p", prompt, "--output-format", "stream-json", "--verbose"]
// - Парсит JSONL с типами: system/init, assistant, result, error
// - Пишет .claude/settings.json
// - Поддерживает --resume session_id

// НОВАЯ СТРУКТУРА (KimiService)
// - Использует spawn с args: ["-c", prompt] или ["-c", prompt, "--print"]
// - Парсит plain text или упрощенный JSON (требует тестирования)
// - Пишет ~/.kimi/config.toml (или другой формат)
// - Возможно поддерживает resume через другой механизм
```

### Конкретные изменения:

| Строки | Текущий код | Новый код |
|--------|-------------|-----------|
| 1-50 | Импорты EventEmitter, spawn, path | Те же + возможно toml для config |
| 60-80 | `private cliPath`, `workingDir` | Оставить как есть |
| 81-167 | `writePermissionsConfig()` → `.claude/settings.json` | `writeKimiConfig()` → `~/.kimi/config.toml` |
| 168-206 | `sendMessage()` с Claude args | Новые args для Kimi |
| 207-276 | `childProcess.stdout.on('data')` парсинг JSONL | Новый парсер под формат Kimi |
| 277-410 | Обработка событий: init, assistant, result, toolUse | Адаптировать под Kimi events |
| 411-442 | `abort()`, `clearSession()` | Оставить аналогичным |

### Критический вопрос: Формат вывода Kimi

**Требуется тестирование:**
```bash
# Запустить и посмотреть формат вывода
kimi -c "Hello" --print
kimi -c "Analyze this file" < file.md --print
```

Возможные сценарии:
1. **Plain text** - просто текст в stdout
2. **Streaming chunks** - чанки текста по мере генерации
3. **JSON** - структурированный ответ

---

## src/types.ts

### Типы для замены:

```typescript
// ==================== СТАРЫЕ ТИПЫ (Claude) ====================

export type ClaudeModel = 
  | "claude-haiku-4-5-20251001" 
  | "claude-sonnet-4-5-20250929" 
  | "claude-opus-4-5-20251101";

export const CLAUDE_MODELS = [
  { value: "claude-haiku-4-5-20251001", label: "Haiku 4.5" },
  { value: "claude-sonnet-4-5-20250929", label: "Sonnet 4.5" },
  { value: "claude-opus-4-5-20251101", label: "Opus 4.5" }
];

export interface ClaudePermissions {
  webSearch: boolean;
  webFetch: boolean;
  task: boolean;
  fileRead: boolean;
  fileWrite: boolean;
  fileEdit: boolean;
  extendedThinking: boolean;
}

export const DEFAULT_CLAUDE_PERMISSIONS: ClaudePermissions = {
  webSearch: true,
  webFetch: true,
  task: true,
  fileRead: true,
  fileWrite: true,
  fileEdit: true,
  extendedThinking: false
};

export type CLIType = "claude";

export const CLI_INFO = {
  claude: { 
    name: "Claude Code", 
    description: "Anthropic Claude CLI", 
    available: true 
  }
};

// ==================== НОВЫЕ ТИПЫ (Kimi) ====================

export type KimiModel = 
  | "kimi-k2" 
  | "kimi-k2-thinking";

export const KIMI_MODELS = [
  { value: "kimi-k2", label: "Kimi K2" },
  { value: "kimi-k2-thinking", label: "Kimi K2 Thinking" }
];

export interface KimiPermissions {
  webSearch: boolean;
  webFetch: boolean;
  task: boolean;
  fileRead: boolean;
  fileWrite: boolean;
  fileEdit: boolean;
  // extendedThinking убран - это отдельная модель
}

export const DEFAULT_KIMI_PERMISSIONS: KimiPermissions = {
  webSearch: true,
  webFetch: true,
  task: true,
  fileRead: true,
  fileWrite: true,
  fileEdit: true
};

export type CLIType = "kimi";

export const CLI_INFO = {
  kimi: { 
    name: "Kimi Code", 
    description: "Moonshot AI Kimi CLI", 
    available: true 
  }
};

// AgentConfig обновить:
export interface AgentConfig {
  cliType: CLIType;  // "kimi"
  cliPath: string;
  model: KimiModel;  // вместо ClaudeModel
  permissions: KimiPermissions;
  enabledSkills: string[];
}
```

---

## src/cliDetector.ts

### Пути поиска CLI:

```typescript
// ==================== СТАРЫЕ ПУТИ (Claude) ====================

const COMMON_PATHS: Record<string, string[]> = {
  darwin: [
    `${process.env.HOME}/.local/bin/claude`,
    `/usr/local/bin/claude`,
    `/opt/homebrew/bin/claude`,
    `${process.env.HOME}/.npm/bin/claude`,
    // NVM paths...
  ],
  win32: [
    `${process.env.APPDATA}/npm/claude.cmd`,
    `C:/Program Files/nodejs/claude.cmd`,
  ],
  linux: [
    `${process.env.HOME}/.local/bin/claude`,
    `/usr/local/bin/claude`,
    `/usr/bin/claude`,
    // ...
  ]
};

const CLI_VERSION_COMMAND = "claude --version";
const EXPECTED_PATTERN = /claude/i;

// ==================== НОВЫЕ ПУТИ (Kimi) ====================

const COMMON_PATHS: Record<string, string[]> = {
  darwin: [
    `${process.env.HOME}/.local/bin/kimi`,
    `/opt/homebrew/bin/kimi`,
    `/usr/local/bin/kimi`,
    // uv tool install path
    `${process.env.HOME}/.cargo/bin/kimi`,
  ],
  win32: [
    `${process.env.LOCALAPPDATA}/bin/kimi.exe`,
    `${process.env.USERPROFILE}/.local/bin/kimi.exe`,
  ],
  linux: [
    `${process.env.HOME}/.local/bin/kimi`,
    `/usr/local/bin/kimi`,
    `/usr/bin/kimi`,
    `${process.env.HOME}/.cargo/bin/kimi`,
  ]
};

const CLI_VERSION_COMMAND = "kimi --version";
const EXPECTED_PATTERN = /kimi/i;
```

**Важно:** Kimi устанавливается через `uv tool install`, а не npm!

---

## src/settings.ts

### Ключевые изменения в UI:

```typescript
// ==================== СЕКЦИЯ: Установка CLI ====================

// СТАРОЕ (Claude):
new Setting(containerEl)
  .setName("Install Claude Code")
  .setDesc("npm i -g @anthropic-ai/claude-code")
  .addButton(button => 
    button.setButtonText("Copy command")
      .onClick(() => copyToClipboard("npm i -g @anthropic-ai/claude-code"))
  );

// НОВОЕ (Kimi):
new Setting(containerEl)
  .setName("Install Kimi Code")
  .setDesc("Requires uv package manager")
  .addButton(button => 
    button.setButtonText("Copy install script")
      .onClick(() => copyToClipboard(
        "curl -LsSf https://astral.sh/uv/install.sh | sh && uv tool install --python 3.13 kimi-cli"
      ))
  );

// ==================== СЕКЦИЯ: Выбор модели ====================

// СТАРОЕ:
dropdown.addOptions({
  "claude-haiku-4-5-20251001": "Haiku 4.5",
  "claude-sonnet-4-5-20250929": "Sonnet 4.5",
  "claude-opus-4-5-20251101": "Opus 4.5"
});

// НОВОЕ:
dropdown.addOptions({
  "kimi-k2": "Kimi K2",
  "kimi-k2-thinking": "Kimi K2 Thinking"
});

// ==================== СЕКЦИЯ: Permissions ====================

// Убрать Extended Thinking toggle (это теперь отдельная модель)

// ==================== СЕКЦИЯ: Системные инструкции ====================

// СТАРОЕ:
.setDesc("System Instructions (CLAUDE.md)")

// НОВОЕ:
.setDesc("System Instructions (KIMI.md)")
```

---

## src/ChatView.ts

### Ключевые изменения:

```typescript
// ==================== ИМПОРТЫ ====================

// СТАРЫЕ:
import { 
  CLAUDE_MODELS, 
  ClaudeModel, 
  StreamingEvent, 
  CompleteEvent 
} from "./types";

// НОВЫЕ:
import { 
  KIMI_MODELS, 
  KimiModel, 
  StreamingEvent, 
  CompleteEvent 
} from "./types";

// ==================== СВОЙСТВА КЛАССА ====================

// СТАРЫЕ:
private currentModel: ClaudeModel = "claude-sonnet-4-5-20250929";
private thinkingEnabled: boolean = false;
private contextWindowLimit = 180000; // 180k для Claude

// НОВЫЕ:
private currentModel: KimiModel = "kimi-k2";
// thinkingEnabled убран - используется модель kimi-k2-thinking
private contextWindowLimit = 230000; // 230k для Kimi (256k window)

// ==================== EVENT HANDLERS ====================

// СТАРЫЕ (Claude events):
this.plugin.claudeService.on("streaming", (data) => { ... });
this.plugin.claudeService.on("assistant", (data) => { ... });
this.plugin.claudeService.on("result", (data) => { ... });
this.plugin.claudeService.on("toolUse", (data) => { ... });

// НОВЫЕ (Kimi events):
this.plugin.kimiService.on("streaming", (data) => { ... });
this.plugin.kimiService.on("assistant", (data) => { ... });
// Возможно другие события - требует тестирования

// ==================== ОТПРАВКА СООБЩЕНИЯ ====================

// СТАРАЯ:
this.plugin.claudeService.sendMessage(message, this.sessionId, {
  model: this.currentModel,
  resume: hasExistingContext
});

// НОВАЯ:
this.plugin.kimiService.sendMessage(message, this.sessionId, {
  model: this.currentModel,
  // resume возможно не поддерживается или работает иначе
});

// ==================== EXTENDED THINKING ====================

// Убрать логику ultrathink: prefix
// Вместо этого переключение модели:
// kimi-k2 → kimi-k2-thinking для "thinking mode"
```

---

## src/UsageLimitsService.ts

### Полная переработка или удаление:

```typescript
// ==================== СТАРАЯ РЕАЛИЗАЦИЯ (Claude) ====================

// 1. Получение токена из Keychain (macOS) или ~/.claude/.credentials.json
// 2. API запрос: curl https://api.anthropic.com/api/oauth/usage
// 3. Парсинг: fiveHour, sevenDay, sevenDayOpus, sevenDaySonnet limits

// ==================== НОВАЯ РЕАЛИЗАЦИЯ (Kimi) ====================

// ВАРИАНТ A: Если Kimi не предоставляет API для лимитов
// → УДАЛИТЬ UsageLimitsService полностью
// → Убрать UI лимитов из настроек

// ВАРИАНТ B: Если есть альтернативный способ
// → Исследовать формат ~/.kimi/config.toml или другой source
// → Адаптировать парсер

// ВАРИАНТ C: Показывать только локальную статистику
// → Считать токены из ответов Kimi
// → Хранить в data.json
// → Показывать usage без rate limits
```

**Рекомендация:** Начать с Варианта A (удаление), добавить Вариант C позже.

---

## src/skills/SkillLoader.ts

### Изменение путей:

```typescript
// ==================== СТАРЫЙ ПУТЬ ====================

const TARGET_SKILL_DIR = ".claude/skills";
const TARGET_BUILTIN_DIR = ".claude/skills/.builtins";

// ==================== НОВЫЙ ПУТЬ ====================

const TARGET_SKILL_DIR = ".kimi/skills";
const TARGET_BUILTIN_DIR = ".kimi/skills/.builtins";
```

**Примечание:** Проверить что Kimi CLI действительно читает из `.kimi/skills/`

---

## src/systemPrompts.ts

### Обновление промптов:

```typescript
// ==================== СТРУКТУРА ====================

// Для каждого из 8 языков обновить:

const SYSTEM_PROMPTS: Record<SupportedLanguage, string> = {
  en: `
    # Kimi Code System Instructions
    
    You are Kimi, an AI assistant made by Moonshot AI.
    You are operating within Obsidian via the Kimichu plugin.
    
    ## Guidelines
    - Follow the user's instructions carefully
    - Use tools when appropriate
    - Respect file permissions
    ...
  `,
  ru: `
    # Системные инструкции Kimi Code
    
    Вы - Kimi, ИИ-ассистент от Moonshot AI.
    Вы работаете внутри Obsidian через плагин Kimichu.
    ...
  `,
  // ... остальные 6 языков
};
```

### Ключевые замены в текстах:
- "Claude" → "Kimi"
- "Anthropic" → "Moonshot AI"
- Убрать упоминания "Claude Code"
- Убрать специфичные для Claude инструкции

---

## src/settingsLocales.ts

### Полный список строк для замены:

```typescript
// Найти и заменить ВСЕ вхождения:

// "Claude" → "Kimi"
// "Claude Code" → "Kimi Code"
// "Claude CLI" → "Kimi CLI"
// "Anthropic" → "Moonshot AI"
// "@anthropic-ai/claude-code" → "kimi-cli"
// "CLAUDE.md" → "KIMI.md"
// ".claude" → ".kimi"

// Команды установки:
// "npm i -g @anthropic-ai/claude-code" → 
//   "curl -LsSf https://astral.sh/uv/install.sh | sh && uv tool install --python 3.13 kimi-cli"

// Ссылки на документацию:
// "https://docs.anthropic.com/..." → "https://www.kimi.com/code"
```

---

## src/main.ts

### Изменения:

```typescript
// ==================== ИМПОРТЫ ====================

// СТАРЫЕ:
import { ClaudeService } from "./ClaudeService";

// НОВЫЕ:
import { KimiService } from "./KimiService";

// ==================== СВОЙСТВА КЛАССА ====================

// СТАРЫЕ:
claudeService: ClaudeService;

// НОВЫЕ:
kimiService: KimiService;

// ==================== ONLOAD ====================

// СТАРЫЙ:
this.claudeService = new ClaudeService(cliPath, this.vaultPath);

// НОВЫЙ:
this.kimiService = new KimiService(cliPath, this.vaultPath);

// ==================== КОМАНДЫ ====================

// СТАРЫЕ:
this.addCommand({
  id: "open-claude-rock-chat",
  name: "Open Claude chat"
});

// НОВЫЕ:
this.addCommand({
  id: "open-kimi-chat",
  name: "Open Kimi chat"
});

// ==================== МИГРАЦИЯ НАСТРОЕК ====================

// СТАРАЯ:
cliType: "claude",
model: "claude-sonnet-4-5-20250929",

// НОВАЯ:
cliType: "kimi",
model: "kimi-k2",
```

---

## manifest.json

```json
{
  "id": "kimi-code-obsidian",
  "name": "Kimi Code",
  "version": "1.0.0",
  "minAppVersion": "1.4.0",
  "description": "Kimi AI agent with full vault access — read, edit, search web.",
  "author": "Timofey Grushko",
  "isDesktopOnly": true
}
```

---

## package.json

```json
{
  "name": "kimi-code-obsidian",
  "version": "1.0.0",
  "description": "Kimi Code integration for Obsidian",
  "keywords": ["obsidian", "kimi", "ai", "moonshot", "plugin"],
  "scripts": {
    "dev": "node esbuild.config.mjs",
    "build": "tsc && node esbuild.config.mjs production",
    "install-plugin": "cp main.js styles.css manifest.json ~/vault/.obsidian/plugins/kimi-code-obsidian/"
  }
}
```

---

## README.md / README_RU.md

### Структура изменений:

1. **Заголовок:** "Kimichu - Kimi Code for Obsidian" → "Kimi Code for Obsidian"

2. **Описание:** 
   - Убрать упоминания Claude/Anthropic
   - Добавить про Moonshot AI / Kimi

3. **Установка:**
   ```markdown
   ## Installation
   
   1. Install uv package manager:
      \`\`\`bash
      curl -LsSf https://astral.sh/uv/install.sh | sh
      \`\`\`
   
   2. Install Kimi CLI:
      \`\`\`bash
      uv tool install --python 3.13 kimi-cli
      \`\`\`
   
   3. Authorize:
      \`\`\`bash
      kimi
      # Then use /login command
      \`\`\`
   
   4. Install plugin in Obsidian
   ```

4. **Фичи:**
   - Обновить список моделей
   - Обновить лимиты (256k context для Kimi)

5. **Скриншоты:** Обновить если есть

6. **Ссылки:**
   - Документация Kimi: https://www.kimi.com/code
   - GitHub: https://github.com/MoonshotAI/kimi-cli

---

## CLAUDE.md → KIMI.md

### Автоматическая генерация:

```typescript
// В src/systemPrompts.ts или аналогичном файле

export function generateKimiMd(language: SupportedLanguage): string {
  return SYSTEM_PROMPTS[language];
}

// Генерация при:
// - Первом запуске плагина
// - Смене языка
// - Обновлении плагина
```

### Содержимое KIMI.md:

```markdown
---
generated_for: kimi-code-obsidian
language: en
version: 1.0.0
---

# Kimi Code System Instructions

## Role
You are Kimi, an AI assistant created by Moonshot AI, operating within Obsidian via the Kimichu plugin.

## Capabilities
- Read and edit markdown files
- Search the web
- Use skills for specialized tasks
- Work with Obsidian-specific features

## Guidelines
1. Be helpful and accurate
2. Respect file permissions
3. Use skills when appropriate
4. Follow the user's style preferences

## Vault Structure
...

## Skills Available
...
```

---

## Сводная таблица всех изменений

| Файл | Изменений | Критичность | Время (оценка) |
|------|-----------|-------------|----------------|
| `ClaudeService.ts` → `KimiService.ts` | Полный rewrite | 🔴 | 4-6 часов |
| `types.ts` | Замена типов | 🔴 | 1 час |
| `cliDetector.ts` | Новые пути | 🔴 | 1 час |
| `ChatView.ts` | Импорты, модели, events | 🟠 | 2-3 часа |
| `settings.ts` | UI, onboarding | 🟠 | 2-3 часа |
| `UsageLimitsService.ts` | Удаление/адаптация | 🟠 | 1-2 часа |
| `settingsLocales.ts` | 100+ строк | 🟡 | 2 часа |
| `systemPrompts.ts` | 8 языков | 🟡 | 2 часа |
| `main.ts` | Импорты, имена | 🟡 | 1 час |
| `skills/SkillLoader.ts` | Путь | 🟡 | 30 мин |
| `skillLocales.ts` | Строки | 🟢 | 30 мин |
| `buttonLocales.ts` | Строки | 🟢 | 15 мин |
| `commands.ts` | Имена | 🟢 | 15 мин |
| `manifest.json` | Метаданные | 🟢 | 10 мин |
| `package.json` | Метаданные | 🟢 | 10 мин |
| `README*.md` | Документация | 🟢 | 2 часа |
| `CLAUDE.md` → `KIMI.md` | Переименование | 🟢 | 30 мин |
| **ИТОГО** | | | **~20-25 часов** |

---

## Порядок реализации (оптимальный)

1. **Подготовка**
   - Создать бэкап
   - Новая git ветка

2. **Core (блокирующие зависимости)**
   - `types.ts` - все типы
   - `cliDetector.ts` - пути к kimi
   - `KimiService.ts` - новый сервис

3. **Integration**
   - `main.ts` - подключение сервиса
   - `ChatView.ts` - UI интеграция
   - `settings.ts` - настройки

4. **Secondary**
   - `UsageLimitsService.ts` - убрать/адаптировать
   - `skills/SkillLoader.ts` - пути
   - `systemPrompts.ts` - промпты

5. **Polish**
   - Все файлы локализации
   - `commands.ts`
   - Манифесты
   - README
   - KIMI.md

6. **Testing**
   - Компиляция
   - Базовые сценарии
   - Edge cases

---

**Дата:** 2026-01-29  
**Версия документа:** 1.0
