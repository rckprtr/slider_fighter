export interface MxlvlRunEndProps {
  score?: number;
  outcome?: 'win' | 'loss' | 'quit';
  cause?: string;
  duration_ms?: number;
  durationSec?: number;
  is_pb?: boolean;
  [key: string]: string | number | boolean | undefined;
}

export interface MxlvlContext {
  embedded: boolean;
  game: string;
  sessionId?: string;
  muted?: boolean;
  paused?: boolean;
}

export interface MxlvlSDK {
  ready(meta?: Record<string, string | number | boolean>): void;
  runStart(props?: Record<string, string | number | boolean>): void;
  runEnd(props?: MxlvlRunEndProps): void;
  score(val: number, props?: Record<string, string | number | boolean>): void;
  milestone(id: string, props?: Record<string, string | number | boolean>): void;
  death(props?: Record<string, string | number | boolean>): void;
  error(err: unknown, props?: Record<string, string | number | boolean>): void;
  track(name: string, props?: Record<string, string | number | boolean>): void;
  onMute(cb: (muted: boolean) => void): (() => void) | void;
  onPause(cb: (paused: boolean) => void): (() => void) | void;
  getContext(): MxlvlContext;
}

declare global {
  interface Window {
    MXLVL?: MxlvlSDK;
  }
}

export {};
