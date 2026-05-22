export type Lane = 'left' | 'right';

export type JudgmentRating = 'PERFECT' | 'GREAT' | 'GOOD' | 'MISS';

export interface Note {
  id: string;
  lane: Lane;
  beat: number;      // Target beat (e.g. beat 4.0)
  time: number;      // Target audio time in seconds (calculated from beat and BPM)
  hitRating?: JudgmentRating;
  hitOffset?: number; // Timing offset in ms (positive = late, negative = early)
  missed?: boolean;
}

export interface GameplayState {
  score: number;
  combo: number;
  maxCombo: number;
  perfectCount: number;
  greatCount: number;
  goodCount: number;
  missCount: number;
  accuracy: number; // 0 to 100
}

// Event Types for decoupled event-driven flow
export interface GameEvents {
  noteSpawned: (note: Note) => void;
  noteHit: (data: { note: Note; rating: JudgmentRating; offset: number; combo: number; score: number }) => void;
  noteMissed: (data: { note: Note; combo: number }) => void;
  beatUpdate: (data: { beat: number; time: number }) => void;
  stateUpdate: (state: GameplayState) => void;
  songFinished: (finalState: GameplayState) => void;
}

export type EventCallback<T extends keyof GameEvents> = GameEvents[T];

export class EventEmitter {
  private listeners: { [key: string]: any[] } = {};

  on<T extends keyof GameEvents>(event: T, callback: EventCallback<T>): void {
    if (!this.listeners[event]) {
      this.listeners[event] = [];
    }
    this.listeners[event].push(callback);
  }

  off<T extends keyof GameEvents>(event: T, callback: EventCallback<T>): void {
    if (!this.listeners[event]) return;
    this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
  }

  emit<T extends keyof GameEvents>(event: T, ...args: Parameters<GameEvents[T]>): void {
    const list = this.listeners[event];
    if (list) {
      for (const cb of list) {
        cb(...args);
      }
    }
  }
}
