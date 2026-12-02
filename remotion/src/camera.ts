import type { CameraMove } from './types';

/** Ken Burns style camera for still images. p goes 0 -> 1 over the scene. Pans/tilts keep scale >= 1.12 so edges never show. */
export function cameraTransform(move: CameraMove, p: number): string {
  const lerp = (a: number, b: number) => a + (b - a) * p;
  switch (move) {
    case 'push_in': return `scale(${lerp(1, 1.15)})`;
    case 'pull_out': return `scale(${lerp(1.15, 1)})`;
    case 'pan_left': return `translate(${lerp(-3, 3)}%, 0%) scale(1.12)`;
    case 'pan_right': return `translate(${lerp(3, -3)}%, 0%) scale(1.12)`;
    case 'tilt_up': return `translate(0%, ${lerp(-3, 3)}%) scale(1.12)`;
    case 'tilt_down': return `translate(0%, ${lerp(3, -3)}%) scale(1.12)`;
    default: return 'scale(1)';
  }
}
