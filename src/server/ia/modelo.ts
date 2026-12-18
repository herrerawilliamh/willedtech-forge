/** Modelo de Claude para el modo IA. Se cambia con `FORGE_IA_MODELO` (sin interfaz para eso). */
export const MODELO_IA_DEFECTO = 'claude-opus-5-5';
export const modeloIA = (env: NodeJS.ProcessEnv = process.env) => env.FORGE_IA_MODELO?.trim() || MODELO_IA_DEFECTO;
