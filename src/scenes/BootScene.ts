import Phaser from 'phaser';
import { PortalSDK } from '../systems/PortalSDK';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  public async create(): Promise<void> {
    this.generateProceduralTextures();
    await PortalSDK.init();
    this.scene.start('MenuScene');
  }

  private generateProceduralTextures(): void {
    const g = this.make.graphics({ x: 0, y: 0 }, false);

    // 1. Soft radial glow (128x128) for tintable additive blooms
    g.clear();
    const glowCenter = 64;
    for (let i = 16; i >= 1; i--) {
      const r = (i / 16) * 62;
      const alpha = Math.pow(1 - (i - 1) / 16, 2.2) * 0.45;
      g.fillStyle(0xffffff, alpha);
      g.fillCircle(glowCenter, glowCenter, r);
    }
    g.generateTexture('tex_glow_soft', 128, 128);

    // 2. Crisp 4-point spark (16x16)
    g.clear();
    g.fillStyle(0xffffff, 1);
    g.beginPath();
    g.moveTo(8, 0);
    g.lineTo(10, 6);
    g.lineTo(16, 8);
    g.lineTo(10, 10);
    g.lineTo(8, 16);
    g.lineTo(6, 10);
    g.lineTo(0, 8);
    g.lineTo(6, 6);
    g.closePath();
    g.fillPath();
    g.generateTexture('tex_spark', 16, 16);

    // 3. Cyber Cyan core (64x64)
    g.clear();
    g.lineStyle(3, 0x00f5d4, 0.95);
    g.strokeCircle(32, 32, 22);
    g.lineStyle(2, 0x3a86ff, 0.85);
    g.strokeCircle(32, 32, 14);
    g.fillStyle(0x00f5d4, 0.3);
    g.fillCircle(32, 32, 18);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(32, 32, 7);
    g.lineStyle(3, 0xffffff, 0.9);
    g.beginPath();
    g.arc(32, 32, 26, -0.5, 0.5, false);
    g.strokePath();
    g.beginPath();
    g.arc(32, 32, 26, Math.PI - 0.5, Math.PI + 0.5, false);
    g.strokePath();
    g.generateTexture('tex_core_cyber', 64, 64);

    // 4. Solar Flare core (64x64)
    g.clear();
    g.fillStyle(0xff9f1c, 0.32);
    g.fillCircle(32, 32, 22);
    g.lineStyle(2.5, 0xff9f1c, 0.95);
    g.beginPath();
    const solarPoints = 16;
    for (let i = 0; i <= solarPoints; i++) {
      const a = (i / solarPoints) * Math.PI * 2;
      const rad = i % 2 === 0 ? 27 : 15;
      const px = 32 + Math.cos(a) * rad;
      const py = 32 + Math.sin(a) * rad;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.strokePath();
    g.fillStyle(0xffd166, 0.85);
    g.fillCircle(32, 32, 11);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(32, 32, 6);
    g.generateTexture('tex_core_solar', 64, 64);

    // 5. Void Sawblade core (64x64)
    g.clear();
    g.fillStyle(0x7209b7, 0.45);
    g.fillCircle(32, 32, 18);
    g.lineStyle(2.5, 0xc77dff, 0.95);
    g.beginPath();
    const teeth = 8;
    for (let i = 0; i < teeth; i++) {
      const base = (i / teeth) * Math.PI * 2;
      const tip = base + 0.25;
      const innerX = 32 + Math.cos(base) * 16;
      const innerY = 32 + Math.sin(base) * 16;
      const tipX = 32 + Math.cos(tip) * 28;
      const tipY = 32 + Math.sin(tip) * 28;
      const nextAngle = ((i + 1) / teeth) * Math.PI * 2;
      const nextX = 32 + Math.cos(nextAngle) * 16;
      const nextY = 32 + Math.sin(nextAngle) * 16;
      if (i === 0) g.moveTo(innerX, innerY);
      g.lineTo(tipX, tipY);
      g.lineTo(nextX, nextY);
    }
    g.closePath();
    g.strokePath();
    g.lineStyle(2.5, 0xf72585, 0.95);
    g.strokeCircle(32, 32, 11);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(32, 32, 5);
    g.generateTexture('tex_core_void', 64, 64);

    // 6. Overdrive Gold core (64x64)
    g.clear();
    g.fillStyle(0xffd166, 0.35);
    g.fillCircle(32, 32, 24);
    g.lineStyle(3, 0xffd166, 1);
    g.strokeCircle(32, 32, 24);
    g.lineStyle(2, 0xffffff, 0.9);
    g.beginPath();
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = i % 2 === 0 ? 27 : 13;
      const px = 32 + Math.cos(a) * r;
      const py = 32 + Math.sin(a) * r;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.strokePath();
    g.fillStyle(0xffffff, 1);
    g.fillCircle(32, 32, 8);
    g.generateTexture('tex_core_gold', 64, 64);

    // 7. Drifter Node hexagon (56x56)
    g.clear();
    this.drawRegularPolygon(g, 28, 28, 21, 6, 0xff4d6d, 0x3b0a22, 3);
    this.drawRegularPolygon(g, 28, 28, 10, 6, 0xff8fa3, 0xff4d6d, 1.5);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(28, 28, 3.5);
    g.generateTexture('tex_drifter', 56, 56);

    // 8. Splitter Orb (56x56)
    g.clear();
    g.fillStyle(0x0b3b24, 0.9);
    g.fillCircle(28, 28, 21);
    g.lineStyle(3, 0x38ef7d, 1);
    g.strokeCircle(28, 28, 21);
    g.lineStyle(2, 0xb7f7d4, 0.9);
    g.beginPath();
    g.moveTo(11, 28);
    g.lineTo(45, 28);
    g.strokePath();
    g.fillStyle(0x70e000, 0.85);
    g.fillCircle(28, 21, 4.5);
    g.fillCircle(28, 35, 4.5);
    g.generateTexture('tex_splitter', 56, 56);

    // 9. Mini Splitter Orb (32x32)
    g.clear();
    g.fillStyle(0x16421d, 0.9);
    g.fillCircle(16, 16, 11);
    g.lineStyle(2.5, 0x9ef01a, 1);
    g.strokeCircle(16, 16, 11);
    g.fillStyle(0xffffff, 0.95);
    g.fillCircle(16, 16, 4);
    g.generateTexture('tex_miniorb', 32, 32);

    // 10. Shockwave ring (128x128)
    g.clear();
    g.lineStyle(6, 0xffffff, 0.25);
    g.strokeCircle(64, 64, 54);
    g.lineStyle(3, 0xffffff, 0.95);
    g.strokeCircle(64, 64, 54);
    g.generateTexture('tex_ring', 128, 128);

    // 11. Shield hexagon icon (28x28)
    g.clear();
    this.drawRegularPolygon(g, 14, 14, 11, 6, 0xffffff, 0xffffff, 2);
    g.generateTexture('tex_shield', 28, 28);

    // 12. EMP bolt icon (36x36)
    g.clear();
    this.drawRegularPolygon(g, 18, 18, 15, 6, 0x00f5d4, 0x0d1b38, 2);
    g.fillStyle(0xffd166, 1);
    g.beginPath();
    g.moveTo(20, 7);
    g.lineTo(12, 19);
    g.lineTo(18, 19);
    g.lineTo(15, 29);
    g.lineTo(25, 16);
    g.lineTo(19, 16);
    g.closePath();
    g.fillPath();
    g.generateTexture('tex_emp_icon', 36, 36);

    // 13. Dasher spearhead drone (56x56, points right at angle 0)
    g.clear();
    g.fillStyle(0x4a1208, 0.92);
    g.lineStyle(3, 0xff5400, 1);
    g.beginPath();
    g.moveTo(50, 28);
    g.lineTo(14, 9);
    g.lineTo(22, 28);
    g.lineTo(14, 47);
    g.closePath();
    g.fillPath();
    g.strokePath();
    g.fillStyle(0xffbd00, 0.95);
    g.beginPath();
    g.moveTo(39, 28);
    g.lineTo(22, 20);
    g.lineTo(25, 28);
    g.lineTo(22, 36);
    g.closePath();
    g.fillPath();
    g.fillStyle(0xffffff, 1);
    g.fillCircle(31, 28, 3);
    g.generateTexture('tex_dasher', 56, 56);

    // 14. Pulse Bomb orb (56x56, cyan/gold unstable energy sphere)
    g.clear();
    g.fillStyle(0x0b2a3b, 0.92);
    g.fillCircle(28, 28, 20);
    g.lineStyle(3, 0x00f5d4, 1);
    g.strokeCircle(28, 28, 20);
    g.lineStyle(2.5, 0xffd166, 0.95);
    g.strokeCircle(28, 28, 12);
    g.lineStyle(2.5, 0xffffff, 0.9);
    g.beginPath();
    g.moveTo(28, 5);
    g.lineTo(28, 14);
    g.moveTo(28, 42);
    g.lineTo(28, 51);
    g.moveTo(5, 28);
    g.lineTo(14, 28);
    g.moveTo(42, 28);
    g.lineTo(51, 28);
    g.strokePath();
    g.fillStyle(0xffd166, 1);
    g.fillCircle(28, 28, 6);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(28, 28, 2.8);
    g.generateTexture('tex_pulsebomb', 56, 56);

    // 15. Linked Twin armored node (48x48)
    g.clear();
    this.drawRegularPolygon(g, 24, 24, 18, 6, 0xff0054, 0x2b0818, 3);
    g.lineStyle(2, 0xff8fa3, 0.9);
    g.strokeCircle(24, 24, 10);
    g.fillStyle(0xff0054, 0.9);
    g.fillCircle(24, 24, 5);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(24, 24, 2.2);
    g.generateTexture('tex_twin', 48, 48);

    // 16. Thief Gremlin (42x42 sneaky lime-gold triangle)
    g.clear();
    this.drawRegularPolygon(g, 21, 21, 16, 3, 0xbef264, 0x1e3a12, 3);
    g.lineStyle(2, 0xffd166, 0.9);
    g.strokeCircle(21, 22, 6);
    g.generateTexture('tex_thief', 42, 42);

    // 17. Show-Off Bully (64x64 chunky violet-magenta hexagon)
    g.clear();
    this.drawRegularPolygon(g, 32, 32, 24, 6, 0xf72585, 0x2a0836, 4);
    this.drawRegularPolygon(g, 32, 32, 15, 6, 0xc77dff, 0x480ca8, 2);
    g.generateTexture('tex_showoff', 64, 64);

    // 18. Hype-Man Balloon (56x56 party neon sphere)
    g.clear();
    g.fillStyle(0x3b0d38, 0.88);
    g.fillCircle(28, 28, 20);
    g.lineStyle(3.5, 0xff70a6, 1);
    g.strokeCircle(28, 28, 20);
    g.lineStyle(2, 0x70d6ff, 0.85);
    g.beginPath();
    g.arc(28, 28, 14, -2.3, -0.9, false);
    g.strokePath();
    g.generateTexture('tex_hypeman', 56, 56);

    // 19. Gold "Chonk" Piñata Blob (88x88 oversized golden jelly orb)
    g.clear();
    g.fillStyle(0xffd166, 0.25);
    g.fillCircle(44, 44, 38);
    g.fillStyle(0x4a2c04, 0.92);
    g.fillCircle(44, 44, 32);
    g.lineStyle(4, 0xffd166, 1);
    g.strokeCircle(44, 44, 32);
    g.lineStyle(2.5, 0xffffff, 0.8);
    g.beginPath();
    g.arc(44, 44, 24, -2.5, -1.2, false);
    g.strokePath();
    g.generateTexture('tex_chonk', 88, 88);

    // 20. Pacifist Hazard "Mine" Orb (52x52 glowing spiked mine)
    g.clear();
    g.fillStyle(0xff0054, 0.22);
    g.fillCircle(26, 26, 23);
    g.lineStyle(2.5, 0xffbe0b, 0.95);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.beginPath();
      g.moveTo(26 + Math.cos(a) * 14, 26 + Math.sin(a) * 14);
      g.lineTo(26 + Math.cos(a) * 23, 26 + Math.sin(a) * 23);
      g.strokePath();
    }
    g.fillStyle(0x3a0618, 0.96);
    g.fillCircle(26, 26, 15);
    g.lineStyle(3, 0xff0054, 1);
    g.strokeCircle(26, 26, 15);
    g.fillStyle(0xffbe0b, 1);
    g.fillCircle(26, 26, 6);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(26, 26, 2.5);
    g.generateTexture('tex_mine', 52, 52);

    g.destroy();
  }

  private drawRegularPolygon(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    radius: number,
    sides: number,
    strokeColor: number,
    fillColor: number,
    lineWidth: number
  ): void {
    g.fillStyle(fillColor, 0.9);
    g.lineStyle(lineWidth, strokeColor, 1);
    g.beginPath();
    for (let i = 0; i <= sides; i++) {
      const angle = (i / sides) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(angle) * radius;
      const py = cy + Math.sin(angle) * radius;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fillPath();
    g.strokePath();
  }
}

