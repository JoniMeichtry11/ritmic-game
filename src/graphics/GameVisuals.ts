import { Application, Container, Graphics, Text, TextStyle } from 'pixi.js';
import { Lane, JudgmentRating, Note, GameplayState } from '../core/types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: number;
  alpha: number;
  size: number;
  life: number;
  maxLife: number;
}

interface FloatingText {
  element: Text;
  yVelocity: number;
  life: number;
  maxLife: number;
}

export class GameVisuals {
  private app!: Application;
  private container!: Container; // Main container for gameplay (for screen shake)
  private tunnelGraphics!: Graphics;
  private laneGraphics!: Graphics;
  private targetGraphics!: Graphics;
  private notesGraphics!: Graphics;
  private particlesGraphics!: Graphics;

  // UI elements
  private uiContainer!: Container;
  private scoreText!: Text;
  private comboText!: Text;
  private accuracyText!: Text;
  private progressGraphics!: Graphics;

  // Visual state
  private cx = 0;
  private cy = 0;
  private laneLength = 0;
  private tunnelRings: number[] = [0.1, 0.25, 0.4, 0.6, 0.8, 1.0];
  
  // Audio sync pulse
  private beatPulse = 0;
  
  // Game feel
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private shakeIntensity = 0;
  private leftFlashAlpha = 0;
  private rightFlashAlpha = 0;

  // Colors
  private readonly colorCyan = 0x00f0ff;
  private readonly colorMagenta = 0xff0055;
  private readonly colorPurple = 0x9d00ff;
  private readonly colorWhite = 0xffffff;

  constructor() {}

  public async initialize(): Promise<void> {
    this.app = new Application();
    
    // Initialize the app asynchronously (PixiJS v8 style)
    await this.app.init({
      resizeTo: window,
      background: '#030307',
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true
    });

    // Mount canvas
    const appEl = document.getElementById('app');
    if (appEl) {
      appEl.appendChild(this.app.canvas);
    }

    // Set center coordinates
    this.updateScreenDimensions();

    // Create container hierarchy
    this.container = new Container();
    this.app.stage.addChild(this.container);

    // Create graphics nodes
    this.tunnelGraphics = new Graphics();
    this.laneGraphics = new Graphics();
    this.targetGraphics = new Graphics();
    this.notesGraphics = new Graphics();
    this.particlesGraphics = new Graphics();

    this.container.addChild(this.tunnelGraphics);
    this.container.addChild(this.laneGraphics);
    this.container.addChild(this.targetGraphics);
    this.container.addChild(this.notesGraphics);
    this.container.addChild(this.particlesGraphics);

    // Setup UI
    this.setupUI();

    // Resize listener
    window.addEventListener('resize', () => {
      this.updateScreenDimensions();
      this.layoutUI();
    });
  }

  private updateScreenDimensions(): void {
    this.cx = this.app.screen.width / 2;
    this.cy = this.app.screen.height / 2;
    // Set lane length to occupy roughly 40% of the screen width on each side
    this.laneLength = Math.min(600, this.app.screen.width * 0.42);
  }

  private setupUI(): void {
    this.uiContainer = new Container();
    this.app.stage.addChild(this.uiContainer);

    const monoStyle = new TextStyle({
      fontFamily: 'Share Tech Mono',
      fontSize: 24,
      fill: '#ffffff',
      fontWeight: 'bold',
      dropShadow: {
        alpha: 0.5,
        angle: Math.PI / 6,
        blur: 4,
        color: '#000000',
        distance: 2
      }
    });

    const comboStyle = new TextStyle({
      fontFamily: 'Outfit',
      fontSize: 80,
      fill: '#ffffff',
      fontWeight: '900',
      align: 'center',
      dropShadow: {
        alpha: 0.3,
        blur: 15,
        color: '#9d00ff',
        distance: 0
      }
    });

    this.scoreText = new Text({ text: '000,000', style: monoStyle });
    this.accuracyText = new Text({ text: '100.00%', style: monoStyle });
    this.comboText = new Text({ text: '', style: comboStyle });
    
    // Set anchor point for combo text to center
    this.comboText.anchor.set(0.5, 0.5);

    this.uiContainer.addChild(this.scoreText);
    this.uiContainer.addChild(this.accuracyText);
    this.uiContainer.addChild(this.comboText);

    this.progressGraphics = new Graphics();
    this.uiContainer.addChild(this.progressGraphics);

    this.layoutUI();
  }

  private layoutUI(): void {
    // Score top left
    this.scoreText.position.set(40, 40);
    
    // Accuracy top right
    this.accuracyText.position.set(this.app.screen.width - this.accuracyText.width - 40, 40);
    
    // Combo center top
    this.comboText.position.set(this.cx, this.cy - 120);
  }

  public registerTicker(updateFn: (dt: number) => void): void {
    this.app.ticker.add((ticker) => {
      // ticker.deltaTime is normalized frame time (~1 at 60fps). 
      // We convert it to seconds for consistent animations.
      const dt = ticker.deltaTime / 60;
      updateFn(dt);
      this.draw(dt);
    });
  }

  // Triggered on audio beat
  public triggerBeat(_beat: number): void {
    // Make pulse peak on beat, decay exponentially in draw loop
    this.beatPulse = 1.0;
  }

  // Handle hit effects
  public triggerHitVisual(lane: Lane, rating: JudgmentRating, combo: number): void {
    const targetX = lane === 'left' ? this.cx - 80 : this.cx + 80;
    const targetY = this.cy;
    const color = lane === 'left' ? this.colorCyan : this.colorMagenta;

    // 1. Add screen shake
    if (rating === 'PERFECT') {
      this.shakeIntensity = 12;
    } else if (rating === 'GREAT') {
      this.shakeIntensity = 7;
    } else {
      this.shakeIntensity = 4;
    }

    // 2. Spawn particles
    const particleCount = rating === 'PERFECT' ? 25 : rating === 'GREAT' ? 15 : 8;
    for (let i = 0; i < particleCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 100 + Math.random() * 300;
      this.particles.push({
        x: targetX,
        y: targetY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color,
        alpha: 1.0,
        size: 3 + Math.random() * 5,
        life: 0,
        maxLife: 0.3 + Math.random() * 0.4
      });
    }

    // 3. Trigger flash
    if (lane === 'left') {
      this.leftFlashAlpha = 1.0;
    } else {
      this.rightFlashAlpha = 1.0;
    }

    // 4. Create floating rating text
    this.spawnFloatingText(rating, targetX, targetY - 40);

    // 5. Update combo text
    if (combo > 0) {
      this.comboText.text = `${combo}`;
      this.comboText.style.fill = rating === 'PERFECT' ? '#ffffff' : rating === 'GREAT' ? '#00f0ff' : '#ff0055';
      // pop scale effect
      this.comboText.scale.set(1.4);
    } else {
      this.comboText.text = '';
    }
  }

  // Handle miss effects
  public triggerMissVisual(lane: Lane, _combo: number): void {
    const targetX = lane === 'left' ? this.cx - 80 : this.cx + 80;
    this.spawnFloatingText('MISS', targetX, this.cy - 40);
    
    // Clear combo text
    this.comboText.text = '';
    this.shakeIntensity = 3;
  }

  private spawnFloatingText(text: string, x: number, y: number): void {
    let colorStr = '#ffffff';
    let glowColor = '#ffffff';
    if (text === 'PERFECT') {
      colorStr = '#ffffff';
      glowColor = '#00f0ff';
    } else if (text === 'GREAT') {
      colorStr = '#00f0ff';
      glowColor = '#9d00ff';
    } else if (text === 'GOOD') {
      colorStr = '#9d00ff';
      glowColor = '#ff0055';
    } else if (text === 'MISS') {
      colorStr = '#ff0055';
      glowColor = '#ff0000';
    }

    const textStyle = new TextStyle({
      fontFamily: 'Outfit',
      fontSize: 22,
      fill: colorStr,
      fontWeight: '900',
      letterSpacing: 2,
      dropShadow: {
        alpha: 0.8,
        blur: 10,
        color: glowColor,
        distance: 0
      }
    });

    const pixiText = new Text({ text, style: textStyle });
    pixiText.anchor.set(0.5, 0.5);
    pixiText.position.set(x, y);
    
    this.container.addChild(pixiText);
    
    this.floatingTexts.push({
      element: pixiText,
      yVelocity: -80, // upward drift pixels per second
      life: 0,
      maxLife: 0.6
    });
  }

  public updateUIState(state: GameplayState): void {
    // Format score to 6 digit padded string
    this.scoreText.text = state.score.toLocaleString('en-US', { minimumIntegerDigits: 6, useGrouping: false });
    this.accuracyText.text = `${state.accuracy.toFixed(2)}%`;
    this.accuracyText.position.set(this.app.screen.width - this.accuracyText.width - 40, 40);
  }

  private draw(dt: number): void {
    // 1. Process Screen Shake
    if (this.shakeIntensity > 0.1) {
      const shakeX = (Math.random() * 2 - 1) * this.shakeIntensity;
      const shakeY = (Math.random() * 2 - 1) * this.shakeIntensity;
      this.container.position.set(shakeX, shakeY);
      this.shakeIntensity *= Math.exp(-10 * dt); // fast decay
    } else {
      this.container.position.set(0, 0);
    }

    // 2. Decay visual flashes and pulses
    this.beatPulse *= Math.exp(-6 * dt);
    this.leftFlashAlpha *= Math.exp(-8 * dt);
    this.rightFlashAlpha *= Math.exp(-8 * dt);
    
    // Scale combo text back down
    if (this.comboText.scale.x > 1.0) {
      this.comboText.scale.set(Math.max(1.0, this.comboText.scale.x - 2 * dt));
    }

    // 3. Clear graphics context for redrawing
    this.tunnelGraphics.clear();
    this.laneGraphics.clear();
    this.targetGraphics.clear();
    this.notesGraphics.clear();
    this.particlesGraphics.clear();

    // 4. Update and Draw Particles
    this.particles = this.particles.filter(p => {
      p.life += dt;
      if (p.life >= p.maxLife) return false;
      
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      
      // Decelerate particles slightly
      p.vx *= Math.exp(-1.5 * dt);
      p.vy *= Math.exp(-1.5 * dt);

      p.alpha = 1 - (p.life / p.maxLife);
      
      this.particlesGraphics.circle(p.x, p.y, p.size).fill({ color: p.color, alpha: p.alpha });
      return true;
    });

    // 5. Update and Draw Floating Texts
    this.floatingTexts = this.floatingTexts.filter(t => {
      t.life += dt;
      if (t.life >= t.maxLife) {
        this.container.removeChild(t.element);
        t.element.destroy();
        return false;
      }
      
      // Drift upwards
      t.element.y += t.yVelocity * dt;
      
      // Fade out
      t.element.alpha = 1 - (t.life / t.maxLife);
      
      // Scale slightly
      const scale = 1.0 - 0.2 * (t.life / t.maxLife);
      t.element.scale.set(scale);
      return true;
    });

    // 6. Draw Neon Tunnel
    this.drawTunnel(dt);

    // 7. Draw Lanes
    this.drawLanes();

    // 8. Draw Target Hit Zones
    this.drawTargetZones();
  }

  private drawTunnel(dt: number): void {
    // Concentric octagons drawing with perspective lines
    // We animate tunnel rings moving forward
    const tunnelSpeed = 0.5; // rings speed
    
    // Draw perspective lines from center to outer screen edges
    const angles = [0, 45, 90, 135, 180, 225, 270, 315].map(deg => (deg * Math.PI) / 180);
    const maxRadius = Math.max(this.app.screen.width, this.app.screen.height) * 0.8;
    
    // Draw perspective guide lines
    angles.forEach(angle => {
      const xEnd = this.cx + Math.cos(angle) * maxRadius;
      const yEnd = this.cy + Math.sin(angle) * maxRadius;
      this.tunnelGraphics
        .moveTo(this.cx, this.cy)
        .lineTo(xEnd, yEnd)
        .stroke({ color: this.colorPurple, width: 1 + this.beatPulse * 2, alpha: 0.15 + this.beatPulse * 0.1 });
    });

    // Update and draw each ring
    for (let i = 0; i < this.tunnelRings.length; i++) {
      this.tunnelRings[i] += dt * tunnelSpeed;
      if (this.tunnelRings[i] > 1.0) {
        this.tunnelRings[i] = 0.01; // recycle to depth
      }

      const z = this.tunnelRings[i];
      // Perspective scale: curves outwards
      const radius = 30 + Math.pow(z, 2.5) * (maxRadius - 30);
      
      // Draw octagon ring
      this.tunnelGraphics.moveTo(
        this.cx + Math.cos(angles[0]) * radius,
        this.cy + Math.sin(angles[0]) * radius
      );
      
      for (let j = 1; j < angles.length; j++) {
        this.tunnelGraphics.lineTo(
          this.cx + Math.cos(angles[j]) * radius,
          this.cy + Math.sin(angles[j]) * radius
        );
      }
      this.tunnelGraphics.closePath();
      
      // Outer rings glow brighter, and pulse to beat
      const ringAlpha = z * (0.15 + this.beatPulse * 0.2);
      const ringWidth = (1 + z * 3) * (1 + this.beatPulse * 1.5);
      
      this.tunnelGraphics.stroke({
        color: this.colorPurple,
        width: ringWidth,
        alpha: ringAlpha
      });
    }
  }

  private drawLanes(): void {
    // Horizontal glowing tubes leading to the center
    const laneY = this.cy;
    const laneThickness = 4;

    // Draw Left Lane boundary lines
    this.laneGraphics
      .moveTo(this.cx - this.laneLength, laneY - 25)
      .lineTo(this.cx - 80, laneY - 25)
      .moveTo(this.cx - this.laneLength, laneY + 25)
      .lineTo(this.cx - 80, laneY + 25)
      .stroke({ color: this.colorCyan, width: laneThickness, alpha: 0.3 + this.beatPulse * 0.15 });

    // Draw Right Lane boundary lines
    this.laneGraphics
      .moveTo(this.cx + this.laneLength, laneY - 25)
      .lineTo(this.cx + 80, laneY - 25)
      .moveTo(this.cx + this.laneLength, laneY + 25)
      .lineTo(this.cx + 80, laneY + 25)
      .stroke({ color: this.colorMagenta, width: laneThickness, alpha: 0.3 + this.beatPulse * 0.15 });
  }

  private drawTargetZones(): void {
    const laneY = this.cy;
    const targetSize = 25; // radius equivalent height
    
    // Left target brackets (at x = cx - 80)
    const leftX = this.cx - 80;
    const leftPulseSize = targetSize + this.beatPulse * 5;
    
    // Base bracket
    this.targetGraphics
      .arc(leftX, laneY, leftPulseSize, Math.PI * 0.5, Math.PI * 1.5)
      .stroke({ color: this.colorCyan, width: 2 + this.beatPulse * 2, alpha: 0.6 + this.beatPulse * 0.3 });
      
    // Tap Flash overlay
    if (this.leftFlashAlpha > 0.01) {
      this.targetGraphics
        .arc(leftX, laneY, leftPulseSize, Math.PI * 0.5, Math.PI * 1.5)
        .stroke({ color: this.colorWhite, width: 6, alpha: this.leftFlashAlpha });
    }

    // Right target brackets (at x = cx + 80)
    const rightX = this.cx + 80;
    const rightPulseSize = targetSize + this.beatPulse * 5;
    
    // Base bracket
    this.targetGraphics
      .arc(rightX, laneY, rightPulseSize, Math.PI * 1.5, Math.PI * 0.5)
      .stroke({ color: this.colorMagenta, width: 2 + this.beatPulse * 2, alpha: 0.6 + this.beatPulse * 0.3 });

    // Tap Flash overlay
    if (this.rightFlashAlpha > 0.01) {
      this.targetGraphics
        .arc(rightX, laneY, rightPulseSize, Math.PI * 1.5, Math.PI * 0.5)
        .stroke({ color: this.colorWhite, width: 6, alpha: this.rightFlashAlpha });
    }
  }

  public renderNotes(notes: Note[], currentBeat: number): void {
    // Clear notes graphics
    this.notesGraphics.clear();

    const laneY = this.cy;
    const noteWidth = 32;
    const noteHeight = 18;
    const beatsVisible = 2.0; // how many beats ahead a note becomes visible

    for (const note of notes) {
      if (note.hitRating && note.hitRating !== 'MISS') continue; // don't draw hit notes
      
      // Calculate how close the note is to the target
      // note.beat is the target beat, currentBeat is the current time in beats
      const diffBeats = note.beat - currentBeat;

      // Only draw notes that are coming up, or recently missed notes that are flying off-screen
      if (diffBeats > beatsVisible || diffBeats < -0.3) continue;

      // Calculate progress (0.0 = spawned at lane start, 1.0 = at target zone)
      const progress = 1.0 - (diffBeats / beatsVisible);
      const isLeft = note.lane === 'left';
      
      // Note position calculation
      let x = 0;
      if (isLeft) {
        // Travels from cx - laneLength to cx - 80
        x = (this.cx - this.laneLength) + progress * (this.laneLength - 80);
      } else {
        // Travels from cx + laneLength to cx + 80
        x = (this.cx + this.laneLength) - progress * (this.laneLength - 80);
      }

      // Glow color and alpha
      const color = isLeft ? this.colorCyan : this.colorMagenta;
      let alpha = 1.0;
      
      // Fade-in when spawning at the outer edge
      if (progress < 0.15) {
        alpha = progress / 0.15;
      }
      
      // Fade-out if missed and flying past target
      if (diffBeats < 0) {
        alpha = Math.max(0, 1.0 + diffBeats * 3); // fades out quickly over 0.3 beats
      }

      // Draw the note capsule (capsule shape)
      const rx = x - noteWidth / 2;
      const ry = laneY - noteHeight / 2;

      this.notesGraphics
        .roundRect(rx, ry, noteWidth, noteHeight, noteHeight / 2)
        .fill({ color, alpha });

      // Inner white core for neon glow contrast
      const coreWidth = noteWidth - 8;
      const coreHeight = noteHeight - 8;
      const crx = x - coreWidth / 2;
      const cry = laneY - coreHeight / 2;

      this.notesGraphics
        .roundRect(crx, cry, coreWidth, coreHeight, coreHeight / 2)
        .fill({ color: this.colorWhite, alpha: alpha * 0.9 });
    }
  }

  // Draw dynamic progress bar at the bottom
  public renderProgressBar(progress: number): void {
    this.progressGraphics.clear();

    const barHeight = 4;
    const barWidth = this.app.screen.width * 0.6;
    const x = this.cx - barWidth / 2;
    const y = this.app.screen.height - 30;

    // Track Background
    this.progressGraphics
      .roundRect(x, y, barWidth, barHeight, barHeight / 2)
      .fill({ color: 0xffffff, alpha: 0.1 });

    // Active fill
    if (progress > 0) {
      this.progressGraphics
        .roundRect(x, y, barWidth * progress, barHeight, barHeight / 2)
        .fill({ color: this.colorPurple, alpha: 0.8 });
    }
  }

  public shutdown(): void {
    if (this.app) {
      this.app.destroy(true, { children: true, texture: true });
    }
  }
}
