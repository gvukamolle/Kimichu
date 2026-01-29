/**
 * Backward compatibility alias for KimiService
 * This file exists to maintain compatibility with existing imports
 * during the migration from Claude Code to Kimi Code.
 * 
 * TODO: Remove this file after all imports are updated to use KimiService
 */

export { KimiService as ClaudeService } from "./KimiService";
export { KimiService as default } from "./KimiService";
