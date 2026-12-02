export interface TtsRequest { text: string; language: 'en' | 'id'; voice?: string; speed: number; instructions?: string }
export interface TtsResult { bytes: Buffer; mime: string; voice: string; meta: Record<string, unknown> }
export interface TtsProvider { name: string; model: string; synthesize(req: TtsRequest): Promise<TtsResult> }
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
