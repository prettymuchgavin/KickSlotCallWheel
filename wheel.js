class Wheel {
    constructor(canvasId) {
        this.canvas = typeof canvasId === 'string' ? document.getElementById(canvasId) : canvasId;
        this.ctx = this.canvas.getContext('2d');

        // Configuration
        this.segments = [];
        this.angle = 0; // Current rotation angle
        this.isSpinning = false;
        this.size = 600; // Match CSS
        this.centerX = this.size / 2;
        this.centerY = this.size / 2;
        this.radius = 264; // Adjusted to leave room for outer LED chaser rim

        // High DPI fix
        const dpr = window.devicePixelRatio || 1;
        this.canvas.width = this.size * dpr;
        this.canvas.height = this.size * dpr;
        this.ctx.scale(dpr, dpr);

        this.onFinished = null;
        
        // Spin animation states
        this.spinStartTime = null;
        this.spinDuration = 4500; // 4.5 seconds spin
        this.startAngle = 0;
        this.targetAngle = 0;
        this.winner = null;

        // Custom Hub Logo Image & Skin Theme
        this.hubLogoImg = null;
        this.skin = 'classic';

        // Pointer element binding & celebration state
        this.pointerEl = null;
        this.containerEl = null;
        this.isWinnerCelebration = false;
        this.celebrationTimer = null;
    }

    bindPointer(pointerEl) {
        this.pointerEl = pointerEl;
    }

    bindContainer(containerEl) {
        this.containerEl = containerEl;
    }

    setSkin(skinName) {
        this.skin = skinName || 'classic';
        if (!this.isSpinning) {
            this.draw();
        }
    }

    setHubLogo(url) {
        if (!url) {
            this.hubLogoImg = null;
            this.draw();
            return;
        }
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            this.hubLogoImg = img;
            this.draw();
        };
        img.onerror = () => {
            this.hubLogoImg = null;
        };
        img.src = url;
    }

    updateSegments(newSegments) {
        this.segments = newSegments;
        this.computeSegmentAngles();
        if (!this.isSpinning) {
            this.draw();
        }
    }

    computeSegmentAngles() {
        if (this.segments.length === 0) return;
        const totalWeight = this.segments.reduce((sum, s) => sum + (s.weight || 1), 0);
        let currentAngle = 0;

        this.segments.forEach(s => {
            const weight = s.weight || 1;
            s._arcSize = (2 * Math.PI) * (weight / totalWeight);
            s._startAngle = currentAngle;
            s._endAngle = currentAngle + s._arcSize;
            currentAngle = s._endAngle;
        });
    }

    clear() {
        this.segments = [];
        this.draw();
    }

    spin(callback, forcedWinnerIndex = null, forcedDuration = null) {
        if (this.segments.length === 0) return;
        this.isSpinning = true;
        this.onFinished = callback;
        this.spinStartTime = null;
        this.lastPegIndex = -1;

        this.computeSegmentAngles();

        // 1. Select the winner index (mathematically weighted according to slice weights)
        let winnerIndex;
        if (forcedWinnerIndex !== null) {
            winnerIndex = forcedWinnerIndex;
        } else {
            const totalWeight = this.segments.reduce((sum, s) => sum + Math.max(s.weight || 1, 1), 0);
            let rand = Math.random() * totalWeight;
            winnerIndex = 0;
            for (let i = 0; i < this.segments.length; i++) {
                const w = Math.max(this.segments[i].weight || 1, 1);
                if (rand < w) {
                    winnerIndex = i;
                    break;
                }
                rand -= w;
            }
        }
        this.winner = this.segments[winnerIndex];
        
        // 2. Calculate target pointer angle relative to the canvas
        const winnerSeg = this.winner;
        const offsetPercent = 0.2 + Math.random() * 0.6; // keep clear of dividing lines
        const targetPointerAngle = winnerSeg._startAngle + (offsetPercent * winnerSeg._arcSize);

        // 3. Convert target pointer angle to canvas rotation angle
        // The pointer is visually at 12 o'clock (-Math.PI / 2)
        const baseTargetAngle = -Math.PI / 2 - targetPointerAngle;
        
        // 4. Spin several times before stopping
        this.startAngle = this.angle;
        const extraSpins = 5 + Math.floor(Math.random() * 3); // 5 to 7 full spins
        
        this.targetAngle = baseTargetAngle;
        while (this.targetAngle < this.startAngle + extraSpins * 2 * Math.PI) {
            this.targetAngle += 2 * Math.PI;
        }

        // Spin duration (4.2s to 5.0s)
        this.spinDuration = forcedDuration !== null ? forcedDuration : (4200 + Math.random() * 800);

        return { winnerIndex, duration: this.spinDuration };
    }

    draw() {
        this.ctx.clearRect(0, 0, this.size, this.size);

        if (this.isSpinning) {
            if (!this.spinStartTime) {
                this.spinStartTime = performance.now();
            }
            const elapsed = performance.now() - this.spinStartTime;
            const progress = Math.min(elapsed / this.spinDuration, 1);

            // Easing function (easeOutQuint)
            const easeOutQuint = 1 - Math.pow(1 - progress, 5);
            this.angle = this.startAngle + (this.targetAngle - this.startAngle) * easeOutQuint;

            // Tick sound tracking
            this.checkPegTick();

            if (progress === 1) {
                this.isSpinning = false;
                this.determineWinner();
            }
        }

        // Draw empty wheel placeholder if no segments exist
        if (this.segments.length === 0) {
            this.drawPlaceholder();
            return;
        }

        this.ctx.save();
        this.ctx.translate(this.centerX, this.centerY);
        this.ctx.rotate(this.angle);

        // Adjust font sizes based on segment count
        let fontSize = 24;
        let subFontSize = 16;
        if (this.segments.length > 20) {
            fontSize = 11;
            subFontSize = 7;
        } else if (this.segments.length > 12) {
            fontSize = 14;
            subFontSize = 9;
        } else if (this.segments.length > 6) {
            fontSize = 18;
            subFontSize = 12;
        }

        const skinName = this.skin || 'classic';

        this.segments.forEach((segment, idx) => {
            const startAngle = segment._startAngle;
            const endAngle = segment._endAngle;
            const arcSize = segment._arcSize;

            // Draw slice
            this.ctx.beginPath();
            this.ctx.moveTo(0, 0);
            this.ctx.arc(0, 0, this.radius, startAngle, endAngle);
            this.ctx.closePath();

            this.ctx.fillStyle = segment.color || '#333';
            this.ctx.fill();

            // Slice Depth Gradient Overlay (Metallic Sheen & Bevel)
            const sliceGrad = this.ctx.createRadialGradient(0, 0, 20, 0, 0, this.radius);
            sliceGrad.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
            sliceGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.08)');
            sliceGrad.addColorStop(0.92, 'rgba(0, 0, 0, 0.12)');
            sliceGrad.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
            this.ctx.fillStyle = sliceGrad;
            this.ctx.fill();
            
            // Skin Specific Slice Borders
            this.ctx.save();
            if (skinName === 'csgo') {
                const rarities = ['#4b69ff', '#8847ff', '#d32ce6', '#eb4b4b', '#ffd700'];
                this.ctx.strokeStyle = rarities[idx % rarities.length];
                this.ctx.lineWidth = 3.5;
            } else if (skinName === 'slot') {
                this.ctx.strokeStyle = '#FFBE0B';
                this.ctx.lineWidth = 3;
            } else if (skinName === 'arcade') {
                this.ctx.strokeStyle = '#00F0FF';
                this.ctx.lineWidth = 3.5;
            } else if (skinName === 'gold') {
                this.ctx.strokeStyle = '#FFD700';
                this.ctx.lineWidth = 3;
            } else {
                this.ctx.strokeStyle = '#0b0e11';
                this.ctx.lineWidth = 3;
            }
            this.ctx.stroke();
            this.ctx.restore();

            // Draw text
            this.ctx.save();
            this.ctx.rotate(startAngle + arcSize / 2);
            this.ctx.textAlign = 'right';
            this.ctx.textBaseline = 'middle';

            // Truncate text dynamically if it's too long
            const maxChar = this.segments.length > 15 ? 10 : (this.segments.length > 8 ? 14 : 20);
            const displayName = segment.username.length > maxChar 
                ? segment.username.substring(0, maxChar - 2) + '..' 
                : segment.username;
            const displaySlot = segment.slot_name.length > maxChar 
                ? segment.slot_name.substring(0, maxChar - 2) + '..' 
                : segment.slot_name;

            const weightLabel = (segment.weight && segment.weight > 1) ? ` (${segment.weight}x)` : '';
            const fontFam = skinName === 'arcade' ? 'Courier New, monospace' : 'Inter, sans-serif';

            // Draw Username
            this.ctx.fillStyle = '#fff';
            this.ctx.font = `bold ${fontSize}px ${fontFam}`;
            this.ctx.fillText(displayName + weightLabel, this.radius - 48, -fontSize / 2);

            // Draw Slot name
            this.ctx.font = `${subFontSize}px ${fontFam}`;
            this.ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
            this.ctx.fillText(displaySlot, this.radius - 48, subFontSize / 2 + 2);

            // Draw skin decorative outer peg dot
            const dotRadius = this.segments.length > 20 ? 1.5 : (this.segments.length > 12 ? 2.5 : 4);
            this.ctx.beginPath();
            this.ctx.arc(this.radius - 18, 0, dotRadius, 0, Math.PI * 2);
            if (skinName === 'csgo') {
                this.ctx.fillStyle = '#FFD700';
            } else if (skinName === 'slot') {
                this.ctx.fillStyle = '#FF003C';
            } else if (skinName === 'arcade') {
                this.ctx.fillStyle = '#FF00D6';
            } else if (skinName === 'gold') {
                this.ctx.fillStyle = '#FFD700';
            } else {
                this.ctx.fillStyle = '#53FC18';
            }
            this.ctx.fill();

            this.ctx.restore();
        });

        this.ctx.restore();

        // Arcade Glass Reflection Sheen (Top Hemisphere)
        this.drawGlassGloss();

        // Outer Running Rim LED Bulbs
        this.drawOuterRimLeds();

        // Draw Canvas Center Logo if loaded
        if (this.hubLogoImg) {
            this.drawCenterLogo();
        }
    }

    drawGlassGloss() {
        this.ctx.save();
        this.ctx.translate(this.centerX, this.centerY);
        this.ctx.beginPath();
        this.ctx.ellipse(0, -this.radius * 0.38, this.radius * 0.88, this.radius * 0.48, 0, 0, Math.PI * 2);
        const glassGrad = this.ctx.createLinearGradient(0, -this.radius * 0.85, 0, 0);
        glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
        glassGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.04)');
        glassGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        this.ctx.fillStyle = glassGrad;
        this.ctx.fill();
        this.ctx.restore();
    }

    getLedColors() {
        const skinName = this.skin || 'classic';
        if (skinName === 'csgo') {
            return { primary: '#FFD700', secondary: '#FFA500', glow: 'rgba(255, 215, 0, 0.85)' };
        } else if (skinName === 'slot') {
            return { primary: '#FFBE0B', secondary: '#FF003C', glow: 'rgba(255, 190, 11, 0.95)' };
        } else if (skinName === 'arcade') {
            return { primary: '#00F0FF', secondary: '#FF00D6', glow: 'rgba(0, 240, 255, 0.95)' };
        } else if (skinName === 'gold') {
            return { primary: '#FFD700', secondary: '#FFF8E7', glow: 'rgba(255, 215, 0, 0.95)' };
        } else {
            // Classic Kick Neon
            return { primary: '#53FC18', secondary: '#FFFFFF', glow: 'rgba(83, 252, 24, 0.95)' };
        }
    }

    drawOuterRimLeds() {
        const numLeds = 28;
        const rimRadius = this.radius + 18;
        const now = performance.now();
        const colors = this.getLedColors();

        this.ctx.save();
        this.ctx.translate(this.centerX, this.centerY);

        // 1. Draw outer dark metallic housing ring
        this.ctx.beginPath();
        this.ctx.arc(0, 0, this.radius + 28, 0, Math.PI * 2);
        this.ctx.arc(0, 0, this.radius + 1, 0, Math.PI * 2, true);
        this.ctx.fillStyle = '#0d1013';
        this.ctx.fill();

        // Metallic inner & outer ring borders
        this.ctx.beginPath();
        this.ctx.arc(0, 0, this.radius + 28, 0, Math.PI * 2);
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        this.ctx.lineWidth = 1.5;
        this.ctx.stroke();

        this.ctx.beginPath();
        this.ctx.arc(0, 0, this.radius + 2, 0, Math.PI * 2);
        this.ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
        this.ctx.lineWidth = 2;
        this.ctx.stroke();

        // 2. Chaser speed calculation
        let chaserHead = 0;
        if (this.isSpinning) {
            chaserHead = (now / 55) % numLeds;
        } else if (this.isWinnerCelebration) {
            chaserHead = (now / 40) % numLeds;
        } else {
            chaserHead = (now / 350) % numLeds;
        }

        const isWinnerFlash = this.isWinnerCelebration && (Math.floor(now / 130) % 2 === 0);

        for (let i = 0; i < numLeds; i++) {
            const angle = (i / numLeds) * Math.PI * 2;
            const x = Math.cos(angle) * rimRadius;
            const y = Math.sin(angle) * rimRadius;

            // Sockets
            this.ctx.beginPath();
            this.ctx.arc(x, y, 6.5, 0, Math.PI * 2);
            this.ctx.fillStyle = '#060809';
            this.ctx.fill();
            this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
            this.ctx.lineWidth = 1;
            this.ctx.stroke();

            // Bulb state
            let isLit = false;
            let bulbColor = colors.primary;

            if (this.isWinnerCelebration) {
                isLit = (i % 2 === 0) ? isWinnerFlash : !isWinnerFlash;
                bulbColor = (i % 2 === 0) ? colors.primary : colors.secondary;
            } else if (this.isSpinning) {
                const dist = Math.min(Math.abs(i - chaserHead), numLeds - Math.abs(i - chaserHead));
                isLit = dist < 3.2;
                bulbColor = (i % 2 === 0) ? colors.primary : colors.secondary;
            } else {
                const dist = Math.min(Math.abs(i - chaserHead), numLeds - Math.abs(i - chaserHead));
                isLit = dist < 2.5;
                bulbColor = (i % 2 === 0) ? colors.primary : colors.secondary;
            }

            // Draw Bulb
            this.ctx.beginPath();
            this.ctx.arc(x, y, 4.2, 0, Math.PI * 2);
            if (isLit) {
                this.ctx.fillStyle = bulbColor;
                this.ctx.shadowColor = colors.glow;
                this.ctx.shadowBlur = 12;
                this.ctx.fill();
                this.ctx.shadowBlur = 0;
            } else {
                this.ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
                this.ctx.fill();
            }
        }

        this.ctx.restore();
    }

    checkPegTick() {
        if (typeof soundManager === 'undefined' || !this.segments.length) return;
        
        // Pointer is at 12 o'clock (-Math.PI / 2)
        // Normalize pointer angle relative to current canvas rotation
        const pointerNormalized = ((-Math.PI / 2 - this.angle) % (2 * Math.PI) + (2 * Math.PI)) % (2 * Math.PI);
        
        // Find which segment boundary index we are at
        let currentSegIdx = 0;
        for (let i = 0; i < this.segments.length; i++) {
            const s = this.segments[i];
            if (pointerNormalized >= s._startAngle && pointerNormalized < s._endAngle) {
                currentSegIdx = i;
                break;
            }
        }

        if (this.lastPegIndex !== currentSegIdx) {
            this.lastPegIndex = currentSegIdx;
            soundManager.playTick();

            // Trigger mechanical bouncing flapper
            if (this.pointerEl) {
                this.pointerEl.classList.remove('tick-flap');
                void this.pointerEl.offsetWidth; // trigger reflow
                this.pointerEl.classList.add('tick-flap');
            }
        }
    }

    drawCenterLogo() {
        if (!this.hubLogoImg) return;
        const logoSize = 80;
        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.arc(this.centerX, this.centerY, logoSize / 2, 0, Math.PI * 2);
        this.ctx.clip();
        this.ctx.drawImage(this.hubLogoImg, this.centerX - logoSize / 2, this.centerY - logoSize / 2, logoSize, logoSize);
        this.ctx.restore();
    }

    drawPlaceholder() {
        // Draw the outer glow/ring
        this.ctx.beginPath();
        this.ctx.arc(this.centerX, this.centerY, this.radius, 0, Math.PI * 2);
        this.ctx.fillStyle = '#14171a';
        this.ctx.fill();
        this.ctx.strokeStyle = 'rgba(83, 252, 24, 0.25)'; // Dim neon green
        this.ctx.lineWidth = 6;
        this.ctx.stroke();

        // Decorative inner dashed ring
        this.ctx.beginPath();
        this.ctx.arc(this.centerX, this.centerY, this.radius - 35, 0, Math.PI * 2);
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
        this.ctx.lineWidth = 2;
        this.ctx.setLineDash([6, 12]);
        this.ctx.stroke();
        this.ctx.setLineDash([]); // Reset line dash

        // Instruction Text (placed in empty halves to avoid central SPIN button)
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';

        // Upper Text
        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
        this.ctx.font = '600 16px Inter';
        this.ctx.fillText("WAITING FOR ENTRIES", this.centerX, this.centerY - 95);

        // Lower Text
        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
        this.ctx.font = '14px Inter';
        this.ctx.fillText("Send commands in chat to join", this.centerX, this.centerY + 95);

        if (this.hubLogoImg) {
            this.drawCenterLogo();
        }

        // Draw outer LED chaser bulbs even in placeholder state
        this.drawOuterRimLeds();
    }

    determineWinner() {
        this.isWinnerCelebration = true;
        if (this.celebrationTimer) clearTimeout(this.celebrationTimer);
        this.celebrationTimer = setTimeout(() => {
            this.isWinnerCelebration = false;
        }, 8000);

        if (typeof soundManager !== 'undefined') {
            soundManager.playVictory();
        }
        if (this.onFinished && this.winner) {
            this.onFinished(this.winner);
        }
    }
}
