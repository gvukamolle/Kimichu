# 📋 План миграции с Claude Code на Kimi Code

## Executive Summary

| Параметр | Значение |
|----------|----------|
| **Объём кода** | ~17,220 строк TypeScript |
| **Ключевых файлов** | 12+ |
| **Сложность** | Высокая (архитектурные изменения) |
| **Оценка времени** | 3-5 дней интенсивной работы |

---

## 🔍 Ключевые различия Claude Code vs Kimi Code

| Аспект | Claude Code | Kimi Code | Влияние |
|--------|-------------|-----------|---------|
| **CLI команда** | `claude` | `kimi` | Заменить везде |
| **Аргументы** | `-p prompt --output-format stream-json` | `-c "prompt" --print` или интерактивный | Переписать spawn логику |
| **Вывод** | JSONL stream | Plain text или JSON | Новый парсер |
| **Модели** | Haiku/Sonnet/Opus 4.5 | Kimi K2, Kimi K2 Thinking | Новые типы |
| **Credentials** | Keychain / `~/.claude/.credentials.json` | `~/.kimi/config.toml` | Новый парсер |
| **Permissions** | `.claude/settings.json` allow/deny | `~/.kimi/config.toml` [approval] | Новый формат |
| **Skills path** | `.claude/skills/` | `.kimi/skills/` | Заменить пути |
| **Extended Thinking** | Есть (`ultrathink:`) | Есть (отдельная модель K2 Thinking) | Адаптировать |
| **Установка** | `npm i -g @anthropic-ai/claude-code` | `uv tool install kimi-cli` | Обновить onboarding |
| **MCP** | Поддержка | Native поддержка | Добавить поддержку |
| **Subagents** | `Task` tool | `LaborMarket`/`Task` | Аналогично |
| **Rate limits** | API anthropic.com | Требует исследования | Возможно убрать |
| **Shell mode** | Нет | Ctrl+X переключение | Можно добавить фичу |

---

## 📁 Файлы для модификации (приоритет по критичности)

### 🔴 Критический приоритет (базовая работоспособность)

| Файл | Строки | Что менять | Трудоёмкость |
|------|--------|------------|--------------|
| `src/ClaudeService.ts` | 442 | Полная замена на KimiService | Высокая |
| `src/types.ts` | 357 | Типы моделей, permissions, CLIType | Средняя |
| `src/cliDetector.ts` | 185 | Пути поиска kimi вместо claude | Средняя |

### 🟠 Высокий приоритет (UI и функциональность)

| Файл | Строки | Что менять | Трудоёмкость |
|------|--------|------------|--------------|
| `src/ChatView.ts` | 4,047 | Модели, event handlers, лимиты | Высокая |
| `src/settings.ts` | 2,360 | Onboarding, установка, модели | Высокая |
| `src/UsageLimitsService.ts` | 184 | Credentials и API лимитов | Средняя |

### 🟡 Средний приоритет (локализация и скилы)

| Файл | Строки | Что менять | Трудоёмкость |
|------|--------|------------|--------------|
| `src/settingsLocales.ts` | 2,300 | Все строки "Claude" → "Kimi" | Высокая |
| `src/skillLocales.ts` | ~500 | Упоминания Claude | Низкая |
| `src/skills/SkillLoader.ts` | ~400 | Путь `.claude/skills/` → `.kimi/skills/` | Низкая |
| `src/systemPrompts.ts` | ~800 | Убрать упоминания Claude | Средняя |
| `src/buttonLocales.ts` | ~200 | Упоминания Claude | Низкая |

### 🟢 Низкий приоритет (манифесты и документация)

| Файл | Что менять |
|------|------------|
| `manifest.json` | description, name |
| `package.json` | keywords, description |
| `CLAUDE.md` | Переименовать/обновить |
| `README.md` | Вся документация |
| `README_RU.md` | Русская документация |
| `PROJECT.md` | Описание проекта |
| `skills-structure-guide.md` | Упоминания Claude |

---

## 🗺️ Пошаговый план миграции

### Фаза 1: Подготовка инфраструктуры (День 1)

#### 1.1 Создать бэкап и новую ветку
```bash
git checkout -b feature/kimi-migration
```

#### 1.2 Обновить типы и константы (`src/types.ts`)

**Задачи:**
- [ ] Заменить `CLIType = "claude"` на `CLIType = "kimi"`
- [ ] Создать типы моделей Kimi:
  ```typescript
  export type KimiModel = "kimi-k2" | "kimi-k2-thinking";
  export const KIMI_MODELS = [
    { value: "kimi-k2", label: "Kimi K2" },
    { value: "kimi-k2-thinking", label: "Kimi K2 Thinking" }
  ];
  ```
- [ ] Обновить `KimiPermissions` (структура может отличаться)
- [ ] Обновить `CLI_INFO` объект
- [ ] Обновить `AgentConfig` для использования Kimi типов

**Пример изменения:**
```typescript
// Было:
export type CLIType = "claude";
export type ClaudeModel = "claude-haiku-4-5-20251001" | ...;

// Стало:
export type CLIType = "kimi";
export type KimiModel = "kimi-k2" | "kimi-k2-thinking";
```

#### 1.3 Обновить детектор CLI (`src/cliDetector.ts`)

**Задачи:**
- [ ] Заменить пути поиска:
  - macOS: `~/.local/bin/kimi`, `/opt/homebrew/bin/kimi`
  - Linux: `~/.local/bin/kimi`, `/usr/bin/kimi`
  - Windows: `%APPDATA%\..\Local\bin\kimi.exe`
- [ ] Обновить команду проверки версии: `kimi --version`
- [ ] Учесть что Kimi устанавливается через `uv`, не npm

**Важно:** Kimi использует `uv tool install`, путь может отличаться!

---

### Фаза 2: Core Service рефакторинг (День 1-2)

#### 2.1 Создать новый `KimiService.ts`

**Задачи:**
- [ ] Скопировать структуру `ClaudeService.ts`
- [ ] Изменить spawn команду:
  ```typescript
  // Было (Claude):
  const args = ["-p", prompt, "--output-format", "stream-json", "--verbose"];
  
  // Стало (Kimi):
  const args = ["-c", prompt, "--print"]; // или без --print для streaming
  ```
- [ ] Адаптировать парсинг вывода:
  - Claude: JSONL формат с типами `system/init`, `assistant`, `result`
  - Kimi: plain text или упрощенный JSON
- [ ] Обновить permissions config:
  - Было: `.claude/settings.json` с JSON структурой
  - Стало: `~/.kimi/config.toml` с TOML структурой

**Критические отличия в формате вывода:**
```typescript
// Claude (JSONL):
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Hello"}]}}
{"type":"result","subtype":"success","usage":{"input_tokens":100,"output_tokens":50}}

// Kimi (предположительно plain text или проще JSON):
// Требует тестирования реального вывода!
```

#### 2.2 Обновить обработку credentials (`src/UsageLimitsService.ts`)

**Задачи:**
- [ ] Исследовать формат хранения credentials Kimi CLI
- [ ] Вероятно: `~/.kimi/config.toml` или `~/.kimi/.credentials`
- [ ] Убрать или адаптировать API вызовы лимитов
  - Claude: `api.anthropic.com/api/oauth/usage`
  - Kimi: возможно встроено в CLI или другой endpoint

**Решение:** Если Kimi не предоставляет API для лимитов, убрать эту функциональность из UI.

---

### Фаза 3: UI и настройки (День 2-3)

#### 3.1 Обновить `src/settings.ts`

**Задачи:**
- [ ] Заменить "Claude Code" на "Kimi Code" во всех labels
- [ ] Обновить команды установки:
  ```typescript
  // Было:
  "npm i -g @anthropic-ai/claude-code"
  
  // Стало:
  "curl -LsSf https://astral.sh/uv/install.sh | sh && uv tool install --python 3.13 kimi-cli"
  ```
- [ ] Обновить ссылку на системные инструкции: `CLAUDE.md` → `KIMI.md`
- [ ] Обновить выбор моделей (dropdown)
- [ ] Адаптировать permissions UI (если Kimi имеет другую структуру)
- [ ] Убрать или адаптировать Extended Thinking toggle

#### 3.2 Обновить `src/ChatView.ts`

**Задачи:**
- [ ] Заменить импорты моделей (`CLAUDE_MODELS` → `KIMI_MODELS`)
- [ ] Обновить event listeners (новые типы событий от KimiService)
- [ ] Обновить лимиты контекста:
  - Claude: 200k context window
  - Kimi: 256k context window (преимущество!)
- [ ] Адаптировать обработку ответов (новый формат)
- [ ] Обновить логику Extended Thinking (Kimi K2 Thinking вместо ultrathink)

#### 3.3 Обновить все файлы локализации

**Файлы:**
- `src/settingsLocales.ts`
- `src/skillLocales.ts`
- `src/buttonLocales.ts`

**Задачи:**
- [ ] Заменить "Claude" → "Kimi" во всех строках
- [ ] Заменить "Anthropic" → "Moonshot AI"
- [ ] Обновить команды установки на всех 8 языках
- [ ] Обновить ссылки на документацию

**Пример для русского:**
```typescript
// Было:
cliPath: "Путь к Claude CLI",
installWith: "Установка: npm i -g @anthropic-ai/claude-code",

// Стало:
cliPath: "Путь к Kimi CLI",
installWith: "Установка: curl -LsSf https://code.kimi.com/install.sh | bash",
```

---

### Фаза 4: Скилы и системные промпты (День 3)

#### 4.1 Обновить `src/skills/SkillLoader.ts`

**Задачи:**
- [ ] Изменить путь синхронизации:
  ```typescript
  // Было:
  const targetDir = path.join(this.vaultPath, ".claude", "skills");
  
  // Стало:
  const targetDir = path.join(this.vaultPath, ".kimi", "skills");
  ```

#### 4.2 Обновить системные промпты (`src/systemPrompts.ts`)

**Задачи:**
- [ ] Убрать упоминания "Claude", "Anthropic"
- [ ] Обновить инструкции для Kimi (различия в поведении)
- [ ] Сохранить 8 языков

#### 4.3 Переименовать `CLAUDE.md` → `KIMI.md`

**Задачи:**
- [ ] Обновить генерацию файла
- [ ] Обновить все ссылки в коде
- [ ] Обновить `.gitignore` если нужно

---

### Фаза 5: Main plugin и команды (День 3-4)

#### 5.1 Обновить `src/main.ts`

**Задачи:**
- [ ] Заменить `ClaudeService` на `KimiService`
- [ ] Обновить команды: `open-claude-rock-chat` → `open-kimi-chat`
- [ ] Обновить миграцию настроек для нового `cliType`
- [ ] Обновить инициализацию

#### 5.2 Обновить `src/commands.ts`

**Задачи:**
- [ ] Заменить упоминания Claude на Kimi
- [ ] Обновить slash команды если нужно

---

### Фаза 6: Манифесты и документация (День 4)

#### 6.1 Обновить `manifest.json`

```json
{
  "id": "kimi-code-obsidian",
  "name": "Kimi Code",
  "description": "Kimi AI agent with full vault access — read, edit, search web."
}
```

#### 6.2 Обновить `package.json`

```json
{
  "name": "kimi-code-obsidian",
  "keywords": ["obsidian", "kimi", "ai", "moonshot"]
}
```

#### 6.3 Обновить все README файлы

- [ ] `README.md` (EN)
- [ ] `README_RU.md` (RU)
- [ ] `PROJECT.md`
- [ ] `skills-structure-guide.md`
- [ ] Другие .md файлы

**Что менять:**
- Описание установки Kimi CLI
- Скриншоты (если есть)
- Все упоминания Claude → Kimi
- Ссылки на документацию Kimi

---

### Фаза 7: Тестирование и отладка (День 4-5)

#### 7.1 Тестирование базовой функциональности

- [ ] Установить Kimi CLI: `uv tool install kimi-cli`
- [ ] Авторизоваться: `kimi` → `/login`
- [ ] Проверить детекцию пути CLI
- [ ] Проверить отправку сообщения
- [ ] Проверить получение ответа
- [ ] Проверить обработку ошибок

#### 7.2 Тестирование функций

- [ ] Прикрепление файлов
- [ ] Упоминание файлов (@)
- [ ] Slash команды
- [ ] Скилы (включая built-in)
- [ ] Создание новых скилов
- [ ] Permissions
- [ ] Сессии чатов
- [ ] Сохранение/восстановление сессий

#### 7.3 Тестирование edge cases

- [ ] Ошибка аутентификации
- [ ] Rate limit (если есть)
- [ ] Ошибка CLI не найден
- [ ] Пустой ответ
- [ ] Длинные сообщения

---

## 🔧 Технические детали реализации

### Новая структура KimiService

```typescript
// src/KimiService.ts
export class KimiService extends EventEmitter {
  private cliPath: string;
  private workingDir: string;
  private processes: Map<string, ChildProcess> = new Map();
  
  constructor(cliPath: string, workingDir: string) {
    super();
    this.cliPath = cliPath;
    this.workingDir = workingDir;
  }
  
  async sendMessage(
    prompt: string,
    sessionId: string,
    options?: {
      model?: KimiModel;
      resume?: boolean;
    }
  ): Promise<void> {
    const args = ["-c", prompt];
    
    if (options?.model) {
      // Kimi может поддерживать --model флаг
      args.push("--model", options.model);
    }
    
    const childProcess = spawn(this.cliPath, args, {
      cwd: this.workingDir,
      env: { ...process.env, PATH: this.getEnhancedPath() },
      stdio: ["pipe", "pipe", "pipe"]
    });
    
    // Обработка stdout - формат отличается от Claude!
    childProcess.stdout?.on("data", (chunk) => {
      this.handleOutput(chunk.toString(), sessionId);
    });
    
    // ... остальная логика
  }
  
  private handleOutput(output: string, sessionId: string): void {
    // Kimi выводит plain text или JSON?
    // Требует тестирования!
  }
}
```

### Permissions конфигурация (TOML)

```toml
# ~/.kimi/config.toml (или .kimi/settings.toml)
[approval]
shell = "ask"        # "ask" | "auto"
file_write = "ask"
file_edit = "ask"

[permissions]
allowed_paths = ["./**/*.md"]
denied_paths = ["./.obsidian/**", "./.trash/**"]
```

### Сравнение Event структур

| Событие | Claude | Kimi | Действие |
|---------|--------|------|----------|
| Инициализация | `system/init` с `session_id` | ? | Адаптировать |
| Текст | `assistant` с `content[]` | Plain text или `output` | Адаптировать |
| Тулзы | `toolUse` | ? | Исследовать |
| Результат | `result` с `usage` | ? | Адаптировать |
| Ошибка | `error` | STDERR | Адаптировать |
| Compact | `system/compact_boundary` | ? | Возможно убрать |

---

## ⚠️ Риски и решения

| Риск | Вероятность | Влияние | Решение |
|------|-------------|---------|---------|
| Kimi CLI не поддерживает программный режим | Средняя | Критическое | Использовать интерактивный режим с stdin/stdout |
| Формат вывода сильно отличается | Высокая | Высокое | Написать адаптер/парсер |
| Нет API для лимитов | Средняя | Среднее | Убрать UI лимитов |
| Skills не совместимы | Низкая | Среднее | Проверить формат SKILL.md |
| Различия в permissions | Средняя | Среднее | Адаптировать под TOML |
| MCP конфликты | Низкая | Низкое | Настроить MCP отдельно |

---

## 📝 Чеклист перед релизом

- [ ] Все тесты проходят
- [ ] Код компилируется без ошибок
- [ ] Локализации обновлены (все 8 языков)
- [ ] Документация обновлена
- [ ] Onboarding работает корректно
- [ ] Базовые сценарии протестированы
- [ ] Ошибки обрабатываются корректно
- [ ] Старые сессии мигрируются или очищаются
- [ ] Manifest обновлён
- [ ] README актуальны

---

## 🚀 Дополнительные улучшения (опционально)

После базовой миграции можно добавить:

1. **Поддержка MCP** - Kimi имеет native MCP поддержку
2. **Shell Mode** - интеграция Ctrl+X переключения
3. **Checkpoint/Undo** - Kimi поддерживает "time travel"
4. **YOLO Mode** - авто-одобрение операций
5. **ACP Protocol** - для IDE-интеграции

---

## 📚 Полезные ссылки

- Kimi CLI Docs: https://moonshotai.github.io/kimi-cli/en/
- Kimi CLI GitHub: https://github.com/MoonshotAI/kimi-cli
- Kimi Agent SDK: https://github.com/MoonshotAI/kimi-agent-sdk
- MCP Spec: https://modelcontextprotocol.io

---

**Дата создания плана:** 2026-01-29  
**Версия:** 1.0
