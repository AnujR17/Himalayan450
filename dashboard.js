/**
 * Motorcycle Dashboard - Integrated JavaScript
 * Combines React prototype visual layout with bike simulation, audio, and controls
 */

// === CONFIGURATION ===
const CONFIG = {
    // Engine specs
    IDLE_RPM: 1000,
    REDLINE_RPM: 8500,
    MAX_RPM: 9500,
    IDLE_JITTER: 50,
    
    // Performance
    ACCELERATION_0_TO_100: 6.35,
    MAX_SPEED: 150,
    MAX_POWER_RPM: 8000,
    
    // Gear ratios
    GEAR_RATIOS: {
        0: { min: 0, max: 0, shiftRPM: 0, optimalShift: 0 },
        1: { min: 0, max: 28, shiftRPM: 5500, optimalShift: 22 },
        2: { min: 0, max: 48, shiftRPM: 6200, optimalShift: 40 },
        3: { min: 0, max: 75, shiftRPM: 7000, optimalShift: 68 },
        4: { min: 0, max: 110, shiftRPM: 7800, optimalShift: 95 },
        5: { min: 0, max: 180, shiftRPM: 8500, optimalShift: 160 },
    },
    
    // Physics tuning
    BASE_ACCELERATION: 18.0,
    DRAG_COEFFICIENT: 0.0005,
    ENGINE_BRAKING: 2.8,
    ROLLING_RESISTANCE: 0.002,
    
    // Shift behavior
    UPSHIFT_RPM_DROP: 0.22,
    DOWNSHIFT_RPM_SPIKE: 0.25,
    SHIFT_TIME: 0.2,
    
    // RPM-Speed relationship per gear
    GEAR_RPM_AT_MAX_SPEED: {
        1: 5500,
        2: 6200,
        3: 7000,
        4: 7800,
        5: 8500,
    },
    
    // Torque curve
    getTorqueMultiplier(rpm) {
        if (rpm < 2000) return 0.3 + (rpm / 2000) * 0.2;
        if (rpm < 4000) return 0.5 + ((rpm - 2000) / 2000) * 0.35;
        if (rpm < 7000) return 0.85 + ((rpm - 4000) / 3000) * 0.15;
        if (rpm < 8000) return 1.0;
        return 1.0 - ((rpm - 8000) / 1500) * 0.3;
    },
    
    // Smoothing
    RPM_SMOOTHING: 0.15,
    SPEED_SMOOTHING: 0.18,
    NEEDLE_EASING: 0.18,
    NEEDLE_DAMPING: 0.88,
};

const rideModes = {
    ECO: { throttleResponse: 0.7, powerMultiplier: 0.75 },
    PERFORMANCE: { throttleResponse: 1.0, powerMultiplier: 1.0 }
};

// === BIKE SIMULATION CLASS ===
class BikeSim {
    constructor() {
        this.rpm = 0;
        this.targetRPM = CONFIG.IDLE_RPM;
        this.speedKph = 0;
        this.targetSpeedKph = 0;
        this.displaySpeed = 0;
        this.gear = 0;
        this.throttle = 0;
        this.braking = false;
        this.ignition = false;
        this.riderMode = 'PERFORMANCE';
        
        this.idleJitterPhase = 0;
        this.lastShiftTime = 0;
        this.isShifting = false;
        
        this.odo = 0;
        this.tripA = 0;
        this.fuel = 100;
        this.avgSpeed = 0;
        this.speedHistory = [];
    }
    
    step(dt) {
        if (!this.ignition) {
            this.rpm = 0;
            this.speedKph = 0;
            this.targetSpeedKph = 0;
            this.targetRPM = 0;
            return;
        }
        
        const mode = rideModes[this.riderMode];
        const currentTime = performance.now() / 1000;
        
        // === NEUTRAL LOGIC ===
        if (this.gear === 0) {
            this.idleJitterPhase += dt * 2;
            const jitter = Math.sin(this.idleJitterPhase) * CONFIG.IDLE_JITTER;
            this.targetRPM = CONFIG.IDLE_RPM + jitter;
            
            let deceleration = CONFIG.ROLLING_RESISTANCE * 100 + CONFIG.DRAG_COEFFICIENT * this.speedKph * this.speedKph;
            
            if (this.braking) {
                deceleration += 15.0 * 3.6;
            }
            
            this.speedKph = Math.max(0, this.speedKph - deceleration * dt);
            this.targetSpeedKph = this.speedKph;
            
            this.rpm += (this.targetRPM - this.rpm) * CONFIG.RPM_SMOOTHING;
            
            const displaySpeedSmoothing = 0.1;
            this.displaySpeed += (this.speedKph - this.displaySpeed) * displaySpeedSmoothing;
            
            return;
        }
        
        // === GEAR SHIFTING LOGIC ===
        const shiftAge = currentTime - this.lastShiftTime;
        this.isShifting = shiftAge < CONFIG.SHIFT_TIME;
        
        // === IN-GEAR PHYSICS ===
        const gearData = CONFIG.GEAR_RATIOS[this.gear];
        const maxSpeedThisGear = gearData.max;
        const effectiveThrottle = this.throttle * mode.throttleResponse;
        
        const speedRatio = this.speedKph / maxSpeedThisGear;
        const gearShiftRPM = CONFIG.GEAR_RPM_AT_MAX_SPEED[this.gear] || CONFIG.REDLINE_RPM;
        const calculatedRPM = CONFIG.IDLE_RPM + (speedRatio * (gearShiftRPM - CONFIG.IDLE_RPM));
        
        if (effectiveThrottle > 0.05) {
            this.targetRPM = Math.max(calculatedRPM, CONFIG.IDLE_RPM + effectiveThrottle * (gearShiftRPM - CONFIG.IDLE_RPM) * 0.3);
        } else {
            this.targetRPM = calculatedRPM;
        }
        
        this.targetRPM = Math.max(CONFIG.IDLE_RPM, Math.min(CONFIG.MAX_RPM, this.targetRPM));
        
        // === ACCELERATION PHYSICS ===
        if (effectiveThrottle > 0.05 && !this.isShifting) {
            const torqueMult = CONFIG.getTorqueMultiplier(this.rpm);
            const speedFactor = Math.max(0.6, 1 - Math.pow(this.speedKph / maxSpeedThisGear, 1.0));
            
            const baseAccel = CONFIG.BASE_ACCELERATION;
            const powerAccel = baseAccel * effectiveThrottle * torqueMult * speedFactor * mode.powerMultiplier;
            
            this.targetSpeedKph += powerAccel * dt * 3.6;
        } else {
            const brakingForce = CONFIG.ENGINE_BRAKING * (this.rpm / CONFIG.REDLINE_RPM);
            this.targetSpeedKph = Math.max(0, this.targetSpeedKph - brakingForce * dt * 3.6);
        }
        
        // Apply drag
        const dragDecel = CONFIG.DRAG_COEFFICIENT * this.speedKph * this.speedKph;
        this.targetSpeedKph = Math.max(0, this.targetSpeedKph - dragDecel * dt * 3.6);
        
        // Apply rolling resistance
        const rollingDecel = CONFIG.ROLLING_RESISTANCE * 100;
        this.targetSpeedKph = Math.max(0, this.targetSpeedKph - rollingDecel * dt * 3.6);
        
        // Apply braking
        if (this.braking) {
            const brakeDecel = 15.0;
            this.targetSpeedKph = Math.max(0, this.targetSpeedKph - brakeDecel * dt * 3.6);
        }
        
        // Enforce gear speed limits
        if (this.targetSpeedKph > maxSpeedThisGear) {
            this.targetSpeedKph = maxSpeedThisGear;
        }
        
        // Smooth speed changes
        this.speedKph += (this.targetSpeedKph - this.speedKph) * CONFIG.SPEED_SMOOTHING;
        
        // Smooth RPM changes
        this.rpm += (this.targetRPM - this.rpm) * CONFIG.RPM_SMOOTHING;
        
        // Smooth display speed
        const displaySpeedSmoothing = this.gear <= 3 ? 0.03 : 0.06;
        this.displaySpeed += (this.speedKph - this.displaySpeed) * displaySpeedSmoothing;
        
        // Soft redline limiter
        if (this.rpm >= CONFIG.REDLINE_RPM) {
            this.rpm = Math.min(this.rpm, CONFIG.MAX_RPM);
            this.targetSpeedKph = this.speedKph;
        }
        
        // === METRICS ===
        const distKm = (this.speedKph / 3600) * dt;
        this.odo += distKm;
        this.tripA += distKm;
        this.fuel = Math.max(0, this.fuel - effectiveThrottle * 0.00012 * dt);
        
        this.speedHistory.push(this.speedKph);
        if (this.speedHistory.length > 300) this.speedHistory.shift();
        this.avgSpeed = this.speedHistory.length > 0
            ? this.speedHistory.reduce((a, b) => a + b) / this.speedHistory.length
            : 0;
    }
    
    shiftUp() {
        if (this.gear >= 5 || !this.ignition) return;
        
        if (typeof audioEngine !== 'undefined') {
            audioEngine.playGearShift();
        }
        
        const currentSpeed = this.speedKph;
        this.gear++;
        this.lastShiftTime = performance.now() / 1000;
        
        this.targetSpeedKph = currentSpeed;
        this.speedKph = currentSpeed;
        
        const newGearData = CONFIG.GEAR_RATIOS[this.gear];
        const speedRatio = this.speedKph / newGearData.max;
        const newGearShiftRPM = CONFIG.GEAR_RPM_AT_MAX_SPEED[this.gear] || CONFIG.REDLINE_RPM;
        
        this.rpm = CONFIG.IDLE_RPM + (speedRatio * (newGearShiftRPM - CONFIG.IDLE_RPM));
        this.targetRPM = this.rpm;
    }
    
    shiftDown() {
        if (this.gear <= 0 || !this.ignition) return;
        
        if (typeof audioEngine !== 'undefined') {
            audioEngine.playGearShift();
        }
        
        const currentSpeed = this.speedKph;
        this.gear--;
        this.lastShiftTime = performance.now() / 1000;
        
        if (this.gear === 0) {
            this.rpm = CONFIG.IDLE_RPM;
            this.targetRPM = CONFIG.IDLE_RPM;
            return;
        }
        
        this.targetSpeedKph = currentSpeed;
        this.speedKph = currentSpeed;
        
        const newGearData = CONFIG.GEAR_RATIOS[this.gear];
        const speedRatio = this.speedKph / newGearData.max;
        const newGearShiftRPM = CONFIG.GEAR_RPM_AT_MAX_SPEED[this.gear] || CONFIG.REDLINE_RPM;
        
        this.rpm = CONFIG.IDLE_RPM + (speedRatio * (newGearShiftRPM - CONFIG.IDLE_RPM));
        this.rpm = Math.min(this.rpm, CONFIG.MAX_RPM);
        this.targetRPM = this.rpm;
    }
    
    setThrottle(value) {
        this.throttle = Math.max(0, Math.min(1, value));
    }
    
    toggleIgnition() {
        this.ignition = !this.ignition;
        if (this.ignition) {
            this.rpm = CONFIG.IDLE_RPM;
            this.gear = 0;
        } else {
            this.rpm = 0;
            this.speedKph = 0;
            this.throttle = 0;
        }
    }
    
    setRiderMode(mode) {
        this.riderMode = mode;
    }
    
    resetTrip() {
        this.tripA = 0;
        this.speedHistory = [];
    }
}

// === AUDIO ENGINE CLASS ===
class AudioEngine {
    constructor() {
        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        this.exhaustBuffer = null;
        this.exhaustSource = null;
        this.exhaustGain = this.audioContext.createGain();
        this.exhaustGain.gain.value = 0;
        this.exhaustGain.connect(this.audioContext.destination);
        
        this.turnSignalBuffer = null;
        this.turnSignalSource = null;
        this.turnSignalGain = this.audioContext.createGain();
        this.turnSignalGain.gain.value = 0.3;
        this.turnSignalGain.connect(this.audioContext.destination);
        
        this.brakeOscillator = null;
        this.brakeGain = this.audioContext.createGain();
        this.brakeGain.gain.value = 0;
        this.brakeGain.connect(this.audioContext.destination);
        
        this.isEngineRunning = false;
        this.currentPlaybackRate = 0.3;
        this.bufferDuration = 0;
        this.lastStartTime = 0;
        
        this.gearShiftBuffer = null;
        this.hornBuffer = null;
        this.hornSource = null;
        
        this.loadExhaustSound();
        this.loadTurnSignalSound();
        this.loadGearShiftSound();
        this.loadHornSound();
    }
    
    async loadExhaustSound() {
        try {
            const response = await fetch('all-gears-exhaust-runup.wav');
            const arrayBuffer = await response.arrayBuffer();
            this.exhaustBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
            this.bufferDuration = this.exhaustBuffer.duration;
            console.log(`✅ Exhaust sound loaded: ${this.bufferDuration.toFixed(2)}s duration`);
        } catch (error) {
            console.error('❌ Failed to load exhaust sound:', error);
        }
    }
    
    async loadTurnSignalSound() {
        try {
            const response = await fetch('car-turn-signal-blinker-left-and-right-105622.mp3');
            const arrayBuffer = await response.arrayBuffer();
            this.turnSignalBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
            console.log('✅ Turn signal sound loaded');
        } catch (error) {
            console.error('❌ Failed to load turn signal sound:', error);
        }
    }
    
    async loadGearShiftSound() {
        try {
            const response = await fetch('gear-sound.mp3');
            const arrayBuffer = await response.arrayBuffer();
            this.gearShiftBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
            console.log('✅ Gear shift sound loaded');
        } catch (error) {
            console.error('❌ Failed to load gear shift sound:', error);
        }
    }
    
    async loadHornSound() {
        try {
            const response = await fetch('motorbike-horn-sound-effect.mp3');
            const arrayBuffer = await response.arrayBuffer();
            this.hornBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
            console.log('✅ Horn sound loaded');
        } catch (error) {
            console.error('❌ Failed to load horn sound:', error);
        }
    }
    
    startEngine() {
        if (this.isEngineRunning || !this.exhaustBuffer) return;
        
        if (this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }
        
        this.startNewExhaustSource();
        this.isEngineRunning = true;
        console.log('🏍️ Engine started');
    }
    
    startNewExhaustSource() {
        if (this.exhaustSource) {
            try {
                this.exhaustSource.stop();
                this.exhaustSource.disconnect();
            } catch (e) {}
        }
        
        this.exhaustSource = this.audioContext.createBufferSource();
        this.exhaustSource.buffer = this.exhaustBuffer;
        this.exhaustSource.loop = true;
        this.exhaustSource.loopStart = Math.max(0, this.bufferDuration - 2.0);
        this.exhaustSource.loopEnd = this.bufferDuration;
        this.exhaustSource.playbackRate.value = this.currentPlaybackRate;
        this.exhaustSource.connect(this.exhaustGain);
        
        this.exhaustSource.start(0);
        this.lastStartTime = this.audioContext.currentTime;
        
        this.exhaustGain.gain.setValueAtTime(0, this.audioContext.currentTime);
        this.exhaustGain.gain.linearRampToValueAtTime(0.6, this.audioContext.currentTime + 0.3);
    }
    
    stopEngine() {
        if (!this.isEngineRunning) return;
        
        this.exhaustGain.gain.setValueAtTime(this.exhaustGain.gain.value, this.audioContext.currentTime);
        this.exhaustGain.gain.linearRampToValueAtTime(0, this.audioContext.currentTime + 0.5);
        
        setTimeout(() => {
            if (this.exhaustSource) {
                try {
                    this.exhaustSource.stop();
                    this.exhaustSource.disconnect();
                    this.exhaustSource = null;
                } catch (e) {}
            }
        }, 600);
        
        this.isEngineRunning = false;
        console.log('🛑 Engine stopped');
    }
    
    updateEngine(rpm, throttle) {
        if (!this.isEngineRunning || !this.exhaustSource) return;
        
        const rpmNormalized = (rpm - CONFIG.IDLE_RPM) / (CONFIG.REDLINE_RPM - CONFIG.IDLE_RPM);
        const basePlaybackRate = 0.3 + (rpmNormalized * 0.9);
        
        const throttleBoost = throttle * 0.12;
        const targetPlaybackRate = Math.max(0.2, basePlaybackRate * (1 + throttleBoost));
        
        this.currentPlaybackRate += (targetPlaybackRate - this.currentPlaybackRate) * 0.08;
        
        if (this.exhaustSource && this.exhaustSource.playbackRate) {
            this.exhaustSource.playbackRate.setValueAtTime(
                this.currentPlaybackRate, 
                this.audioContext.currentTime
            );
        }
        
        const rpmVolume = 0.25 + (rpmNormalized * 0.35);
        const throttleVolume = throttle * 0.2;
        const targetVolume = Math.min(rpmVolume + throttleVolume, 0.85);
        
        this.exhaustGain.gain.setTargetAtTime(
            targetVolume, 
            this.audioContext.currentTime, 
            0.1
        );
    }
    
    playIndicatorClick() {
        if (!this.turnSignalBuffer) {
            const osc = this.audioContext.createOscillator();
            const gain = this.audioContext.createGain();
            osc.type = 'square';
            osc.frequency.value = 800;
            osc.connect(gain);
            gain.connect(this.audioContext.destination);
            gain.gain.setValueAtTime(0.08, this.audioContext.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.audioContext.currentTime + 0.05);
            osc.start(this.audioContext.currentTime);
            osc.stop(this.audioContext.currentTime + 0.05);
            return;
        }
        
        this.stopIndicatorClick();
        
        this.turnSignalSource = this.audioContext.createBufferSource();
        this.turnSignalSource.buffer = this.turnSignalBuffer;
        this.turnSignalSource.connect(this.turnSignalGain);
        this.turnSignalSource.start(0);
    }
    
    stopIndicatorClick() {
        if (this.turnSignalSource) {
            try {
                this.turnSignalSource.stop();
                this.turnSignalSource.disconnect();
            } catch (e) {}
            this.turnSignalSource = null;
        }
    }
    
    playGearShift() {
        if (!this.gearShiftBuffer) return;
        
        const gearSource = this.audioContext.createBufferSource();
        gearSource.buffer = this.gearShiftBuffer;
        const gearGain = this.audioContext.createGain();
        gearGain.gain.value = 0.5;
        gearSource.connect(gearGain);
        gearGain.connect(this.audioContext.destination);
        gearSource.start(0);
    }
    
    playHorn() {
        if (!this.hornBuffer) return;
        
        if (this.hornSource) {
            try {
                this.hornSource.stop();
                this.hornSource.disconnect();
            } catch (e) {}
        }
        
        this.hornSource = this.audioContext.createBufferSource();
        this.hornSource.buffer = this.hornBuffer;
        const hornGain = this.audioContext.createGain();
        hornGain.gain.value = 0.7;
        this.hornSource.connect(hornGain);
        hornGain.connect(this.audioContext.destination);
        this.hornSource.start(0);
    }
    
    stopHorn() {
        if (this.hornSource) {
            try {
                this.hornSource.stop();
                this.hornSource.disconnect();
            } catch (e) {}
            this.hornSource = null;
        }
    }
    
    startBrakeSound() {
        if (this.brakeOscillator) return;
        this.brakeOscillator = this.audioContext.createOscillator();
        this.brakeOscillator.type = 'triangle';
        this.brakeOscillator.frequency.value = 40;
        this.brakeOscillator.connect(this.brakeGain);
        this.brakeOscillator.start();
        this.brakeGain.gain.setTargetAtTime(0.05, this.audioContext.currentTime, 0.05);
    }
    
    stopBrakeSound() {
        if (!this.brakeOscillator) return;
        this.brakeGain.gain.setTargetAtTime(0, this.audioContext.currentTime, 0.1);
        setTimeout(() => {
            if (this.brakeOscillator) {
                this.brakeOscillator.stop();
                this.brakeOscillator.disconnect();
                this.brakeOscillator = null;
            }
        }, 200);
    }
}

// === VEHICLE STATE CLASS ===
class VehicleState {
    constructor() {
        this.leftIndicator = false;
        this.rightIndicator = false;
        this.hazard = false;
        this.headlight = false;
        this.highBeam = false;
        this.abs = true;
        this.braking = false;
    }
    
    toggleIndicators(side) {
        if (side === 'hazard') {
            this.hazard = !this.hazard;
            this.leftIndicator = this.hazard;
            this.rightIndicator = this.hazard;
        } else if (side === 'left') {
            this.leftIndicator = !this.leftIndicator;
            this.rightIndicator = false;
            this.hazard = false;
        } else {
            this.rightIndicator = !this.rightIndicator;
            this.leftIndicator = false;
            this.hazard = false;
        }
        
        if (this.leftIndicator || this.rightIndicator || this.hazard) {
            audioEngine.playIndicatorClick();
        } else {
            audioEngine.stopIndicatorClick();
        }
    }
}

// === DOM ELEMENTS ===
const speedValue = document.getElementById('speedValue');
const gearValue = document.getElementById('gearValue');
const odoValue = document.getElementById('odoValue');
const timeValue = document.getElementById('timeValue');
const tempValue = document.getElementById('tempValue');

// RPM segments
const rpmSegments = document.querySelectorAll('.rpm-segment');

// Fuel segments
const fuelSegments = document.querySelectorAll('.fuel-segment');

// Turn signals
const turnSignalLeft = document.querySelector('.turn-signal.left');
const turnSignalRight = document.querySelector('.turn-signal.right');

// Bottom icons
const absIcon = document.getElementById('absIcon');
const fuelIcon = document.getElementById('fuelIcon');
const engineIcon = document.getElementById('engineIcon');
const headlightIcon = document.getElementById('headlightIcon');

// Performance icon
const performanceIcon = document.querySelector('.icon-performance');

// RPM Gauge needle
const rpmNeedle = document.getElementById('rpmNeedle');
const rpmTicksGroup = document.getElementById('rpmTicks');

// Control buttons
const accelBtn = document.getElementById('accel');
const brakeBtn = document.getElementById('brake');
const gearUpBtn = document.getElementById('gearUp');
const gearDownBtn = document.getElementById('gearDown');
const leftTurnBtn = document.getElementById('leftTurn');
const rightTurnBtn = document.getElementById('rightTurn');
const hazardBtn = document.getElementById('hazard');
const toggleLightBtn = document.getElementById('toggleLight');
const toggleHighBeamBtn = document.getElementById('toggleHighBeam');
const displayModeBtn = document.getElementById('displayMode');
const modeEcoBtn = document.getElementById('modeEco');
const modePerfBtn = document.getElementById('modePerf');
const hornBtn = document.getElementById('hornBtn');
const ignitionBtn = document.getElementById('ignition');
const tripResetBtn = document.getElementById('tripReset');

// === INITIALIZE ===
const audioEngine = new AudioEngine();
const bike = new BikeSim();
const vehicleState = new VehicleState();

// Needle animation state
let currentNeedleAngle = 0;

const rpmGaugeLayout = {
    centerX: 200,
    centerY: 200,
    radius: 190,
    startAngle: 180,
    sweepAngle: 180,
    needleLength: 163
};

// === RPM GAUGE CREATION ===
function polarToCartesian(cx, cy, radius, angleDeg) {
    const angleRad = (angleDeg * Math.PI) / 180;
    return {
        x: cx + radius * Math.cos(angleRad),
        y: cy + radius * Math.sin(angleRad)
    };
}

function createRPMGauge() {
    const { centerX, centerY, radius, startAngle, sweepAngle } = rpmGaugeLayout;
    rpmTicksGroup.innerHTML = '';
    
    for (let rpm = 1; rpm <= 9; rpm++) {
        const fraction = (rpm - 1) / 8;
        const angle = startAngle + fraction * sweepAngle;
        const angleRad = (angle * Math.PI) / 180;

        const outerX = centerX + radius * Math.cos(angleRad);
        const outerY = centerY + radius * Math.sin(angleRad);
        const innerX = centerX + (radius - 14) * Math.cos(angleRad);
        const innerY = centerY + (radius - 14) * Math.sin(angleRad);

        // Major tick
        const tick = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        tick.setAttribute('x1', outerX);
        tick.setAttribute('y1', outerY);
        tick.setAttribute('x2', innerX);
        tick.setAttribute('y2', innerY);
        tick.setAttribute('class', 'rpm-tick-major');
        rpmTicksGroup.appendChild(tick);

        // Number label
        const labelRadius = radius - 36;
        const labelX = centerX + labelRadius * Math.cos(angleRad);
        const labelY = centerY + labelRadius * Math.sin(angleRad);

        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', labelX);
        text.setAttribute('y', labelY + 6);
        text.setAttribute('class', 'rpm-number');
        
        if (rpm >= 8) {
            text.setAttribute('style', 'fill: #ff0000; font-weight: 700; filter: drop-shadow(0 0 8px rgba(255, 0, 0, 0.8));');
        }
        
        text.textContent = rpm;
        rpmTicksGroup.appendChild(text);

        // Minor ticks
        if (rpm < 9) {
            for (let minor = 1; minor <= 4; minor++) {
                const minorFraction = (rpm - 1 + minor * 0.2) / 8;
                const minorAngle = startAngle + minorFraction * sweepAngle;
                const minorAngleRad = (minorAngle * Math.PI) / 180;

                const minorOuterX = centerX + radius * Math.cos(minorAngleRad);
                const minorOuterY = centerY + radius * Math.sin(minorAngleRad);
                const minorInnerX = centerX + (radius - 8) * Math.cos(minorAngleRad);
                const minorInnerY = centerY + (radius - 8) * Math.sin(minorAngleRad);

                const minorTick = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                minorTick.setAttribute('x1', minorOuterX);
                minorTick.setAttribute('y1', minorOuterY);
                minorTick.setAttribute('x2', minorInnerX);
                minorTick.setAttribute('y2', minorInnerY);
                minorTick.setAttribute('class', 'rpm-tick');
                rpmTicksGroup.appendChild(minorTick);
            }
        }
    }
    
    // RPM x 1000 label
    const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    labelText.setAttribute('x', '200');
    labelText.setAttribute('y', '88');
    labelText.setAttribute('class', 'rpm-number');
    labelText.setAttribute('style', 'font-size: 14px; fill: #666;');
    labelText.textContent = 'RPM x 1000';
    rpmTicksGroup.appendChild(labelText);
}

// === UPDATE FUNCTIONS ===
function updateRPMNeedle() {
    const minRPM = 1000;
    const maxRPM = CONFIG.MAX_RPM;
    const clampedRPM = Math.max(minRPM, Math.min(maxRPM, bike.rpm));
    const rpmFraction = (clampedRPM - minRPM) / (maxRPM - minRPM);
    
    const targetNeedleAngle = rpmFraction * 180;
    
    let fidgetAmount = 0.3 + (clampedRPM / maxRPM) * 0.5;
    if (clampedRPM >= CONFIG.REDLINE_RPM) {
        fidgetAmount = 1.5 + (Math.random() * 1.0);
    }
    const fidgetAngle = (Math.random() - 0.5) * fidgetAmount;
    
    const smoothingFactor = CONFIG.NEEDLE_EASING;
    const angleDiff = (targetNeedleAngle + fidgetAngle) - currentNeedleAngle;
    
    currentNeedleAngle += angleDiff * smoothingFactor;
    
    rpmNeedle.style.transform = `rotate(${currentNeedleAngle}deg)`;
    rpmNeedle.style.transformOrigin = '200px 200px';
    rpmNeedle.style.filter = 'none';
}

function updateRPMSegments() {
    // Activate RPM segments based on RPM (0-9k range, 9 segments)
    const segmentThreshold = 1000; // Each segment = 1k RPM
    
    rpmSegments.forEach((segment, index) => {
        const minRPM = (index + 1) * segmentThreshold;
        const isActive = bike.rpm >= minRPM;
        segment.classList.toggle('active', isActive);
    });
}

function updateFuelSegments() {
    // Activate fuel segments based on fuel level (0-100%, 4 segments)
    const activeSegments = Math.ceil((bike.fuel / 100) * 4);
    
    fuelSegments.forEach((segment, index) => {
        const isActive = index < activeSegments;
        segment.classList.toggle('active', isActive);
    });
}

function updateIcons() {
    // Icons bright on ignition while in neutral (gear 0), dim after entering 1st gear
    const shouldBrighten = bike.ignition && bike.gear === 0;
    
    if (absIcon) {
        if (shouldBrighten) {
            absIcon.classList.add('bright');
            absIcon.classList.remove('dim');
        } else {
            absIcon.classList.remove('bright');
            absIcon.classList.add('dim');
        }
    }
    
    if (fuelIcon) {
        if (shouldBrighten) {
            fuelIcon.classList.add('bright');
            fuelIcon.classList.remove('dim');
        } else {
            fuelIcon.classList.remove('bright');
            fuelIcon.classList.add('dim');
        }
    }
    
    if (engineIcon) {
        if (shouldBrighten) {
            engineIcon.classList.add('bright');
            engineIcon.classList.remove('dim');
        } else {
            engineIcon.classList.remove('bright');
            engineIcon.classList.add('dim');
        }
    }
    
    // Headlight icon glows when headlight is on
    if (headlightIcon) {
        if (vehicleState.headlight) {
            headlightIcon.classList.add('bright');
            headlightIcon.classList.remove('dim');
        } else {
            headlightIcon.classList.remove('bright');
            headlightIcon.classList.add('dim');
        }
    }
    
    // Performance icon active in PERFORMANCE mode
    if (performanceIcon) {
        performanceIcon.classList.toggle('active', bike.riderMode === 'PERFORMANCE');
    }
}

function updateTurnSignals() {
    if (turnSignalLeft) {
        turnSignalLeft.classList.toggle('active', vehicleState.leftIndicator);
    }
    if (turnSignalRight) {
        turnSignalRight.classList.toggle('active', vehicleState.rightIndicator);
    }
}

function updateGearColor() {
    if (!gearValue) return;
    
    if (bike.gear === 0) {
        gearValue.classList.add('neutral');
    } else {
        gearValue.classList.remove('neutral');
    }
}

function updateClock() {
    if (!timeValue) return;
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    timeValue.textContent = `${hours}:${minutes}`;
}

function updateTemperature() {
    if (!tempValue) return;
    // Simulated temperature
    tempValue.textContent = '24°C';
}

// === MAIN RENDER FUNCTION ===
function render() {
    if (!bike.ignition) {
        if (speedValue) speedValue.textContent = '0';
        if (gearValue) gearValue.textContent = 'N';
    } else {
        if (speedValue) speedValue.textContent = Math.round(bike.displaySpeed);
        if (gearValue) gearValue.textContent = bike.gear === 0 ? 'N' : bike.gear;
    }
    
    if (odoValue) odoValue.textContent = bike.odo.toFixed(1);
    
    updateRPMNeedle();
    updateRPMSegments();
    updateFuelSegments();
    updateIcons();
    updateTurnSignals();
    updateGearColor();
}

// === EVENT HANDLERS ===
if (accelBtn) {
    accelBtn.onpointerdown = () => { bike.setThrottle(1); };
    accelBtn.onpointerup = () => { bike.setThrottle(0); };
}

if (brakeBtn) {
    brakeBtn.onpointerdown = () => { 
        bike.braking = true;
        vehicleState.braking = true;
        audioEngine.startBrakeSound();
    };
    brakeBtn.onpointerup = () => { 
        bike.braking = false;
        vehicleState.braking = false;
        audioEngine.stopBrakeSound();
    };
}

if (gearUpBtn) gearUpBtn.onclick = () => bike.shiftUp();
if (gearDownBtn) gearDownBtn.onclick = () => bike.shiftDown();

if (leftTurnBtn) leftTurnBtn.onclick = () => vehicleState.toggleIndicators('left');
if (rightTurnBtn) rightTurnBtn.onclick = () => vehicleState.toggleIndicators('right');
if (hazardBtn) hazardBtn.onclick = () => vehicleState.toggleIndicators('hazard');

if (toggleLightBtn) toggleLightBtn.onclick = () => { 
    vehicleState.headlight = !vehicleState.headlight; 
    updateIcons();
};

if (toggleHighBeamBtn) toggleHighBeamBtn.onclick = () => { 
    vehicleState.highBeam = !vehicleState.highBeam; 
    updateIcons();
};

if (hornBtn) {
    hornBtn.onpointerdown = () => audioEngine.playHorn();
    hornBtn.onpointerup = () => audioEngine.stopHorn();
}

// Display mode toggle
let displayMode = 'analog';
if (displayModeBtn) {
    displayModeBtn.onclick = () => {
        displayMode = displayMode === 'analog' ? 'digital' : 'analog';
        displayModeBtn.textContent = displayMode === 'analog' ? '📊 ANALOG' : '🔢 DIGITAL';
        console.log(`Display mode: ${displayMode.toUpperCase()}`);
    };
}

// Rider mode buttons
if (modeEcoBtn) {
    modeEcoBtn.onclick = () => {
        bike.setRiderMode('ECO');
        modeEcoBtn.classList.add('active');
        if (modePerfBtn) modePerfBtn.classList.remove('active');
        updateIcons();
    };
}

if (modePerfBtn) {
    modePerfBtn.onclick = () => {
        bike.setRiderMode('PERFORMANCE');
        modePerfBtn.classList.add('active');
        if (modeEcoBtn) modeEcoBtn.classList.remove('active');
        updateIcons();
    };
}

if (ignitionBtn) {
    ignitionBtn.onclick = () => {
        bike.toggleIgnition();
        ignitionBtn.classList.toggle('on', bike.ignition);
        ignitionBtn.classList.toggle('off', !bike.ignition);
        if (bike.ignition) {
            audioEngine.startEngine();
        } else {
            audioEngine.stopEngine();
        }
        updateIcons();
    };
}

if (tripResetBtn) tripResetBtn.onclick = () => bike.resetTrip();

// === KEYBOARD CONTROLS ===
const keysPressed = new Set();

window.addEventListener('keydown', (e) => {
    if (keysPressed.has(e.code)) return;
    keysPressed.add(e.code);
    
    if (e.code === 'KeyW') bike.setThrottle(1);
    if (e.code === 'KeyS') {
        bike.braking = true;
        vehicleState.braking = true;
        audioEngine.startBrakeSound();
    }
    if (e.code === 'ArrowUp') bike.shiftUp();
    if (e.code === 'ArrowDown') bike.shiftDown();
    if (e.code === 'KeyQ') vehicleState.toggleIndicators('left');
    if (e.code === 'KeyE') vehicleState.toggleIndicators('right');
    if (e.code === 'KeyL') { 
        vehicleState.headlight = !vehicleState.headlight; 
        updateIcons(); 
    }
    if (e.code === 'KeyH') { 
        vehicleState.highBeam = !vehicleState.highBeam; 
        updateIcons(); 
    }
    if (e.code === 'Digit1' && modeEcoBtn) modeEcoBtn.click();
    if (e.code === 'Digit2' && modePerfBtn) modePerfBtn.click();
    if (e.code === 'KeyM' && displayModeBtn) displayModeBtn.click();
    if (e.code === 'KeyI' || e.code === 'Space') {
        bike.toggleIgnition();
        if (ignitionBtn) {
            ignitionBtn.classList.toggle('on', bike.ignition);
            ignitionBtn.classList.toggle('off', !bike.ignition);
        }
        if (bike.ignition) {
            audioEngine.startEngine();
        } else {
            audioEngine.stopEngine();
        }
        updateIcons();
    }
    if (e.code === 'KeyR') bike.resetTrip();
});

window.addEventListener('keyup', (e) => {
    keysPressed.delete(e.code);
    if (e.code === 'KeyW') bike.setThrottle(0);
    if (e.code === 'KeyS') {
        bike.braking = false;
        vehicleState.braking = false;
        audioEngine.stopBrakeSound();
    }
});

// === ANIMATION LOOP ===
let lastTime = performance.now();

function loop(time) {
    const dt = Math.min(0.05, (time - lastTime) / 1000);
    lastTime = time;
    
    bike.step(dt);
    
    if (bike.ignition) {
        audioEngine.updateEngine(bike.rpm, bike.throttle);
    }
    
    render();
    requestAnimationFrame(loop);
}

// === START EVERYTHING ===
createRPMGauge();
setInterval(updateClock, 1000);
setInterval(updateTemperature, 5000);
updateClock();
updateTemperature();

// Set PERFORMANCE mode as default
if (modePerfBtn) modePerfBtn.classList.add('active');

requestAnimationFrame(loop);
