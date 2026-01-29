import { Plugin, FileSystemAdapter, Menu, Editor, MarkdownView, Notice } from "obsidian";
import { execSync } from "child_process";
import { KimichuChatView, KIMICHU_VIEW_TYPE } from "./ChatView";
import { KimiService } from "./KimiService";
import { KimichuSettingTab } from "./settings";
import type { KimichuSettings, ChatSession, PluginData, AgentConfig, CLIType, KimiModel } from "./types";
import { DEFAULT_SETTINGS } from "./types";
import { detectCLIPath } from "./cliDetector";
import { SkillLoader, CreateSkillModal, ValidateSkillModal, SkillSelectorModal } from "./skills";

const MAX_SESSIONS = 20;

export default class KimichuPlugin extends Plugin {
	settings: KimichuSettings;
	kimiService: KimiService;
	skillLoader: SkillLoader;
	sessions: ChatSession[] = [];
	currentSessionId: string | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();

		// Initialize services with vault path as working directory
		const vaultPath = this.app.vault.adapter instanceof FileSystemAdapter
			? this.app.vault.adapter.getBasePath()
			: process.cwd();

		// Get agent config
		const kimiAgent = this.getAgentByCliType("kimi");

		// Kimi service
		this.kimiService = new KimiService(kimiAgent?.cliPath || "kimi", vaultPath);
		// Set config directory from vault (may be customized by user, not always .obsidian)
		this.kimiService.setConfigDir(this.app.vault.configDir);
		if (kimiAgent?.permissions) {
			this.kimiService.setPermissions(kimiAgent.permissions);
		}

		// Initialize skill loader
		this.skillLoader = new SkillLoader(this.app.vault);
		this.skillLoader.initialize();
		console.debug(`Kimichu: Loaded ${this.skillLoader.getSkillReferences().length} skills`);

		// Sync skills for all agents on startup
		this.syncAllAgentSkills();

		// Register the chat view (check if already registered for hot reload)
		// @ts-ignore - viewRegistry is not in public API but exists
		const viewRegistry = this.app.viewRegistry;
		if (!viewRegistry?.typeByExtension?.[KIMICHU_VIEW_TYPE] && !viewRegistry?.viewByType?.[KIMICHU_VIEW_TYPE]) {
			this.registerView(
				KIMICHU_VIEW_TYPE,
				(leaf) => new KimichuChatView(leaf, this)
			);
		} else {
			console.debug("Kimichu: View type already registered (hot reload)");
		}

		// Add ribbon icon to open chat
		this.addRibbonIcon("gem", "Open chat", () => {
			void this.activateView();
		});

		// Add command to open chat
		this.addCommand({
			id: "open-kimi-chat",
			name: "Open Kimi chat",
			callback: () => this.activateView()
		});

		// Add command to start new chat
		this.addCommand({
			id: "new-kimi-chat",
			name: "New Kimi chat",
			callback: async () => {
				await this.activateView();
			}
		});

		// ==================== Skills Commands ====================

		// Command: Create new skill
		this.addCommand({
			id: "create-new-skill",
			name: "Create new skill",
			callback: () => {
				new CreateSkillModal(
					this.app,
					this.skillLoader,
					this.settings.language,
					(skillId: string) => {
						this.skillLoader.refresh();
						this.syncAllAgentSkills();
						new Notice(`Skill "${skillId}" created successfully`);
					}
				).open();
			}
		});

		// Command: Validate skill
		this.addCommand({
			id: "validate-skill",
			name: "Validate skill",
			callback: () => {
				const vaultSkills = this.skillLoader.getSkillReferences().filter(s => !s.isBuiltin);

				if (vaultSkills.length === 0) {
					new Notice("No custom skills found in .kimichu/skills/");
					return;
				}

				new SkillSelectorModal(
					this.app,
					vaultSkills,
					this.settings.language,
					(skillId: string) => {
						new ValidateSkillModal(this.app, this.skillLoader, skillId, this.settings.language).open();
					}
				).open();
			}
		});

		// Command: Refresh skills
		this.addCommand({
			id: "refresh-skills",
			name: "Refresh skills",
			callback: () => {
				this.skillLoader.refresh();
				this.syncAllAgentSkills();
				const count = this.skillLoader.getSkillReferences().length;
				new Notice(`Skills refreshed. Found ${count} skills.`);
			}
		});

		// Add settings tab
		this.addSettingTab(new KimichuSettingTab(this.app, this));

		// Add context menu item to mention selected text in chat
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor, view: MarkdownView) => {
				const selection = editor.getSelection();
				if (selection && selection.trim().length > 0) {
					menu.addItem((item) => {
						item.setTitle("Kimichu: Упомянуть при запросе")
							.setIcon("text-cursor")
							.onClick(() => {
								// Get cursor positions for precise replacement later
								const from = editor.getCursor("from");
								const to = editor.getCursor("to");
								const filePath = view.file?.path || "";

								void this.mentionSelectedText(selection, view.file?.basename || "Editor", {
									filePath,
									startLine: from.line,
									startCh: from.ch,
									endLine: to.line,
									endCh: to.ch
								});
							});
					});
				}
			})
		);

		console.debug("Kimichu plugin loaded");
	}

	// Add selected text to chat context with position info
	async mentionSelectedText(
		text: string,
		source: string,
		position?: {
			filePath: string;
			startLine: number;
			startCh: number;
			endLine: number;
			endCh: number;
		}
	): Promise<void> {
		await this.activateView();

		const leaves = this.app.workspace.getLeavesOfType(KIMICHU_VIEW_TYPE);
		if (leaves.length === 0) return;

		const chatView = leaves[0]?.view as KimichuChatView;
		if (chatView && typeof chatView.addSelectedText === "function") {
			chatView.addSelectedText(text, source, position);
		}
	}

	onunload(): void {
		// Abort all running processes
		this.kimiService.abortAll();
		console.debug("Kimichu plugin unloaded");
	}

	// ==================== Agent Helper Methods ====================

	getAgentById(id: string): AgentConfig | undefined {
		return this.settings.agents.find(a => a.id === id);
	}

	getAgentByCliType(type: CLIType): AgentConfig | undefined {
		return this.settings.agents.find(a => a.cliType === type);
	}

	getDefaultAgent(): AgentConfig | undefined {
		if (this.settings.defaultAgentId) {
			return this.getAgentById(this.settings.defaultAgentId);
		}
		// Fallback to first enabled agent
		return this.settings.agents.find(a => a.enabled);
	}

	getEnabledAgents(): AgentConfig[] {
		return this.settings.agents.filter(a => a.enabled);
	}

	async activateView(): Promise<void> {
		const { workspace } = this.app;

		// Check if view already exists
		let leaf = workspace.getLeavesOfType(KIMICHU_VIEW_TYPE)[0];

		if (!leaf) {
			// Create new leaf in right sidebar
			const rightLeaf = workspace.getRightLeaf(false);
			if (rightLeaf) {
				await rightLeaf.setViewState({
					type: KIMICHU_VIEW_TYPE,
					active: true
				});
				leaf = rightLeaf;
			}
		}

		// Reveal and focus the leaf
		if (leaf) {
			void workspace.revealLeaf(leaf);
		}
	}

	/**
	 * Open command in system terminal (Terminal.app on macOS)
	 * Opens a new native terminal window with the command
	 */
	openInSystemTerminal(command: string): boolean {
		const vaultPath = this.app.vault.adapter instanceof FileSystemAdapter
			? this.app.vault.adapter.getBasePath()
			: process.cwd();
		const platform = process.platform;

		try {
			if (platform === "darwin") {
				// macOS: Use osascript to open Terminal.app
				const escapedCwd = vaultPath.replace(/"/g, '\\"');
				const escapedCommand = command.replace(/"/g, '\\"');

				// Add ~/.local/bin to PATH to avoid "not in PATH" warning
				const pathSetup = 'export PATH=\\"$HOME/.local/bin:$PATH\\"';

				const appleScript = `tell application "Terminal"
					activate
					do script "${pathSetup} && cd \\"${escapedCwd}\\" && ${escapedCommand}"
				end tell`;

				execSync(`osascript -e '${appleScript}'`, {
					encoding: "utf-8",
					timeout: 5000
				});

				return true;
			} else if (platform === "linux") {
				// Linux: Try common terminal emulators
				const terminals = ["gnome-terminal", "konsole", "xfce4-terminal", "xterm"];

				for (const term of terminals) {
					try {
						if (term === "gnome-terminal") {
							execSync(`${term} -- bash -c 'cd "${vaultPath}" && ${command}; exec bash'`, {
								encoding: "utf-8",
								timeout: 5000
							});
						} else if (term === "konsole") {
							execSync(`${term} --workdir "${vaultPath}" -e bash -c '${command}; exec bash'`, {
								encoding: "utf-8",
								timeout: 5000
							});
						} else {
							execSync(`${term} -e bash -c 'cd "${vaultPath}" && ${command}; exec bash'`, {
								encoding: "utf-8",
								timeout: 5000
							});
						}
						return true;
					} catch {
						continue;
					}
				}
				console.warn("[Kimichu] No supported terminal emulator found on Linux");
				return false;
			} else if (platform === "win32") {
				// Windows: Use Windows Terminal or cmd
				try {
					execSync(`wt -d "${vaultPath}" cmd /k ${command}`, {
						encoding: "utf-8",
						timeout: 5000
					});
					return true;
				} catch {
					execSync(`cmd /c start cmd /k "cd /d "${vaultPath}" && ${command}"`, {
						encoding: "utf-8",
						timeout: 5000
					});
					return true;
				}
			}

			console.warn(`[Kimichu] Unsupported platform: ${platform}`);
			return false;
		} catch (error) {
			console.error("[Kimichu] Failed to open system terminal:", error);
			return false;
		}
	}

	async loadSettings(): Promise<void> {
		const data = await this.loadData() as PluginData | null;
		if (data) {
			this.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings);
			this.sessions = data.sessions || [];
			this.currentSessionId = data.currentSessionId;

			// Migrate from old format if needed (no agents array)
			if (!this.settings.agents || this.settings.agents.length === 0) {
				console.debug("Kimichu: Migrating from old settings format to agents...");
				this.settings.agents = this.migrateOldSettings(data.settings);
				this.settings.defaultAgentId = "kimi-default";
			}
		} else {
			this.settings = Object.assign({}, DEFAULT_SETTINGS);
			this.sessions = [];
			this.currentSessionId = null;
		}

		// Auto-detect CLI paths for agents
		for (const agent of this.settings.agents) {
			if (agent.cliType === "kimi" && (!agent.cliPath || agent.cliPath === "kimi")) {
				const detected = detectCLIPath();
				if (detected.found) {
					agent.cliPath = detected.path;
					console.debug(`Kimichu: Auto-detected Kimi CLI at ${detected.path}`);
				}
			}
		}
	}

	/**
	 * Migrates old settings format to new agents array
	 */
	private migrateOldSettings(oldSettings: Partial<KimichuSettings>): AgentConfig[] {
		const agents: AgentConfig[] = [];

		// Migrate Kimi settings (converted from old Claude settings)
		agents.push({
			id: "kimi-default",
			cliType: "kimi",
			name: "Kimi",
			description: "Kimi Code CLI",
			enabled: true,
			cliPath: oldSettings.cliPath || "kimi",
			model: (oldSettings.defaultModel as KimiModel) || "kimi-k2.5",
			thinkingEnabled: oldSettings.thinkingEnabled || false,
			permissions: oldSettings.permissions || {
				webSearch: false,
				webFetch: false,
				task: false,
				fileRead: true,
				fileWrite: true,
				fileEdit: true,
				extendedThinking: false
			}
		});

		return agents;
	}

	async saveSettings(): Promise<void> {
		const data: PluginData = {
			settings: this.settings,
			sessions: this.sessions.slice(0, MAX_SESSIONS),
			currentSessionId: this.currentSessionId
		};
		await this.saveData(data);

		// Update Kimi service with agent settings
		const kimiAgent = this.getAgentByCliType("kimi");
		if (kimiAgent) {
			this.kimiService.setCliPath(kimiAgent.cliPath);
			if (kimiAgent.permissions) {
				this.kimiService.setPermissions(kimiAgent.permissions);
			}
		}
	}

	// Session management
	createNewSession(): ChatSession {
		const session: ChatSession = {
			id: crypto.randomUUID(),
			cliSessionId: null,
			messages: [],
			createdAt: Date.now()
		};
		this.sessions.unshift(session);
		this.currentSessionId = session.id;
		void this.saveSettings();
		return session;
	}

	getCurrentSession(): ChatSession | null {
		if (!this.currentSessionId) return null;
		return this.sessions.find(s => s.id === this.currentSessionId) || null;
	}

	getAllSessions(): ChatSession[] {
		return this.sessions;
	}

	switchToSession(sessionId: string): ChatSession | null {
		const session = this.sessions.find(s => s.id === sessionId);
		if (session) {
			this.currentSessionId = sessionId;
			void this.saveSettings();
		}
		return session || null;
	}

	updateCurrentSession(
		messages: import("./types").ChatMessage[],
		cliSessionId: string | null,
		tokenStats?: import("./types").SessionTokenStats
	): void {
		const session = this.getCurrentSession();
		if (session) {
			session.messages = messages;
			session.cliSessionId = cliSessionId;
			if (tokenStats) {
				session.tokenStats = tokenStats;
			}
			// Auto-generate title from first user message
			if (!session.title && messages.length > 0) {
				const firstUserMsg = messages.find(m => m.role === "user");
				if (firstUserMsg) {
					session.title = firstUserMsg.content.slice(0, 50) + (firstUserMsg.content.length > 50 ? "..." : "");
				}
			}
			void this.saveSettings();
		}
	}

	deleteSession(sessionId: string): void {
		this.sessions = this.sessions.filter(s => s.id !== sessionId);
		if (this.currentSessionId === sessionId) {
			this.currentSessionId = this.sessions[0]?.id || null;
		}
		void this.saveSettings();
	}

	addTokensToHistory(tokens: number): void {
		if (tokens <= 0) return;

		const parts = new Date().toISOString().split("T");
		const today = parts[0];
		if (!today) return;
		if (!this.settings.tokenHistory) {
			this.settings.tokenHistory = {};
		}
		this.settings.tokenHistory[today] = (this.settings.tokenHistory[today] || 0) + tokens;
		void this.saveSettings();
	}

	getTokenHistory(): Record<string, number> {
		return this.settings.tokenHistory || {};
	}

	getVaultPath(): string {
		return this.app.vault.adapter instanceof FileSystemAdapter
			? this.app.vault.adapter.getBasePath()
			: process.cwd();
	}

	/**
	 * Sync skills for all Kimi agents
	 */
	syncAllAgentSkills(): void {
		if (!this.skillLoader) return;

		for (const agent of this.settings.agents) {
			if (agent.cliType === "kimi") {
				const enabledSkills = agent.enabledSkills || [];
				if (enabledSkills.length > 0) {
					this.skillLoader.syncSkillsForAgent(agent.cliType, enabledSkills);
				}
			}
		}
	}
}
