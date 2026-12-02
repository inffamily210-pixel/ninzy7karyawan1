export type Aspect = '9:16' | '16:9' | '1:1';
export interface GeneratedMedia { bytes: Buffer; mime: string; meta: Record<string, unknown> }
export interface ImageProvider {
  name: string; model: string; supportsReferences: boolean;
  generate(req: { prompt: string; aspectRatio: Aspect; references?: { bytes: Buffer; mime: string }[] }): Promise<GeneratedMedia>;
}
export interface VideoProvider {
  name: string; model: string;
  generate(req: { prompt: string; image: { bytes: Buffer; mime: string }; durationSec: number; aspectRatio: Aspect }): Promise<GeneratedMedia>;
}
