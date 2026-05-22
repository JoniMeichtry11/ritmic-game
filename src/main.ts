import './index.css';
import { AudioEngine } from './core/AudioEngine';
import { GameplayEngine } from './core/GameplayEngine';
import { GameVisuals } from './graphics/GameVisuals';
import { Lane } from './core/types';

class GameController {
  private audio!: AudioEngine;
  private gameplay!: GameplayEngine;
  private visuals!: GameVisuals;

  private isGameRunning = false;
  private isInitialized = false;

  private startOverlay!: HTMLElement;
  private gameOverOverlay!: HTMLElement;
  private startButton!: HTMLButtonElement;
  private restartButton!: HTMLButtonElement;

  constructor() {
    this.audio = new AudioEngine();
    this.gameplay = new GameplayEngine();
    this.visuals = new GameVisuals();

    this.cacheDOMElements();
    this.setupMenuListeners();
  }

  private cacheDOMElements(): void {
    this.startOverlay = document.getElementById('start-overlay')!;
    this.gameOverOverlay = document.getElementById('game-over-overlay')!;
    this.startButton = document.getElementById('start-button') as HTMLButtonElement;
    this.restartButton = document.getElementById('restart-button') as HTMLButtonElement;
  }

  private setupMenuListeners(): void {
    this.startButton.addEventListener('click', () => this.initializeGame());
    this.restartButton.addEventListener('click', () => this.restartGame());
  }

  private async initializeGame(): Promise<void> {
    if (this.isInitialized) return;

    this.startButton.disabled = true;
    this.startButton.innerText = 'LOADING SYSTEMS...';

    try {
      // 1. Initialize Web Audio & PixiJS
      await this.audio.initialize();
      await this.visuals.initialize();
      
      // 2. Setup pub-sub relationships
      this.gameplay.on('noteHit', ({ note, rating, combo }) => {
        this.visuals.triggerHitVisual(note.lane, rating, combo);
        this.audio.playHitSFX(rating);
      });

      this.gameplay.on('noteMissed', ({ note, combo }) => {
        this.visuals.triggerMissVisual(note.lane, combo);
        this.audio.playHitSFX('MISS');
      });

      this.gameplay.on('stateUpdate', (state) => {
        this.visuals.updateUIState(state);
      });

      // Synchronize visual beat pulse from the audio scheduler
      this.audio.setCallbacks(
        (beat) => {
          this.visuals.triggerBeat(beat);
        },
        () => {
          this.handleSongComplete();
        }
      );

      // 3. Register standard game tick
      this.visuals.registerTicker((dt) => this.gameTick(dt));

      // 4. Attach input listeners
      this.setupInputListeners();

      this.isInitialized = true;
      this.startGame();
    } catch (err) {
      console.error('Core system initialization failed:', err);
      this.startButton.disabled = false;
      this.startButton.innerText = 'RETRY INITIALIZE';
    }
  }

  private startGame(): void {
    // Hide startup screen
    this.startOverlay.classList.add('hidden');
    this.gameOverOverlay.classList.add('hidden');

    // Reset gameplay logic at 120 BPM
    this.gameplay.reset(this.audio.bpm);
    
    // Start playback
    this.audio.start();
    this.isGameRunning = true;
  }

  private restartGame(): void {
    this.gameOverOverlay.classList.add('hidden');
    this.startGame();
  }

  private setupInputListeners(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.isGameRunning || e.repeat) return;

      let lane: Lane | null = null;

      if (e.code === 'KeyD' || e.code === 'KeyF') {
        lane = 'left';
      } else if (e.code === 'KeyK' || e.code === 'KeyJ') {
        lane = 'right';
      }

      if (lane) {
        // Record exact audio timestamp of the hit
        const tapTime = this.audio.getCurrentTime();
        this.gameplay.handleTap(lane, tapTime);
      }
    });
  }

  private gameTick(_dt: number): void {
    if (!this.isGameRunning) return;

    const audioTime = this.audio.getCurrentTime();
    const currentBeat = audioTime / this.audio.beatDuration;

    // Update gameplay engine (checks for misses)
    this.gameplay.update(audioTime);

    // Draw active notes and progress bar
    this.visuals.renderNotes(this.gameplay.notes, currentBeat);
    this.visuals.renderProgressBar(this.audio.getProgress());

    // Check if song has finished
    if (this.gameplay.checkSongFinished()) {
      this.handleSongComplete();
    }
  }

  private handleSongComplete(): void {
    if (!this.isGameRunning) return;
    this.isGameRunning = false;
    
    // Stop playback loop
    this.audio.stop();

    // Show Game Over menu after 1.5s delay so player can watch the final particles settle
    setTimeout(() => {
      this.showGameOverScreen();
    }, 1500);
  }

  private showGameOverScreen(): void {
    const finalState = this.gameplay.state;

    document.getElementById('final-score')!.innerText = finalState.score.toLocaleString();
    document.getElementById('final-accuracy')!.innerText = `${finalState.accuracy.toFixed(2)}%`;
    document.getElementById('max-combo')!.innerText = finalState.maxCombo.toString();

    const titleEl = document.getElementById('game-over-title')!;
    if (finalState.accuracy >= 98.0) {
      titleEl.innerText = 'ALL PERFECT // SSS';
      titleEl.style.textShadow = '0 0 20px #00f0ff';
    } else if (finalState.accuracy >= 95.0) {
      titleEl.innerText = 'EXCELLENT // SS';
      titleEl.style.textShadow = '0 0 20px #39ff14';
    } else if (finalState.accuracy >= 90.0) {
      titleEl.innerText = 'GREAT PROGRESS // S';
      titleEl.style.textShadow = '0 0 20px #9d00ff';
    } else if (finalState.missCount === 0) {
      titleEl.innerText = 'FULL COMBO // A';
      titleEl.style.textShadow = '0 0 20px #ff0055';
    } else {
      titleEl.innerText = 'SYSTEM COMPLETED';
      titleEl.style.textShadow = 'none';
    }

    this.gameOverOverlay.classList.remove('hidden');
  }
}

// Boot game on page load
window.addEventListener('DOMContentLoaded', () => {
  new GameController();
});
