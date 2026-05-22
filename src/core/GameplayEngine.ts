import { Lane, JudgmentRating, Note, GameplayState, EventEmitter } from './types';

export class GameplayEngine extends EventEmitter {
  public notes: Note[] = [];
  public state: GameplayState;
  
  // Timing windows in seconds
  private readonly windowPerfect = 0.045; // ±45ms
  private readonly windowGreat = 0.090;   // ±90ms
  private readonly windowGood = 0.135;    // ±135ms
  
  private beatDuration = 0.5;

  constructor() {
    super();
    this.state = this.getInitialState();
  }

  public reset(bpm: number): void {
    this.beatDuration = 60 / bpm;
    this.state = this.getInitialState();
    this.generateChart();
    this.emit('stateUpdate', this.state);
  }

  private getInitialState(): GameplayState {
    return {
      score: 0,
      combo: 0,
      maxCombo: 0,
      perfectCount: 0,
      greatCount: 0,
      goodCount: 0,
      missCount: 0,
      accuracy: 100.0
    };
  }

  private generateChart(): void {
    const notes: Note[] = [];
    let idCounter = 0;

    const addNote = (beat: number, lane: Lane) => {
      notes.push({
        id: `note_${idCounter++}`,
        lane,
        beat,
        time: beat * this.beatDuration
      });
    };

    // total 128 beats (32 measures * 4 beats)
    // Intro: beats 4 to 32
    // Drop: beats 32 to 96
    // Outro: beats 96 to 120
    for (let beat = 4; beat < 120; beat++) {
      const measure = Math.floor(beat / 4);
      const beatInMeasure = beat % 4;

      if (measure >= 1 && measure < 8) {
        // Slow intro: play on beats 1 and 3 of every measure
        if (beatInMeasure === 0 || beatInMeasure === 2) {
          addNote(beat, beatInMeasure === 0 ? 'left' : 'right');
        }
      } 
      else if (measure >= 8 && measure < 24) {
        // Drop section: notes on every downbeat
        const mainLane = beat % 2 === 0 ? 'left' : 'right';
        addNote(beat, mainLane);

        // Add syncopation (8th notes) on measures that are even
        if (measure % 2 === 0 && (beatInMeasure === 1 || beatInMeasure === 3)) {
          addNote(beat + 0.5, mainLane === 'left' ? 'right' : 'left');
        }
      } 
      else if (measure >= 24) {
        // Outro: simple beats on measure starts
        if (beatInMeasure === 0) {
          addNote(beat, 'left');
        } else if (beatInMeasure === 2) {
          addNote(beat, 'right');
        }
      }
    }

    // Sort by target time to maintain order
    this.notes = notes.sort((a, b) => a.time - b.time);
  }

  // Update check for missed notes that passed the target zone
  public update(audioTime: number): void {
    let stateChanged = false;

    for (const note of this.notes) {
      // If note has passed the GOOD timing window without being hit and is not already judged
      if (!note.hitRating && !note.missed && audioTime > note.time + this.windowGood) {
        note.missed = true;
        note.hitRating = 'MISS';
        
        this.state.missCount++;
        this.state.combo = 0;
        
        this.calculateAccuracy();
        
        this.emit('noteMissed', { note, combo: this.state.combo });
        stateChanged = true;
      }
    }

    if (stateChanged) {
      this.emit('stateUpdate', this.state);
    }
  }

  // Handle a user keypress on a specific lane
  public handleTap(lane: Lane, tapTime: number): JudgmentRating | null {
    // Find the first unjudged note in this lane
    const targetNote = this.notes.find(n => n.lane === lane && !n.hitRating && !n.missed);

    if (!targetNote) {
      return null; // Tapping when there are no notes
    }

    const diff = tapTime - targetNote.time; // Negative = early, Positive = late
    const absDiff = Math.abs(diff);

    // If tapping is too early (outside the GOOD window), ignore it
    if (diff < -this.windowGood) {
      return null; 
    }

    // Determine rating based on difference
    let rating: JudgmentRating;
    let scoreAdd = 0;

    if (absDiff <= this.windowPerfect) {
      rating = 'PERFECT';
      scoreAdd = 1000;
      this.state.perfectCount++;
    } else if (absDiff <= this.windowGreat) {
      rating = 'GREAT';
      scoreAdd = 600;
      this.state.greatCount++;
    } else if (absDiff <= this.windowGood) {
      rating = 'GOOD';
      scoreAdd = 300;
      this.state.goodCount++;
    } else {
      // Tapped right around the window but technically missed
      rating = 'MISS';
      this.state.missCount++;
      this.state.combo = 0;
      targetNote.missed = true;
    }

    targetNote.hitRating = rating;
    targetNote.hitOffset = diff * 1000; // Store offset in ms

    if (rating !== 'MISS') {
      this.state.combo++;
      if (this.state.combo > this.state.maxCombo) {
        this.state.maxCombo = this.state.combo;
      }
      
      // Add combo multiplier (simple bonus)
      const comboBonus = Math.floor(this.state.combo / 10) * 100;
      this.state.score += scoreAdd + comboBonus;
      
      this.emit('noteHit', {
        note: targetNote,
        rating,
        offset: targetNote.hitOffset,
        combo: this.state.combo,
        score: this.state.score
      });
    } else {
      this.emit('noteMissed', {
        note: targetNote,
        combo: this.state.combo
      });
    }

    this.calculateAccuracy();
    this.emit('stateUpdate', this.state);
    
    return rating;
  }

  private calculateAccuracy(): void {
    const totalJudged = this.state.perfectCount + this.state.greatCount + this.state.goodCount + this.state.missCount;
    if (totalJudged === 0) {
      this.state.accuracy = 100.0;
      return;
    }
    
    // Weighted accuracy formula
    const weightedSum = (this.state.perfectCount * 3) + (this.state.greatCount * 2) + (this.state.goodCount * 1);
    const maxPossible = totalJudged * 3;
    
    this.state.accuracy = parseFloat(((weightedSum / maxPossible) * 100).toFixed(2));
  }

  public checkSongFinished(): boolean {
    // If all notes are judged, song is complete
    return this.notes.every(n => n.hitRating !== undefined || n.missed);
  }
}
