/**
 * Backward-compat re-export.
 * Реальная реализация теперь в passes/hoisting.ts (для composable passes системы).
 * См. план feature flags: эта структура позволяет легко добавлять новые фичи как отдельные passes.
 */
export { applyHoisting } from './passes/hoisting.js';
