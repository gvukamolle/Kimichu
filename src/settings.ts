import { App, PluginSettingTab, Setting, Modal, TextComponent, setIcon, Notice } from "obsidian";
import type KimichuPlugin from "./main";
import type { SlashCommand, LanguageCode, KimiModel, AgentConfig } from "./types";
import { KIMI_MODELS, CLI_INFO, DEFAULT_KIMI_PERMISSIONS, DEFAULT_AGENT_PERSONALIZATION } from "./types";
import { getBuiltinCommands } from "./commands";
import { LANGUAGE_NAMES } from "./systemPrompts";
import { checkCLIInstalled, detectCLIPath, checkNodeInstalled } from "./cliDetector";
import { getSettingsLocale, type SettingsLocale } from "./settingsLocales";
import { CreateSkillModal, ValidateSkillModal, EditSkillModal } from "./skills";

export class KimichuSettingTab extends PluginSettingTab {
	plugin: KimichuPlugin;
	private locale!: SettingsLocale;

	constructor(app: App, plugin: KimichuPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		// Update locale on each render
		this.locale = getSettingsLocale(this.plugin.settings.language);

		// 1. Usage Statistics
		this.displayUsageSection(containerEl);

		// 2. Agent section: language, model, personalization
		this.displayAgentSection(containerEl);

		// 3. Commands and Skills section: summary + management buttons
		this.displayCommandsAndSkills(containerEl);

		// 4. Permissions (collapsible)
		this.displayPermissionsCollapsible(containerEl);

		// 5. CLI Status (collapsible)
		this.displayCliStatusCollapsible(containerEl);

		// 6. Debug/Testing section (collapsible) - only show if debug mode enabled
		if (this.plugin.settings.debugModeEnabled) {
			this.displayDebugSection(containerEl);
		}
	}

	private displayUsageSection(containerEl: HTMLElement): void {
		const usageSection = containerEl.createDiv({ cls: "kimichu-usage-section" });
		new Setting(usageSection).setName(this.locale.usageStatistics).setHeading();

		// Calculate stats from plugin sessions
		const stats = this.calculateUsageStats();

		// Inline compact format
		const inline = usageSection.createDiv({ cls: "kimichu-stats-inline" });
		this.createStatInline(inline, this.locale.today, this.formatTokens(stats.todayTokens));
		this.createStatInline(inline, this.locale.week, this.formatTokens(stats.weekTokens));
		this.createStatInline(inline, this.locale.month, this.formatTokens(stats.monthTokens));

		// Account limits section
		this.displayAccountLimitsSection(usageSection);
	}

	private displayAccountLimitsSection(containerEl: HTMLElement): void {
		const limitsSection = containerEl.createDiv({ cls: "kimichu-account-limits" });
		new Setting(limitsSection).setName(this.locale.accountLimits).setHeading();

		// Container for limits data
		const limitsContainer = limitsSection.createDiv({ cls: "kimichu-limits-data" });

		// Check limits button
		const btnContainer = limitsSection.createDiv({ cls: "kimichu-limits-btn-container" });
		const checkBtn = btnContainer.createEl("button", {
			text: this.locale.checkLimits,
			cls: "kimichu-check-limits-btn"
		});
		setIcon(checkBtn.createSpan({ cls: "kimichu-btn-icon-left" }), "refresh-cw");

		checkBtn.addEventListener("click", () => {
			void this.loadAccountLimits(limitsContainer);
		});
	}

	private async loadAccountLimits(container: HTMLElement): Promise<void> {
		container.empty();
		container.createEl("span", { cls: "kimichu-limits-loading", text: this.locale.loadingLimits });

		const { UsageLimitsService } = await import("./UsageLimitsService");
		const service = new UsageLimitsService();

		container.empty();

		// Kimi limits
		const kimiAgent = this.plugin.getAgentByCliType("kimi");
		if (kimiAgent?.enabled) {
			const kimiLimits = await service.fetchKimiUsage();
			this.renderKimiLimits(container, kimiLimits);
		} else {
			container.createEl("span", {
				cls: "kimichu-limits-note",
				text: "No agents enabled"
			});
		}
	}

	private renderKimiLimits(container: HTMLElement, limits: import("./UsageLimitsService").ClaudeUsageLimits): void {
		container.empty();

		if (limits.error) {
			const errorEl = container.createDiv({ cls: "kimichu-limits-error" });
			if (limits.error === "not_authenticated") {
				errorEl.createEl("span", { text: this.locale.notAuthenticated });
				errorEl.createEl("br");
				errorEl.createEl("span", { cls: "kimichu-limits-note", text: this.locale.notAuthenticatedDesc });
			} else {
				errorEl.createEl("span", { text: this.locale.limitsError });
			}
			return;
		}

		const kimiSection = container.createDiv({ cls: "kimichu-agent-limits" });
		kimiSection.createEl("strong", { text: "Kimi Code" });

		// 5-hour limit (API returns 0-100 percentage)
		this.createProgressBar(
			kimiSection,
			this.locale.fiveHourLimit,
			limits.fiveHour.utilization,
			limits.fiveHour.resetsAt
		);

		// Weekly limit
		this.createProgressBar(
			kimiSection,
			this.locale.weeklyLimit,
			limits.sevenDay.utilization,
			limits.sevenDay.resetsAt
		);
	}

	private createProgressBar(
		container: HTMLElement,
		label: string,
		percent: number,
		resetsAt: string | null,
		showLeft: boolean = false
	): void {
		const row = container.createDiv({ cls: "kimichu-progress-row" });

		// Top line: label + percent
		const topLine = row.createDiv({ cls: "kimichu-progress-top" });
		topLine.createDiv({ cls: "kimichu-progress-label", text: label });
		const percentText = showLeft ? `${Math.round(100 - percent)}% ${this.locale.left}` : `${Math.round(percent)}% ${this.locale.used}`;
		topLine.createDiv({ cls: "kimichu-progress-percent", text: percentText });

		// Progress bar
		const barContainer = row.createDiv({ cls: "kimichu-progress-bar" });
		const fill = barContainer.createDiv({ cls: "kimichu-progress-fill" });
		fill.setCssProps({ width: `${Math.min(100, Math.max(0, percent))}%` });

		// Color based on usage
		if (percent >= 90) {
			fill.addClass("kimichu-progress-danger");
		} else if (percent >= 70) {
			fill.addClass("kimichu-progress-warning");
		}

		// Reset time
		if (resetsAt) {
			const resetText = this.formatResetTime(resetsAt);
			row.createDiv({ cls: "kimichu-progress-reset", text: resetText });
		}
	}

	private formatResetTime(isoString: string): string {
		try {
			const date = new Date(isoString);
			if (isNaN(date.getTime())) {
				// Not a valid ISO date, return as-is (e.g., "18:00" from Codex)
				return `${this.locale.resetsAt} ${isoString}`;
			}

			// Format absolute date/time
			const absTime = date.toLocaleString([], {
				day: "numeric",
				month: "short",
				hour: "2-digit",
				minute: "2-digit"
			});

			// Calculate time remaining
			const now = new Date();
			const diffMs = date.getTime() - now.getTime();

			if (diffMs <= 0) {
				return `${this.locale.resetsAt} ${absTime}`;
			}

			const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
			const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
			const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

			// Build relative time string
			let relTime = this.locale.resetsIn + " ";
			if (days > 0) {
				relTime += `${days}${this.locale.days} ${hours}${this.locale.hours}`;
			} else if (hours > 0) {
				relTime += `${hours}${this.locale.hours} ${minutes}${this.locale.minutes}`;
			} else {
				relTime += `${minutes}${this.locale.minutes}`;
			}

			// Return both: "через 3д 10ч (15 янв. 22:00)"
			return `${relTime} (${absTime})`;
		} catch {
			return `${this.locale.resetsAt} ${isoString}`;
		}
	}

	/**
	 * Launch command in system terminal
	 */
	private launchCommand(command: string): void {
		const success = this.plugin.openInSystemTerminal(command);
		if (!success) {
			new Notice("Failed to open system terminal");
		}
	}

	private displayAgentPersonalizationSection(containerEl: HTMLElement): void {
		// Ensure agentPersonalization exists with defaults
		if (!this.plugin.settings.agentPersonalization) {
			this.plugin.settings.agentPersonalization = { ...DEFAULT_AGENT_PERSONALIZATION };
		}

		new Setting(containerEl)
			.setName(this.locale.agentPersonalization)
			.setDesc(this.locale.agentPersonalizationDesc)
			.addButton(btn => btn
				.setButtonText(this.locale.personalizationNotConfigured)
				.onClick(() => {
					new AgentPersonalizationModal(this.app, this.plugin, () => {
						this.display();
					}).open();
				}));
	}

	private displayKimiSettings(containerEl: HTMLElement): void {
		// Get or create Kimi agent
		let agent = this.plugin.getAgentByCliType("kimi");
		if (!agent) {
			// Auto-create Kimi agent if it doesn't exist
			const info = CLI_INFO.kimi;
			agent = {
				id: `kimi-${Date.now()}`,
				cliType: "kimi",
				name: info!.name,
				description: info!.description,
				enabled: true,
				cliPath: "kimi",
				model: "kimi-k2.5",
				permissions: { ...DEFAULT_KIMI_PERMISSIONS },
				enabledSkills: []
			};
			this.plugin.settings.agents.push(agent);
			this.plugin.settings.defaultAgentId = agent.id;
			void this.plugin.saveSettings();
		}

		// Create const reference for callbacks (agent is guaranteed non-null after the above block)
		const agentRef = agent;

		new Setting(containerEl).setName("Kimi Code").setHeading();

		// Auto-detect CLI path on settings open
		const detected = detectCLIPath(this.plugin.settings.simulateNodeMissing);
		if (detected.found && agent.cliPath !== detected.path) {
			agent.cliPath = detected.path;
			void this.plugin.saveSettings();
		}

		// CLI Status indicator (no path input - auto-detected)
		const cliStatusEl = containerEl.createDiv({ cls: "kimichu-cli-status" });
		void this.checkAndDisplayCLIStatus(cliStatusEl, agent);

		// Model selection
		const allModels = KIMI_MODELS;
		const disabledModels = agent.disabledModels || [];
		const enabledModels = allModels.filter(m => !disabledModels.includes(m.value));

		new Setting(containerEl)
			.setName(this.locale.defaultModel)
			.setDesc(this.locale.defaultModelDescNoSlash)
			.addDropdown(dropdown => {
				for (const model of enabledModels) {
					dropdown.addOption(model.value, model.label);
				}
				// If current model is disabled, select first enabled
				const currentModelEnabled = enabledModels.some(m => m.value === agentRef.model);
				if (!currentModelEnabled && enabledModels.length > 0) {
					const firstEnabled = enabledModels[0];
					if (firstEnabled) {
						agentRef.model = firstEnabled.value;
						void this.plugin.saveSettings();
					}
				}
				dropdown
					.setValue(agentRef.model)
					.onChange((value) => {
						agentRef.model = value as KimiModel;
						void this.plugin.saveSettings();
					});
			});

		// Available Models section (toggles to disable models)
		new Setting(containerEl).setName(this.locale.availableModels || "Available models").setHeading();
		containerEl.createEl("p", {
			cls: "kimichu-settings-note",
			text: this.locale.availableModelsDesc || "Disable models you don't want to use"
		});

		for (const model of allModels) {
			const isEnabled = !disabledModels.includes(model.value);
			new Setting(containerEl)
				.setName(model.label)
				.addToggle(toggle => toggle
					.setValue(isEnabled)
					.onChange(async (value) => {
						if (!agentRef.disabledModels) {
							agentRef.disabledModels = [];
						}
						if (value) {
							agentRef.disabledModels = agentRef.disabledModels.filter(m => m !== model.value);
						} else {
							if (!agentRef.disabledModels.includes(model.value)) {
								agentRef.disabledModels.push(model.value);
							}
							if (agentRef.model === model.value) {
								const remaining = allModels.filter(m => !agentRef.disabledModels?.includes(m.value));
								const firstRemaining = remaining[0];
								if (firstRemaining) {
									agentRef.model = firstRemaining.value;
								}
							}
						}
						await this.plugin.saveSettings();
					}));
		}

		// Agent permissions
		const permissions = agent.permissions || { ...DEFAULT_KIMI_PERMISSIONS };

		// Extended Thinking
		new Setting(containerEl)
			.setName(this.locale.extendedThinking || "Extended thinking")
			.setDesc(this.locale.extendedThinkingDesc || "Enable deeper analysis mode for complex tasks")
			.addToggle(toggle => toggle
				.setValue(permissions.extendedThinking ?? false)
				.onChange(async (value) => {
					if (!agentRef.permissions) {
						agentRef.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agentRef.permissions.extendedThinking = value;
					agentRef.thinkingEnabled = value;
					await this.plugin.saveSettings();
				}));

		// Permissions section
		new Setting(containerEl).setName(this.locale.agentPermissions).setHeading();
		containerEl.createEl("p", {
			cls: "kimichu-settings-note",
			text: this.locale.permissionsNote
		});

		// File Operations
		new Setting(containerEl).setName(this.locale.fileOperations || "File operations").setHeading();

		new Setting(containerEl)
			.setName(this.locale.fileRead || "Read files")
			.setDesc(this.locale.fileReadDesc || "Allow reading files in vault")
			.addToggle(toggle => toggle
				.setValue(permissions.fileRead)
				.onChange(async (value) => {
					if (!agentRef.permissions) {
						agentRef.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agentRef.permissions.fileRead = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName(this.locale.fileWrite || "Write files")
			.setDesc(this.locale.fileWriteDesc || "Allow creating new files")
			.addToggle(toggle => toggle
				.setValue(permissions.fileWrite)
				.onChange(async (value) => {
					if (!agentRef.permissions) {
						agentRef.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agentRef.permissions.fileWrite = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName(this.locale.fileEdit || "Edit files")
			.setDesc(this.locale.fileEditDesc || "Allow editing existing files")
			.addToggle(toggle => toggle
				.setValue(permissions.fileEdit)
				.onChange(async (value) => {
					if (!agentRef.permissions) {
						agentRef.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agentRef.permissions.fileEdit = value;
					await this.plugin.saveSettings();
				}));

		// Web Operations
		new Setting(containerEl).setName(this.locale.webOperations || "Web operations").setHeading();

		new Setting(containerEl)
			.setName(this.locale.webSearch)
			.setDesc(this.locale.webSearchDesc)
			.addToggle(toggle => toggle
				.setValue(permissions.webSearch)
				.onChange(async (value) => {
					if (!agentRef.permissions) {
						agentRef.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agentRef.permissions.webSearch = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName(this.locale.webFetch)
			.setDesc(this.locale.webFetchDesc)
			.addToggle(toggle => toggle
				.setValue(permissions.webFetch)
				.onChange(async (value) => {
					if (!agentRef.permissions) {
						agentRef.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agentRef.permissions.webFetch = value;
					await this.plugin.saveSettings();
				}));

		// Advanced
		new Setting(containerEl).setName(this.locale.advanced || "Advanced").setHeading();

		new Setting(containerEl)
			.setName(this.locale.subAgents)
			.setDesc(this.locale.subAgentsDesc)
			.addToggle(toggle => toggle
				.setValue(permissions.task)
				.onChange(async (value) => {
					if (!agentRef.permissions) {
						agentRef.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agentRef.permissions.task = value;
					await this.plugin.saveSettings();
				}));
	}

	private async checkAndDisplayCLIStatus(container: HTMLElement, agent: AgentConfig): Promise<void> {
		container.empty();
		container.addClass("kimichu-cli-status-container");

		// Fixed structure: status row (always present) + content area
		const statusRow = container.createDiv({ cls: "kimichu-cli-status-row" });
		const statusInfo = statusRow.createDiv({ cls: "kimichu-cli-status-info" });

		// Refresh button (always in same position)
		const refreshBtn = statusRow.createEl("button", {
			cls: "kimichu-cli-refresh-btn clickable-icon",
			attr: { "aria-label": this.locale.refreshButton }
		});
		setIcon(refreshBtn, "refresh-cw");
		refreshBtn.addEventListener("click", () => {
			void this.checkAndDisplayCLIStatus(container, agent);
		});

		// Content area for buttons/hints
		const contentArea = container.createDiv({ cls: "kimichu-cli-status-content" });

		// Show loading state
		const loadingEl = statusInfo.createDiv({ cls: "kimichu-cli-status-item kimichu-cli-status-checking" });
		const loadingIcon = loadingEl.createSpan({ cls: "kimichu-cli-status-icon" });
		setIcon(loadingIcon, "loader");
		loadingEl.createSpan({ text: this.locale.checkingCli });

		// Check CLI status
		const status = await checkCLIInstalled(agent.cliPath, this.plugin.settings.simulateNodeMissing);

		// Update status info (keep structure, just update content)
		statusInfo.empty();

		if (status.installed) {
			const foundEl = statusInfo.createDiv({ cls: "kimichu-cli-status-item kimichu-cli-status-success" });
			const iconSpan = foundEl.createSpan({ cls: "kimichu-cli-status-icon" });
			setIcon(iconSpan, "check-circle");
			foundEl.createSpan({ text: this.locale.cliFound.replace("{version}", status.version || "?") });

			// Terminal button with description (right-aligned)
			const terminalSection = contentArea.createDiv({ cls: "kimichu-cli-terminal-section" });

			terminalSection.createEl("p", {
				cls: "kimichu-settings-note kimichu-terminal-desc",
				text: this.locale.openTerminalDesc || "Open system terminal with Kimi Code"
			});

			const terminalBtn = terminalSection.createEl("button", {
				cls: "mod-cta"
			});
			const terminalIcon = terminalBtn.createSpan({ cls: "kimichu-btn-icon-left" });
			setIcon(terminalIcon, "terminal");
			terminalBtn.createSpan({ text: this.locale.openTerminal || "Open terminal" });

			terminalBtn.addEventListener("click", () => {
				this.launchCommand("kimi");
			});
		} else {
			const errorEl = statusInfo.createDiv({ cls: "kimichu-cli-status-item kimichu-cli-status-error" });
			const iconSpan = errorEl.createSpan({ cls: "kimichu-cli-status-icon" });
			setIcon(iconSpan, "x-circle");
			errorEl.createSpan({ text: this.locale.cliNotFound });

			// Installation hint
			const installCmd = "curl -LsSf https://astral.sh/uv/install.sh | sh && uv tool install --python 3.13 kimi-cli";

			const installHint = contentArea.createDiv({ cls: "kimichu-install-hint" });
			installHint.createEl("p", {
				cls: "kimichu-settings-note",
				text: this.locale.installWith + ":"
			});
			installHint.createEl("code", {
				cls: "kimichu-install-command",
				text: installCmd
			});

			// Install button
			const installBtn = contentArea.createEl("button", {
				cls: "mod-cta"
			});
			const downloadIcon = installBtn.createSpan({ cls: "kimichu-btn-icon-left" });
			setIcon(downloadIcon, "download");
			installBtn.createSpan({ text: this.locale.startIntegration || "Open terminal and install CLI" });

			installBtn.addEventListener("click", () => {
				// Check if uv is installed before opening terminal
				void checkCLIInstalled("uv", this.plugin.settings.simulateNodeMissing).then((uvStatus) => {
					if (uvStatus.installed) {
						this.launchCommand("uv tool install --python 3.13 kimi-cli");
					} else {
						this.showKimiInstallInstructions(contentArea);
					}
				});
			});
		}
	}

	private showKimiInstallInstructions(container: HTMLElement): void {
		// Remove existing block if any
		const existingBlock = container.querySelector(".kimichu-node-install-block");
		if (existingBlock) existingBlock.remove();

		const block = container.createDiv({ cls: "kimichu-node-install-block" });

		// Header with warning icon
		const header = block.createDiv({ cls: "kimichu-node-install-header" });
		const iconSpan = header.createSpan({ cls: "kimichu-node-install-icon" });
		setIcon(iconSpan, "alert-triangle");
		header.createSpan({
			text: this.locale.kimiRequired || "Node.js required",
			cls: "kimichu-node-install-title"
		});

		// Description
		block.createEl("p", {
			cls: "kimichu-settings-note",
			text: this.locale.kimiRequiredDesc || "Kimi Code requires Python and uv to be installed. Choose your operating system:"
		});

		// OS buttons
		const buttonsRow = block.createDiv({ cls: "kimichu-node-install-buttons" });

		// macOS button
		const macBtn = buttonsRow.createEl("button", { cls: "kimichu-os-btn" });
		const macIcon = macBtn.createSpan({ cls: "kimichu-os-btn-icon" });
		setIcon(macIcon, "apple");
		macBtn.createSpan({ text: "macOS" });
		macBtn.addEventListener("click", () => {
			new KimiInstallModal(this.app, this.plugin, "macos").open();
		});

		// Windows button
		const winBtn = buttonsRow.createEl("button", { cls: "kimichu-os-btn" });
		const winIcon = winBtn.createSpan({ cls: "kimichu-os-btn-icon" });
		setIcon(winIcon, "monitor");
		winBtn.createSpan({ text: "Windows" });
		winBtn.addEventListener("click", () => {
			new KimiInstallModal(this.app, this.plugin, "windows").open();
		});

		// Linux button
		const linuxBtn = buttonsRow.createEl("button", { cls: "kimichu-os-btn" });
		const linuxIcon = linuxBtn.createSpan({ cls: "kimichu-os-btn-icon" });
		setIcon(linuxIcon, "terminal");
		linuxBtn.createSpan({ text: "Linux" });
		linuxBtn.addEventListener("click", () => {
			new KimiInstallModal(this.app, this.plugin, "linux").open();
		});
	}

	private displaySkillsSectionStandalone(containerEl: HTMLElement): void {
		// Get agent for skill toggles
		const agent = this.plugin.getAgentByCliType("kimi");
		if (!agent) return;

		new Setting(containerEl).setName(this.locale.skills || "Skills").setHeading();

		containerEl.createEl("p", {
			cls: "kimichu-settings-note",
			text: this.locale.skillsNote || "Skills provide specialized knowledge for Obsidian workflows"
		});

		// Built-in skills
		new Setting(containerEl).setName(this.locale.builtinSkills || "Built-in skills").setHeading();

		const skillRefs = this.plugin.skillLoader?.getSkillReferences(this.plugin.settings.language) || [];
		const enabledSkills = agent.enabledSkills || [];
		const builtinSkills = skillRefs.filter(s => s.isBuiltin);
		const customSkills = skillRefs.filter(s => !s.isBuiltin);

		if (builtinSkills.length === 0) {
			containerEl.createEl("p", {
				cls: "kimichu-settings-note",
				text: this.locale.noSkillsAvailable || "No skills available"
			});
		} else {
			for (const skill of builtinSkills) {
				this.renderSkillToggle(containerEl, skill, enabledSkills, false, agent);
			}
		}

		// Custom skills
		new Setting(containerEl).setName(this.locale.customSkills || "Custom skills").setHeading();

		// Add custom skill button
		new Setting(containerEl)
			.setName(this.locale.addCustomSkill || "Add custom skill")
			.setDesc(this.locale.addCustomSkillDesc || "Create your own skill with custom instructions")
			.addButton(button => button
				.setButtonText(this.locale.addButton || "Add")
				.onClick(() => {
					new CreateSkillModal(
						this.app,
						this.plugin.skillLoader,
						this.plugin.settings.language,
						(skillId: string) => {
							this.plugin.skillLoader.refresh();
							new Notice(this.locale.skillCreatedSuccess?.replace("{name}", skillId) || `Skill "${skillId}" created`);
							this.display();
						}
					).open();
				}));

		// Display existing custom skills
		for (const skill of customSkills) {
			this.renderSkillToggle(containerEl, skill, enabledSkills, true, agent);
		}
	}

	private renderSkillToggle(
		container: HTMLElement,
		skill: { id: string; name: string; description: string; isBuiltin: boolean },
		enabledSkills: string[],
		showValidate: boolean,
		agent: AgentConfig
	): void {
		const isEnabled = enabledSkills.includes(skill.id);

		const setting = new Setting(container)
			.setName(skill.name)
			.setDesc(skill.description)
			.addToggle(toggle => toggle
				.setValue(isEnabled)
				.onChange(async (value) => {
					if (!agent.enabledSkills) {
						agent.enabledSkills = [];
					}
					if (value) {
						if (!agent.enabledSkills.includes(skill.id)) {
							agent.enabledSkills.push(skill.id);
						}
					} else {
						agent.enabledSkills = agent.enabledSkills.filter(
							id => id !== skill.id
						);
					}
					await this.plugin.saveSettings();

					// Sync skills to CLI directory
					this.plugin.skillLoader?.syncSkillsForAgent(
						agent.cliType,
						agent.enabledSkills || []
					);
				}));

		// Add edit and validate buttons for custom skills
		if (showValidate) {
			// Edit button
			setting.addButton(btn => btn
				.setIcon("pencil")
				.setTooltip(this.locale.editButton || "Edit")
				.onClick(() => {
					const fullSkill = this.plugin.skillLoader.getSkill(skill.id);
					if (fullSkill) {
						new EditSkillModal(
							this.app,
							this.plugin.skillLoader,
							fullSkill,
							this.plugin.settings.language,
							() => {
								// On save - refresh and sync
								this.plugin.skillLoader.refresh();
								this.plugin.syncAllAgentSkills();
								this.display();
							},
							(deletedSkillId: string) => {
								// On delete - remove skill from all agents, refresh and sync
								for (const agent of this.plugin.settings.agents) {
									if (agent.enabledSkills?.includes(deletedSkillId)) {
										agent.enabledSkills = agent.enabledSkills.filter(id => id !== deletedSkillId);
									}
								}
								void this.plugin.saveSettings();
								this.plugin.skillLoader.refresh();
								this.plugin.syncAllAgentSkills();
								this.display();
							}
						).open();
					}
				}));

			// Validate button
			setting.addButton(btn => btn
				.setIcon("check-circle")
				.setTooltip(this.locale.validateSkill || "Validate skill")
				.onClick(() => {
					new ValidateSkillModal(this.app, this.plugin.skillLoader, skill.id, this.plugin.settings.language).open();
				}));
		}
	}

	/**
	 * Debug/Testing section
	 */
	private displayDebugSection(containerEl: HTMLElement): void {
		const section = containerEl.createDiv({ cls: "kimichu-settings-section" });

		// Section heading
		new Setting(section).setName(this.locale.debugSection).setHeading();

		// Simulate Node.js missing toggle
		new Setting(section)
			.setName(this.locale.simulateNodeMissing)
			.setDesc(this.locale.simulateNodeMissingDesc)
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.simulateNodeMissing || false)
				.onChange(async (value) => {
					this.plugin.settings.simulateNodeMissing = value;
					await this.plugin.saveSettings();
					this.display();
				}));

		// Exit debug mode button
		new Setting(section)
			.setName(this.locale.exitDebugMode)
			.setDesc(this.locale.exitDebugModeDesc)
			.addButton(btn => btn
				.setButtonText(this.locale.exitButton)
				.setWarning()
				.onClick(async () => {
					this.plugin.settings.debugModeEnabled = false;
					this.plugin.settings.simulateNodeMissing = false;
					await this.plugin.saveSettings();
					this.display();
				}));
	}

	private displaySlashCommandsSection(containerEl: HTMLElement): void {
		new Setting(containerEl).setName(this.locale.slashCommands).setHeading();

		containerEl.createEl("p", {
			cls: "kimichu-settings-note",
			text: this.locale.slashCommandsNote
		});

		// Built-in commands
		new Setting(containerEl).setName(this.locale.builtinCommands).setHeading();

		const builtinCommands = getBuiltinCommands(this.plugin.settings.language);
		for (const cmd of builtinCommands) {
			const isDisabled = this.plugin.settings.disabledBuiltinCommands.includes(cmd.id);

			new Setting(containerEl)
				.setName(cmd.command)
				.setDesc(cmd.description)
				.addToggle(toggle => toggle
					.setValue(!isDisabled)
					.onChange(async (value) => {
						if (value) {
							this.plugin.settings.disabledBuiltinCommands =
								this.plugin.settings.disabledBuiltinCommands.filter(id => id !== cmd.id);
						} else {
							this.plugin.settings.disabledBuiltinCommands.push(cmd.id);
						}
						await this.plugin.saveSettings();
					}));
		}

		// Custom commands
		new Setting(containerEl).setName(this.locale.customCommands).setHeading();

		new Setting(containerEl)
			.setName(this.locale.addCustomCommand)
			.setDesc(this.locale.addCustomCommandDesc)
			.addButton(button => button
				.setButtonText(this.locale.addButton)
				.onClick(() => {
					new CommandModal(this.app, this.plugin, null, () => {
						this.display();
					}).open();
				}));

		// Display existing custom commands
		for (const cmd of this.plugin.settings.customCommands) {
			new Setting(containerEl)
				.setName(cmd.command)
				.setDesc(cmd.description)
				.addToggle(toggle => toggle
					.setValue(cmd.enabled !== false)
					.onChange(async (value) => {
						cmd.enabled = value;
						await this.plugin.saveSettings();
					}))
				.addButton(button => button
					.setButtonText(this.locale.editButton)
					.onClick(() => {
						new CommandModal(this.app, this.plugin, cmd, () => {
							this.display();
						}).open();
					}))
				.addButton(button => button
					.setButtonText(this.locale.deleteButton)
					.setWarning()
					.onClick(async () => {
						this.plugin.settings.customCommands =
							this.plugin.settings.customCommands.filter(c => c.id !== cmd.id);
						await this.plugin.saveSettings();
						this.display();
					}));
		}
	}

	private calculateUsageStats(): { todayTokens: number; weekTokens: number; monthTokens: number } {
		const now = new Date();
		const todayStr = now.toISOString().split("T")[0];

		// Week start (Monday)
		const weekStart = new Date(now);
		weekStart.setDate(now.getDate() - now.getDay() + (now.getDay() === 0 ? -6 : 1));
		weekStart.setHours(0, 0, 0, 0);

		// Month start
		const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

		let todayTokens = 0;
		let weekTokens = 0;
		let monthTokens = 0;

		const tokenHistory = this.plugin.getTokenHistory();

		for (const [dateStr, tokens] of Object.entries(tokenHistory)) {
			const date = new Date(dateStr);

			if (dateStr === todayStr) {
				todayTokens += tokens;
			}
			if (date >= weekStart) {
				weekTokens += tokens;
			}
			if (date >= monthStart) {
				monthTokens += tokens;
			}
		}

		return { todayTokens, weekTokens, monthTokens };
	}

	private createStatInline(container: HTMLElement, label: string, value: string): void {
		const item = container.createDiv({ cls: "kimichu-stat-inline" });
		item.createSpan({ cls: "kimichu-stat-inline-label", text: label });
		item.createSpan({ cls: "kimichu-stat-inline-value", text: value });
	}

	private formatTokens(tokens: number): string {
		if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
		if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(0)}K`;
		return String(tokens);
	}

	// ============================================
	// NEW RESTRUCTURED METHODS
	// ============================================

	/**
	 * Count enabled commands (builtin + custom)
	 */
	private countEnabledCommands(): number {
		const builtinCommands = getBuiltinCommands(this.plugin.settings.language);
		const builtinEnabled = builtinCommands.filter(
			cmd => !this.plugin.settings.disabledBuiltinCommands.includes(cmd.id)
		).length;
		const customEnabled = this.plugin.settings.customCommands.filter(
			cmd => cmd.enabled !== false
		).length;
		return builtinEnabled + customEnabled;
	}

	/**
	 * Count enabled skills
	 */
	private countEnabledSkills(): number {
		const agent = this.plugin.getAgentByCliType("kimi");
		if (!agent) return 0;
		return agent.enabledSkills?.length || 0;
	}

	/**
	 * Agent section: language, model, personalization - standard Setting format
	 */
	private displayAgentSection(containerEl: HTMLElement): void {
		const section = containerEl.createDiv({ cls: "kimichu-settings-section" });
		new Setting(section).setName(this.locale.agentSection).setHeading();

		// Get or create Kimi agent
		let agent = this.plugin.getAgentByCliType("kimi");
		if (!agent) {
			const info = CLI_INFO.kimi;
			agent = {
				id: `kimi-${Date.now()}`,
				cliType: "kimi",
				name: info!.name,
				description: info!.description,
				enabled: true,
				cliPath: "kimi",
				model: "kimi-k2.5",
				permissions: { ...DEFAULT_KIMI_PERMISSIONS },
				enabledSkills: []
			};
			this.plugin.settings.agents.push(agent);
			this.plugin.settings.defaultAgentId = agent.id;
			void this.plugin.saveSettings();
		}

		// Create const reference for callbacks (agent is guaranteed non-null after the above block)
		const agentRef = agent;

		// Language dropdown
		new Setting(section)
			.setName(this.locale.assistantLanguage)
			.setDesc(this.locale.assistantLanguageDesc)
			.addDropdown(dropdown => {
				for (const [code, name] of Object.entries(LANGUAGE_NAMES)) {
					dropdown.addOption(code, name);
				}
				dropdown
					.setValue(this.plugin.settings.language)
					.onChange(async (value) => {
						this.plugin.settings.language = value as LanguageCode;
						await this.plugin.saveSettings();
						this.display();
					});
			});

		// Model dropdown
		const allModels = KIMI_MODELS;
		const disabledModels = agent.disabledModels || [];
		const enabledModels = allModels.filter(m => !disabledModels.includes(m.value));

		new Setting(section)
			.setName(this.locale.defaultModel)
			.setDesc(this.locale.defaultModelDescNoSlash)
			.addDropdown(dropdown => {
				for (const model of enabledModels) {
					dropdown.addOption(model.value, model.label);
				}
				const currentModelEnabled = enabledModels.some(m => m.value === agentRef.model);
				if (!currentModelEnabled && enabledModels.length > 0) {
					const firstEnabled = enabledModels[0];
					if (firstEnabled) {
						agentRef.model = firstEnabled.value;
						void this.plugin.saveSettings();
					}
				}
				dropdown
					.setValue(agentRef.model)
					.onChange((value) => {
						agentRef.model = value as KimiModel;
						void this.plugin.saveSettings();
					});
			});

		// Personalization button
		new Setting(section)
			.setName(this.locale.agentPersonalization)
			.setDesc(this.locale.personalizationDesc)
			.addButton(btn => btn
				.setButtonText(this.locale.personalizationNotConfigured)
				.onClick(() => {
					new AgentPersonalizationModal(this.app, this.plugin, () => {
						this.display();
					}).open();
				}));
	}

	/**
	 * Commands and Skills section: standard Setting format with buttons
	 */
	private displayCommandsAndSkills(containerEl: HTMLElement): void {
		const section = containerEl.createDiv({ cls: "kimichu-settings-section" });
		new Setting(section).setName(this.locale.commandsAndSkills).setHeading();

		// Summary line
		const commandsCount = this.countEnabledCommands();
		const skillsCount = this.countEnabledSkills();
		section.createEl("p", {
			cls: "kimichu-commands-skills-summary",
			text: `${commandsCount} ${this.locale.commandsCount} • ${skillsCount} ${this.locale.skillsCount}`
		});

		// Commands management
		new Setting(section)
			.setName(this.locale.manageCommands)
			.setDesc(this.locale.manageCommandsDesc)
			.addButton(btn => btn
				.setButtonText(this.locale.editButton || "Edit")
				.onClick(() => {
					new CommandsManagementModal(this.app, this.plugin, () => this.display()).open();
				}));

		// Skills management
		new Setting(section)
			.setName(this.locale.manageSkills)
			.setDesc(this.locale.manageSkillsDesc)
			.addButton(btn => btn
				.setButtonText(this.locale.editButton || "Edit")
				.onClick(() => {
					new SkillsManagementModal(this.app, this.plugin, () => this.display()).open();
				}));
	}

	/**
	 * Permissions section
	 */
	private displayPermissionsCollapsible(containerEl: HTMLElement): void {
		const agent = this.plugin.getAgentByCliType("kimi");
		if (!agent) return;

		const section = containerEl.createDiv({ cls: "kimichu-settings-section" });

		// Section heading
		new Setting(section).setName(this.locale.permissionsSection).setHeading();

		// Render permissions content
		this.renderPermissionsContent(section, agent);
	}

	/**
	 * Render permissions toggles inside container
	 */
	private renderPermissionsContent(container: HTMLElement, agent: AgentConfig): void {
		const permissions = agent.permissions || { ...DEFAULT_KIMI_PERMISSIONS };

		// Available Models section
		new Setting(container).setName(this.locale.availableModels || "Available models").setHeading();
		container.createEl("p", {
			cls: "kimichu-settings-note",
			text: this.locale.availableModelsDesc || "Disable models you don't want to use"
		});

		const allModels = KIMI_MODELS;
		const disabledModels = agent.disabledModels || [];

		for (const model of allModels) {
			const isEnabled = !disabledModels.includes(model.value);
			new Setting(container)
				.setName(model.label)
				.addToggle(toggle => toggle
					.setValue(isEnabled)
					.onChange(async (value) => {
						if (!agent.disabledModels) {
							agent.disabledModels = [];
						}
						if (value) {
							agent.disabledModels = agent.disabledModels.filter(m => m !== model.value);
						} else {
							if (!agent.disabledModels.includes(model.value)) {
								agent.disabledModels.push(model.value);
							}
							if (agent.model === model.value) {
								const remaining = allModels.filter(m => !agent.disabledModels!.includes(m.value));
								const firstRemaining = remaining[0];
								if (firstRemaining) {
									agent.model = firstRemaining.value;
								}
							}
						}
						await this.plugin.saveSettings();
					}));
		}

		// Extended Thinking
		new Setting(container).setName(this.locale.extendedThinking || "Extended thinking").setHeading();
		new Setting(container)
			.setName(this.locale.extendedThinking || "Extended thinking")
			.setDesc(this.locale.extendedThinkingDesc || "Enable deeper analysis mode for complex tasks")
			.addToggle(toggle => toggle
				.setValue(permissions.extendedThinking ?? false)
				.onChange(async (value) => {
					if (!agent.permissions) {
						agent.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agent.permissions.extendedThinking = value;
					agent.thinkingEnabled = value;
					await this.plugin.saveSettings();
				}));

		// File Operations
		new Setting(container).setName(this.locale.fileOperations || "File operations").setHeading();

		new Setting(container)
			.setName(this.locale.fileRead || "Read files")
			.setDesc(this.locale.fileReadDesc || "Allow reading files in vault")
			.addToggle(toggle => toggle
				.setValue(permissions.fileRead)
				.onChange(async (value) => {
					if (!agent.permissions) {
						agent.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agent.permissions.fileRead = value;
					await this.plugin.saveSettings();
				}));

		new Setting(container)
			.setName(this.locale.fileWrite || "Write files")
			.setDesc(this.locale.fileWriteDesc || "Allow creating new files")
			.addToggle(toggle => toggle
				.setValue(permissions.fileWrite)
				.onChange(async (value) => {
					if (!agent.permissions) {
						agent.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agent.permissions.fileWrite = value;
					await this.plugin.saveSettings();
				}));

		new Setting(container)
			.setName(this.locale.fileEdit || "Edit files")
			.setDesc(this.locale.fileEditDesc || "Allow editing existing files")
			.addToggle(toggle => toggle
				.setValue(permissions.fileEdit)
				.onChange(async (value) => {
					if (!agent.permissions) {
						agent.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agent.permissions.fileEdit = value;
					await this.plugin.saveSettings();
				}));

		// Web Operations
		new Setting(container).setName(this.locale.webOperations || "Web operations").setHeading();

		new Setting(container)
			.setName(this.locale.webSearch)
			.setDesc(this.locale.webSearchDesc)
			.addToggle(toggle => toggle
				.setValue(permissions.webSearch)
				.onChange(async (value) => {
					if (!agent.permissions) {
						agent.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agent.permissions.webSearch = value;
					await this.plugin.saveSettings();
				}));

		new Setting(container)
			.setName(this.locale.webFetch)
			.setDesc(this.locale.webFetchDesc)
			.addToggle(toggle => toggle
				.setValue(permissions.webFetch)
				.onChange(async (value) => {
					if (!agent.permissions) {
						agent.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agent.permissions.webFetch = value;
					await this.plugin.saveSettings();
				}));

		// Advanced
		new Setting(container).setName(this.locale.advanced || "Advanced").setHeading();

		new Setting(container)
			.setName(this.locale.subAgents)
			.setDesc(this.locale.subAgentsDesc)
			.addToggle(toggle => toggle
				.setValue(permissions.task)
				.onChange(async (value) => {
					if (!agent.permissions) {
						agent.permissions = { ...DEFAULT_KIMI_PERMISSIONS };
					}
					agent.permissions.task = value;
					await this.plugin.saveSettings();
				}));
	}

	/**
	 * CLI status section
	 */
	private displayCliStatusCollapsible(containerEl: HTMLElement): void {
		const agent = this.plugin.getAgentByCliType("kimi");
		if (!agent) return;

		// Auto-detect CLI path
		const detected = detectCLIPath(this.plugin.settings.simulateNodeMissing);
		if (detected.found && agent.cliPath !== detected.path) {
			agent.cliPath = detected.path;
			void this.plugin.saveSettings();
		}

		const section = containerEl.createDiv({ cls: "kimichu-settings-section" });

		// Section heading
		new Setting(section).setName(this.locale.cliStatusSection).setHeading();

		// Content container for dynamic status
		const content = section.createDiv({ cls: "kimichu-cli-status-content" });

		// Render CLI status content
		void this.renderCliStatusContent(content, agent);
	}

	/**
	 * Render CLI status inside container
	 */
	private async renderCliStatusContent(
		container: HTMLElement,
		agent: AgentConfig
	): Promise<void> {
		container.empty();

		const status = await checkCLIInstalled(agent.cliPath, this.plugin.settings.simulateNodeMissing);

		if (status.installed) {
			const versionStr = status.version || "?";

			// CLI status setting with version and refresh button
			const statusSetting = new Setting(container)
				.setName(this.locale.cliFound.replace("{version}", versionStr))
				.addButton(btn => btn
					.setIcon("refresh-cw")
					.setTooltip(this.locale.refreshButton)
					.onClick(() => {
						void this.renderCliStatusContent(container, agent);
					}));

			// Add success icon to name
			const successIcon = statusSetting.nameEl.createSpan({ cls: "kimichu-status-icon success" });
			setIcon(successIcon, "check");
			statusSetting.nameEl.prepend(successIcon);

			// Make version clickable (Easter egg for debug mode)
			statusSetting.nameEl.addClass("kimichu-debug-trigger");
			statusSetting.nameEl.addEventListener("click", (e) => {
				if ((e.target as HTMLElement).closest("button")) return;
				new DebugModeConfirmModal(this.app, this.plugin, () => this.display()).open();
			});

			// Terminal button setting
			new Setting(container)
				.setName(this.locale.openTerminal || "Open terminal")
				.setDesc(this.locale.openTerminalDesc || "Open system terminal with Kimi Code")
				.addButton(btn => btn
					.setIcon("terminal")
					.setCta()
					.onClick(() => {
						this.launchCommand("kimi");
					}));
		} else {
			// Error status
			const errorSetting = new Setting(container)
				.setName(this.locale.cliNotFound)
				.addButton(btn => btn
					.setIcon("refresh-cw")
					.setTooltip(this.locale.refreshButton)
					.onClick(() => {
						void this.renderCliStatusContent(container, agent);
					}));

			// Add error icon to name
			const errorIcon = errorSetting.nameEl.createSpan({ cls: "kimichu-status-icon error" });
			setIcon(errorIcon, "x-circle");
			errorSetting.nameEl.prepend(errorIcon);

			// Installation hint
			const installCmd = "curl -LsSf https://astral.sh/uv/install.sh | sh && uv tool install --python 3.13 kimi-cli";
			container.createEl("p", {
				cls: "kimichu-settings-note",
				text: this.locale.installWith + ":"
			});
			container.createEl("code", {
				cls: "kimichu-install-command",
				text: installCmd
			});

			// Install button setting
			new Setting(container)
				.setName(this.locale.startIntegration || "Install CLI")
				.addButton(btn => btn
					.setIcon("download")
					.setCta()
					.onClick(() => {
						void checkNodeInstalled(this.plugin.settings.simulateNodeMissing).then((nodeStatus) => {
							if (nodeStatus.installed) {
								this.launchCommand(installCmd);
							} else {
								this.showKimiInstallInstructions(container);
							}
						});
					}));
		}
	}
}

/**
 * Modal for managing all commands (builtin + custom)
 */
class CommandsManagementModal extends Modal {
	private plugin: KimichuPlugin;
	private onSave: () => void;

	private get locale(): SettingsLocale {
		return getSettingsLocale(this.plugin.settings.language);
	}

	constructor(app: App, plugin: KimichuPlugin, onSave: () => void) {
		super(app);
		this.plugin = plugin;
		this.onSave = onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("kimichu-commands-modal");

		new Setting(contentEl).setName(this.locale.commandsModalTitle).setHeading();

		// Built-in commands
		new Setting(contentEl).setName(this.locale.builtinCommands).setHeading();

		const builtinCommands = getBuiltinCommands(this.plugin.settings.language);
		for (const cmd of builtinCommands) {
			const isDisabled = this.plugin.settings.disabledBuiltinCommands.includes(cmd.id);
			new Setting(contentEl)
				.setName(cmd.command)
				.setDesc(cmd.description)
				.addToggle(toggle => toggle
					.setValue(!isDisabled)
					.onChange(async (value) => {
						if (value) {
							this.plugin.settings.disabledBuiltinCommands =
								this.plugin.settings.disabledBuiltinCommands.filter(id => id !== cmd.id);
						} else {
							this.plugin.settings.disabledBuiltinCommands.push(cmd.id);
						}
						await this.plugin.saveSettings();
					}));
		}

		// Custom commands
		new Setting(contentEl).setName(this.locale.customCommands).setHeading();

		// Add custom command button
		new Setting(contentEl)
			.setName(this.locale.addCustomCommand)
			.setDesc(this.locale.addCustomCommandDesc)
			.addButton(button => button
				.setButtonText(this.locale.addButton)
				.onClick(() => {
					new CommandModal(this.app, this.plugin, null, () => {
						this.onOpen(); // Refresh modal content
						this.onSave();
					}).open();
				}));

		// Display existing custom commands
		for (const cmd of this.plugin.settings.customCommands) {
			new Setting(contentEl)
				.setName(cmd.command)
				.setDesc(cmd.description)
				.addToggle(toggle => toggle
					.setValue(cmd.enabled !== false)
					.onChange(async (value) => {
						cmd.enabled = value;
						await this.plugin.saveSettings();
					}))
				.addButton(button => button
					.setButtonText(this.locale.editButton)
					.onClick(() => {
						new CommandModal(this.app, this.plugin, cmd, () => {
							this.onOpen();
							this.onSave();
						}).open();
					}))
				.addButton(button => button
					.setButtonText(this.locale.deleteButton)
					.setWarning()
					.onClick(async () => {
						this.plugin.settings.customCommands =
							this.plugin.settings.customCommands.filter(c => c.id !== cmd.id);
						await this.plugin.saveSettings();
						this.onOpen();
						this.onSave();
					}));
		}

		// Close button
		const buttons = contentEl.createDiv({ cls: "kimichu-modal-buttons" });
		const closeBtn = buttons.createEl("button", { text: this.locale.closeButton || "Close" });
		closeBtn.addEventListener("click", () => this.close());
	}

	onClose(): void {
		const { contentEl } = this;
		contentEl.empty();
	}
}

/**
 * Modal for managing all skills (builtin + custom)
 */
class SkillsManagementModal extends Modal {
	private plugin: KimichuPlugin;
	private onSave: () => void;

	private get locale(): SettingsLocale {
		return getSettingsLocale(this.plugin.settings.language);
	}

	constructor(app: App, plugin: KimichuPlugin, onSave: () => void) {
		super(app);
		this.plugin = plugin;
		this.onSave = onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("kimichu-skills-modal");

		new Setting(contentEl).setName(this.locale.skillsModalTitle).setHeading();

		const agent = this.plugin.getAgentByCliType("kimi");
		if (!agent) {
			contentEl.createEl("p", { text: "No agent found" });
			return;
		}

		const skillRefs = this.plugin.skillLoader?.getSkillReferences(this.plugin.settings.language) || [];
		const enabledSkills = agent.enabledSkills || [];
		const builtinSkills = skillRefs.filter(s => s.isBuiltin);
		const customSkills = skillRefs.filter(s => !s.isBuiltin);

		// Built-in skills
		new Setting(contentEl).setName(this.locale.builtinSkills || "Built-in skills").setHeading();

		if (builtinSkills.length === 0) {
			contentEl.createEl("p", {
				cls: "kimichu-settings-note",
				text: this.locale.noSkillsAvailable || "No skills available"
			});
		} else {
			for (const skill of builtinSkills) {
				this.renderSkillToggle(contentEl, skill, enabledSkills, false, agent);
			}
		}

		// Custom skills
		new Setting(contentEl).setName(this.locale.customSkills || "Custom skills").setHeading();

		// Add custom skill button
		new Setting(contentEl)
			.setName(this.locale.addCustomSkill || "Add custom skill")
			.setDesc(this.locale.addCustomSkillDesc || "Create your own skill with custom instructions")
			.addButton(button => button
				.setButtonText(this.locale.addButton || "Add")
				.onClick(() => {
					new CreateSkillModal(
						this.app,
						this.plugin.skillLoader,
						this.plugin.settings.language,
						(skillId: string) => {
							this.plugin.skillLoader.refresh();
							new Notice(this.locale.skillCreatedSuccess?.replace("{name}", skillId) || `Skill "${skillId}" created`);
							this.onOpen();
							this.onSave();
						}
					).open();
				}));

		// Display existing custom skills
		for (const skill of customSkills) {
			this.renderSkillToggle(contentEl, skill, enabledSkills, true, agent);
		}

		// Close button
		const buttons = contentEl.createDiv({ cls: "kimichu-modal-buttons" });
		const closeBtn = buttons.createEl("button", { text: this.locale.closeButton || "Close" });
		closeBtn.addEventListener("click", () => this.close());
	}

	private renderSkillToggle(
		container: HTMLElement,
		skill: { id: string; name: string; description: string; isBuiltin: boolean },
		enabledSkills: string[],
		showValidate: boolean,
		agent: AgentConfig
	): void {
		const isEnabled = enabledSkills.includes(skill.id);

		const setting = new Setting(container)
			.setName(skill.name)
			.setDesc(skill.description)
			.addToggle(toggle => toggle
				.setValue(isEnabled)
				.onChange(async (value) => {
					if (!agent.enabledSkills) {
						agent.enabledSkills = [];
					}
					if (value) {
						if (!agent.enabledSkills.includes(skill.id)) {
							agent.enabledSkills.push(skill.id);
						}
					} else {
						agent.enabledSkills = agent.enabledSkills.filter(id => id !== skill.id);
					}
					await this.plugin.saveSettings();
					this.plugin.skillLoader?.syncSkillsForAgent(
						agent.cliType,
						agent.enabledSkills || []
					);
				}));

		if (showValidate) {
			// Edit button
			setting.addButton(btn => btn
				.setIcon("pencil")
				.setTooltip(this.locale.editButton || "Edit")
				.onClick(() => {
					const fullSkill = this.plugin.skillLoader.getSkill(skill.id);
					if (fullSkill) {
						new EditSkillModal(
							this.app,
							this.plugin.skillLoader,
							fullSkill,
							this.plugin.settings.language,
							() => {
								this.plugin.skillLoader.refresh();
								this.plugin.syncAllAgentSkills();
								this.onOpen();
								this.onSave();
							},
							(deletedSkillId: string) => {
								for (const ag of this.plugin.settings.agents) {
									if (ag.enabledSkills?.includes(deletedSkillId)) {
										ag.enabledSkills = ag.enabledSkills.filter(id => id !== deletedSkillId);
									}
								}
								void this.plugin.saveSettings();
								this.plugin.skillLoader.refresh();
								this.plugin.syncAllAgentSkills();
								this.onOpen();
								this.onSave();
							}
						).open();
					}
				}));

			// Validate button
			setting.addButton(btn => btn
				.setIcon("check-circle")
				.setTooltip(this.locale.validateSkill || "Validate skill")
				.onClick(() => {
					new ValidateSkillModal(this.app, this.plugin.skillLoader, skill.id, this.plugin.settings.language).open();
				}));
		}
	}

	onClose(): void {
		const { contentEl } = this;
		contentEl.empty();
	}
}

/**
 * Modal for creating/editing custom slash commands
 */
class CommandModal extends Modal {
	private plugin: KimichuPlugin;
	private command: SlashCommand | null;
	private onSave: () => void;

	private nameInput!: TextComponent;
	private commandInput!: TextComponent;
	private descInput!: TextComponent;

	private get locale(): SettingsLocale {
		return getSettingsLocale(this.plugin.settings.language);
	}

	constructor(app: App, plugin: KimichuPlugin, command: SlashCommand | null, onSave: () => void) {
		super(app);
		this.plugin = plugin;
		this.command = command;
		this.onSave = onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();

		new Setting(contentEl).setName(this.command ? this.locale.editCommand : this.locale.newCustomCommand).setHeading();

		// Name field
		new Setting(contentEl)
			.setName(this.locale.nameField)
			.setDesc(this.locale.nameFieldDesc)
			.addText(text => {
				this.nameInput = text;
				text.setPlaceholder(this.locale.namePlaceholder)
					.setValue(this.command?.name ?? "");
			});

		// Command field
		new Setting(contentEl)
			.setName(this.locale.commandField)
			.setDesc(this.locale.commandFieldDesc)
			.addText(text => {
				this.commandInput = text;
				text.setPlaceholder(this.locale.commandPlaceholder)
					.setValue(this.command?.command ?? "/");
			});

		// Description field
		new Setting(contentEl)
			.setName(this.locale.descriptionField)
			.setDesc(this.locale.descriptionFieldDesc)
			.addText(text => {
				this.descInput = text;
				text.setPlaceholder(this.locale.descriptionPlaceholder)
					.setValue(this.command?.description ?? "");
			});

		// Prompt field
		new Setting(contentEl)
			.setName(this.locale.promptField)
			.setDesc(this.locale.promptFieldDesc);

		const promptContainer = contentEl.createDiv({ cls: "kimichu-prompt-container" });
		const promptTextarea = promptContainer.createEl("textarea", {
			cls: "kimichu-prompt-textarea",
			attr: { rows: "4", placeholder: this.locale.promptPlaceholder }
		});
		promptTextarea.value = this.command?.prompt ?? "";

		// Buttons
		const buttonContainer = contentEl.createDiv({ cls: "kimichu-modal-buttons" });

		const cancelBtn = buttonContainer.createEl("button", { text: this.locale.cancelButton });
		cancelBtn.addEventListener("click", () => this.close());

		const saveBtn = buttonContainer.createEl("button", {
			text: this.locale.saveButton,
			cls: "mod-cta"
		});
		saveBtn.addEventListener("click", () => {
			void this.save(promptTextarea.value);
		});
	}

	private async save(promptValue: string): Promise<void> {
		const name = this.nameInput.getValue().trim();
		const command = this.commandInput.getValue().trim();
		const description = this.descInput.getValue().trim();
		const prompt = promptValue.trim();

		// Validation
		if (!name || !command || !description || !prompt) {
			return;
		}

		// Ensure command starts with /
		const finalCommand = command.startsWith("/") ? command : "/" + command;

		if (this.command) {
			// Editing existing command
			const idx = this.plugin.settings.customCommands.findIndex(c => c.id === this.command!.id);
			if (idx !== -1) {
				this.plugin.settings.customCommands[idx] = {
					...this.command,
					name,
					command: finalCommand,
					description,
					prompt
				};
			}
		} else {
			// Creating new command
			const newCommand: SlashCommand = {
				id: crypto.randomUUID(),
				name,
				command: finalCommand,
				description,
				prompt,
				icon: "terminal",
				isBuiltin: false,
				enabled: true
			};
			this.plugin.settings.customCommands.push(newCommand);
		}

		await this.plugin.saveSettings();
		this.onSave();
		this.close();
	}

	onClose(): void {
		const { contentEl } = this;
		contentEl.empty();
	}
}

/**
 * Modal for editing agent personalization settings
 */
class AgentPersonalizationModal extends Modal {
	private plugin: KimichuPlugin;
	private onSave: () => void;

	private get locale(): SettingsLocale {
		return getSettingsLocale(this.plugin.settings.language);
	}

	constructor(app: App, plugin: KimichuPlugin, onSave: () => void) {
		super(app);
		this.plugin = plugin;
		this.onSave = onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("kimichu-personalization-modal");

		// Ensure agentPersonalization exists
		if (!this.plugin.settings.agentPersonalization) {
			this.plugin.settings.agentPersonalization = { ...DEFAULT_AGENT_PERSONALIZATION };
		}
		const personalization = this.plugin.settings.agentPersonalization;

		// Header with icon
		const header = contentEl.createDiv({ cls: "kimichu-personalization-header" });
		const headerIcon = header.createDiv({ cls: "kimichu-personalization-header-icon" });
		setIcon(headerIcon, "user");
		new Setting(header).setName(this.locale.agentPersonalization).setHeading();

		// Description
		contentEl.createEl("p", {
			cls: "kimichu-personalization-desc",
			text: this.locale.agentPersonalizationDesc
		});

		// Form container
		const form = contentEl.createDiv({ cls: "kimichu-personalization-form" });

		// User Name
		const nameGroup = form.createDiv({ cls: "kimichu-personalization-group" });
		const nameLabel = nameGroup.createDiv({ cls: "kimichu-personalization-label" });
		const nameLabelIcon = nameLabel.createSpan({ cls: "kimichu-personalization-label-icon" });
		setIcon(nameLabelIcon, "at-sign");
		nameLabel.createSpan({ text: this.locale.personalizationUserName });
		nameGroup.createEl("p", {
			cls: "kimichu-personalization-hint",
			text: this.locale.personalizationUserNameDesc
		});
		const nameInput = nameGroup.createEl("input", {
			cls: "kimichu-personalization-input",
			attr: {
				type: "text",
				placeholder: this.locale.personalizationUserNamePlaceholder
			}
		});
		nameInput.value = personalization.userName || "";

		// User Role
		const roleGroup = form.createDiv({ cls: "kimichu-personalization-group" });
		const roleLabel = roleGroup.createDiv({ cls: "kimichu-personalization-label" });
		const roleLabelIcon = roleLabel.createSpan({ cls: "kimichu-personalization-label-icon" });
		setIcon(roleLabelIcon, "briefcase");
		roleLabel.createSpan({ text: this.locale.personalizationUserRole });
		roleGroup.createEl("p", {
			cls: "kimichu-personalization-hint",
			text: this.locale.personalizationUserRoleDesc
		});
		const roleInput = roleGroup.createEl("input", {
			cls: "kimichu-personalization-input",
			attr: {
				type: "text",
				placeholder: this.locale.personalizationUserRolePlaceholder
			}
		});
		roleInput.value = personalization.userRole || "";

		// Work Context
		const workGroup = form.createDiv({ cls: "kimichu-personalization-group" });
		const workLabel = workGroup.createDiv({ cls: "kimichu-personalization-label" });
		const workLabelIcon = workLabel.createSpan({ cls: "kimichu-personalization-label-icon" });
		setIcon(workLabelIcon, "book-open");
		workLabel.createSpan({ text: this.locale.personalizationWorkContext });
		workGroup.createEl("p", {
			cls: "kimichu-personalization-hint",
			text: this.locale.personalizationWorkContextDesc
		});
		const workTextarea = workGroup.createEl("textarea", {
			cls: "kimichu-personalization-textarea",
			attr: {
				rows: "3",
				placeholder: this.locale.personalizationWorkContextPlaceholder
			}
		});
		workTextarea.value = personalization.workContext || "";

		// Communication Style
		const styleGroup = form.createDiv({ cls: "kimichu-personalization-group" });
		const styleLabel = styleGroup.createDiv({ cls: "kimichu-personalization-label" });
		const styleLabelIcon = styleLabel.createSpan({ cls: "kimichu-personalization-label-icon" });
		setIcon(styleLabelIcon, "message-circle");
		styleLabel.createSpan({ text: this.locale.personalizationCommunicationStyle });
		styleGroup.createEl("p", {
			cls: "kimichu-personalization-hint",
			text: this.locale.personalizationCommunicationStyleDesc
		});
		const styleTextarea = styleGroup.createEl("textarea", {
			cls: "kimichu-personalization-textarea",
			attr: {
				rows: "2",
				placeholder: this.locale.personalizationCommunicationStylePlaceholder
			}
		});
		styleTextarea.value = personalization.communicationStyle || "";

		// Current Focus
		const focusGroup = form.createDiv({ cls: "kimichu-personalization-group" });
		const focusLabel = focusGroup.createDiv({ cls: "kimichu-personalization-label" });
		const focusLabelIcon = focusLabel.createSpan({ cls: "kimichu-personalization-label-icon" });
		setIcon(focusLabelIcon, "target");
		focusLabel.createSpan({ text: this.locale.personalizationCurrentFocus });
		focusGroup.createEl("p", {
			cls: "kimichu-personalization-hint",
			text: this.locale.personalizationCurrentFocusDesc
		});
		const focusTextarea = focusGroup.createEl("textarea", {
			cls: "kimichu-personalization-textarea",
			attr: {
				rows: "2",
				placeholder: this.locale.personalizationCurrentFocusPlaceholder
			}
		});
		focusTextarea.value = personalization.currentFocus || "";

		// Buttons
		const buttonContainer = contentEl.createDiv({ cls: "kimichu-modal-buttons" });

		const clearBtn = buttonContainer.createEl("button", {
			text: this.locale.clearAllButton || "Clear all",
			cls: "kimichu-personalization-clear-btn"
		});
		clearBtn.addEventListener("click", () => {
			nameInput.value = "";
			roleInput.value = "";
			workTextarea.value = "";
			styleTextarea.value = "";
			focusTextarea.value = "";
		});

		// Spacer
		buttonContainer.createDiv({ cls: "kimichu-modal-buttons-spacer" });

		const cancelBtn = buttonContainer.createEl("button", { text: this.locale.cancelButton });
		cancelBtn.addEventListener("click", () => this.close());

		const saveBtn = buttonContainer.createEl("button", {
			text: this.locale.saveButton,
			cls: "mod-cta"
		});
		saveBtn.addEventListener("click", () => {
			this.plugin.settings.agentPersonalization = {
				userName: nameInput.value.trim(),
				userRole: roleInput.value.trim(),
				workContext: workTextarea.value.trim(),
				communicationStyle: styleTextarea.value.trim(),
				currentFocus: focusTextarea.value.trim()
			};
			void this.plugin.saveSettings().then(() => {
				this.onSave();
				this.close();
			});
		});
	}

	onClose(): void {
		const { contentEl } = this;
		contentEl.empty();
	}
}

/**
 * Modal with Kimi CLI installation instructions for specific OS
 */
class KimiInstallModal extends Modal {
	private plugin: KimichuPlugin;
	private os: "macos" | "windows" | "linux";

	private get locale(): SettingsLocale {
		return getSettingsLocale(this.plugin.settings.language);
	}

	constructor(app: App, plugin: KimichuPlugin, os: "macos" | "windows" | "linux") {
		super(app);
		this.plugin = plugin;
		this.os = os;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("kimichu-node-install-modal");

		switch (this.os) {
			case "macos":
				this.renderMacOSInstructions(contentEl);
				break;
			case "windows":
				this.renderWindowsInstructions(contentEl);
				break;
			case "linux":
				this.renderLinuxInstructions(contentEl);
				break;
		}
	}

	private renderMacOSInstructions(el: HTMLElement): void {
		el.createEl("h2", { text: "Install Kimi CLI on macOS" });

		// Option 1: uv (recommended)
		const option1 = el.createDiv({ cls: "kimichu-install-option kimichu-install-option-recommended" });
		option1.createEl("h4", { text: "Install via uv (recommended)" });

		const step1 = option1.createDiv({ cls: "kimichu-install-step" });
		const step1Header = step1.createDiv({ cls: "kimichu-install-step-header" });
		step1Header.createEl("span", { text: "Step 1: Install uv" });
		const runBtn1 = step1Header.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(runBtn1, "arrow-right");
		runBtn1.addEventListener("click", () => {
			this.plugin.openInSystemTerminal('curl -LsSf https://astral.sh/uv/install.sh | sh');
		});

		const step2 = option1.createDiv({ cls: "kimichu-install-step" });
		const step2Header = step2.createDiv({ cls: "kimichu-install-step-header" });
		step2Header.createEl("span", { text: "Step 2: Install Kimi CLI" });
		const runBtn2 = step2Header.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(runBtn2, "arrow-right");
		runBtn2.addEventListener("click", () => {
			this.plugin.openInSystemTerminal("uv tool install --python 3.13 kimi-cli && echo '✅ Kimi CLI installed!' && kimi --version");
			this.close();
		});

		// Option 2: pip
		const option2 = el.createDiv({ cls: "kimichu-install-option" });
		option2.createEl("h4", { text: "Install via pip" });

		const pipStep = option2.createDiv({ cls: "kimichu-install-step" });
		const pipHeader = pipStep.createDiv({ cls: "kimichu-install-step-header" });
		pipHeader.createEl("span", { text: "pip install kimi-cli" });
		const pipBtn = pipHeader.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(pipBtn, "arrow-right");
		pipBtn.addEventListener("click", () => {
			this.plugin.openInSystemTerminal("pip install kimi-cli");
			this.close();
		});

		// Close button
		const buttonContainer = el.createDiv({ cls: "kimichu-modal-buttons" });
		const closeBtn = buttonContainer.createEl("button", { text: this.locale.closeButton });
		closeBtn.addEventListener("click", () => this.close());
	}

	private renderWindowsInstructions(el: HTMLElement): void {
		el.createEl("h2", { text: "Install Kimi CLI on Windows" });

		// Option 1: uv (recommended)
		const option1 = el.createDiv({ cls: "kimichu-install-option kimichu-install-option-recommended" });
		option1.createEl("h4", { text: "Install via uv (recommended)" });

		option1.createEl("p", {
			text: "Install uv package manager, then use it to install Kimi CLI",
			cls: "kimichu-settings-note"
		});

		const step1 = option1.createDiv({ cls: "kimichu-install-step" });
		const step1Header = step1.createDiv({ cls: "kimichu-install-step-header" });
		step1Header.createEl("span", { text: "Step 1: Install uv" });
		const runBtn1 = step1Header.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(runBtn1, "arrow-right");
		runBtn1.addEventListener("click", () => {
			this.plugin.openInSystemTerminal('powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"');
		});

		const step2 = option1.createDiv({ cls: "kimichu-install-step" });
		const step2Header = step2.createDiv({ cls: "kimichu-install-step-header" });
		step2Header.createEl("span", { text: "Step 2: Install Kimi CLI" });
		const runBtn2 = step2Header.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(runBtn2, "arrow-right");
		runBtn2.addEventListener("click", () => {
			this.plugin.openInSystemTerminal("uv tool install --python 3.13 kimi-cli");
			this.close();
		});

		// Option 2: pip
		const option2 = el.createDiv({ cls: "kimichu-install-option" });
		option2.createEl("h4", { text: "Install via pip" });

		const pipStep = option2.createDiv({ cls: "kimichu-install-step" });
		const pipHeader = pipStep.createDiv({ cls: "kimichu-install-step-header" });
		pipHeader.createEl("span", { text: "pip install kimi-cli" });
		const pipBtn = pipHeader.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(pipBtn, "arrow-right");
		pipBtn.addEventListener("click", () => {
			this.plugin.openInSystemTerminal("pip install kimi-cli");
			this.close();
		});

		// Option 3: winget
		const option3 = el.createDiv({ cls: "kimichu-install-option" });
		option3.createEl("h4", { text: "Install via winget" });

		const wingetStep = option3.createDiv({ cls: "kimichu-install-step" });
		const wingetHeader = wingetStep.createDiv({ cls: "kimichu-install-step-header" });
		wingetHeader.createEl("span", { text: "winget install MoonshotAI.KimiCLI" });
		const wingetBtn = wingetHeader.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(wingetBtn, "arrow-right");
		wingetBtn.addEventListener("click", () => {
			this.plugin.openInSystemTerminal("winget install MoonshotAI.KimiCLI");
			this.close();
		});

		// Close button
		const buttonContainer = el.createDiv({ cls: "kimichu-modal-buttons" });
		const closeBtn = buttonContainer.createEl("button", { text: this.locale.closeButton });
		closeBtn.addEventListener("click", () => this.close());
	}

	private renderLinuxInstructions(el: HTMLElement): void {
		el.createEl("h2", { text: "Install Kimi CLI on Linux" });

		// Option 1: uv (recommended)
		const option1 = el.createDiv({ cls: "kimichu-install-option kimichu-install-option-recommended" });
		option1.createEl("h4", { text: "Install via uv (recommended)" });
		const step1 = option1.createDiv({ cls: "kimichu-install-step" });
		const step1Header = step1.createDiv({ cls: "kimichu-install-step-header" });
		step1Header.createEl("span", { text: "Step 1: Install uv" });
		const runBtn1 = step1Header.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(runBtn1, "arrow-right");
		runBtn1.addEventListener("click", () => {
			this.plugin.openInSystemTerminal('curl -LsSf https://astral.sh/uv/install.sh | sh');
		});

		const step2 = option1.createDiv({ cls: "kimichu-install-step" });
		const step2Header = step2.createDiv({ cls: "kimichu-install-step-header" });
		step2Header.createEl("span", { text: "Step 2: Install Kimi CLI" });
		const runBtn2 = step2Header.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(runBtn2, "arrow-right");
		runBtn2.addEventListener("click", () => {
			this.plugin.openInSystemTerminal("uv tool install --python 3.13 kimi-cli");
			this.close();
		});

		// Option 2: pip
		const option2 = el.createDiv({ cls: "kimichu-install-option" });
		option2.createEl("h4", { text: "Install via pip" });
		const pipStep = option2.createDiv({ cls: "kimichu-install-step" });
		const pipHeader = pipStep.createDiv({ cls: "kimichu-install-step-header" });
		pipHeader.createEl("span", { text: "pip install kimi-cli" });
		const pipBtn = pipHeader.createEl("button", {
			cls: "kimichu-run-command-btn",
			attr: { "aria-label": this.locale.installViaTerminal, "title": this.locale.installViaTerminal }
		});
		setIcon(pipBtn, "arrow-right");
		pipBtn.addEventListener("click", () => {
			this.plugin.openInSystemTerminal("pip install kimi-cli");
			this.close();
		});

		// Option 3: Package managers
		const option3 = el.createDiv({ cls: "kimichu-install-option" });
		option3.createEl("h4", { text: "Distribution packages" });
		option3.createEl("p", {
			cls: "kimichu-settings-note",
			text: "Some distributions may have Kimi CLI in their repositories. Check your package manager."
		});

		// Documentation link
		const option4 = el.createDiv({ cls: "kimichu-install-option" });
		option4.createEl("h4", { text: "Documentation" });

		const docStep = option4.createDiv({ cls: "kimichu-install-step" });
		const docLink = docStep.createEl("a", {
			text: "Kimi CLI Documentation",
			href: "https://github.com/moonshot-ai/kimi-cli"
		});
		docLink.setAttr("target", "_blank");





		// Close button
		const buttonContainer = el.createDiv({ cls: "kimichu-modal-buttons" });
		const closeBtn = buttonContainer.createEl("button", { text: this.locale.closeButton });
		closeBtn.addEventListener("click", () => this.close());
	}

	onClose(): void {
		const { contentEl } = this;
		contentEl.empty();
	}
}

/**
 * Modal for confirming debug mode activation
 */
class DebugModeConfirmModal extends Modal {
	private plugin: KimichuPlugin;
	private onConfirm: () => void;

	constructor(app: App, plugin: KimichuPlugin, onConfirm: () => void) {
		super(app);
		this.plugin = plugin;
		this.onConfirm = onConfirm;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("kimichu-debug-confirm-modal");

		// Header with warning icon
		const header = contentEl.createDiv({ cls: "kimichu-debug-modal-header" });
		const iconSpan = header.createSpan({ cls: "kimichu-debug-modal-icon" });
		setIcon(iconSpan, "alert-triangle");
		header.createEl("h2", { text: "Activate debug mode?" });

		// Description
		contentEl.createEl("p", {
			cls: "kimichu-debug-modal-desc",
			text: "You found a secret feature for testing the interface. Debug mode allows simulating various CLI and Node.js installation states."
		});

		contentEl.createEl("p", {
			cls: "kimichu-debug-modal-note",
			text: "⚠️ Это режим только для разработчиков и тестирования UI. Обычным пользователям он не нужен."
		});

		// Buttons
		const buttonContainer = contentEl.createDiv({ cls: "kimichu-modal-buttons kimichu-debug-buttons" });

		// Cancel button (red, warning)
		const cancelBtn = buttonContainer.createEl("button", {
			text: "Don't do it, there's nothing interesting",
			cls: "kimichu-debug-cancel-btn"
		});
		cancelBtn.addEventListener("click", () => this.close());

		// Confirm button
		const confirmBtn = buttonContainer.createEl("button", {
			text: "Да, мне надо",
			cls: "mod-cta"
		});
		confirmBtn.addEventListener("click", () => {
			this.plugin.settings.debugModeEnabled = true;
			void this.plugin.saveSettings().then(() => {
				this.onConfirm();
				this.close();
			});
		});
	}

	onClose(): void {
		const { contentEl } = this;
		contentEl.empty();
	}
}
