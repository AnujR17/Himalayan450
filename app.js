/**
 * Royal Enfield Himalayan 450 - Tripper Dash Prototype
 * Realistic motorcycle simulation with proper neutral/gear behavior
 */

// === CONFIGURATION ===
const CONFIG = {
    // Engine specs
    IDLE_RPM: 1000,     // Idle at exactly 1k RPM (needle at "1" mark)
    REDLINE_RPM: 8500,
    MAX_RPM: 9500,
    IDLE_JITTER: 50,
    
    // Real-world performance (Royal Enfield Himalayan 450)
    // 0-100 km/h in 6.35 seconds
    ACCELERATION_0_TO_100: 6.35,  // seconds
    MAX_SPEED: 150,               // km/h (in 5th gear)
    MAX_POWER_RPM: 8000,          // Peak power at 8000 RPM
    
    // Gear ratios - restricted low gears, aggressive high gears
    // Low gears for control, high gears for SPEED!
    GEAR_RATIOS: {
        0: { min: 0, max: 0, shiftRPM: 0, optimalShift: 0 },           // Neutral
        1: { min: 0, max: 28, shiftRPM: 5500, optimalShift: 22 },      // 1st: 0-28 km/h (restricted)
        2: { min: 0, max: 48, shiftRPM: 6200, optimalShift: 40 },      // 2nd: 0-48 km/h (restricted)
        3: { min: 0, max: 75, shiftRPM: 7000, optimalShift: 68 },      // 3rd: 0-75 km/h (restricted)
        4: { min: 0, max: 110, shiftRPM: 7800, optimalShift: 95 },     // 4th: 0-110 km/h (controlled)
        5: { min: 0, max: 180, shiftRPM: 8500, optimalShift: 160 },    // 5th: 0-180 km/h (MAX SPEED!)
    },
    
    // Physics tuning - AGGRESSIVE acceleration for high-speed gears
    BASE_ACCELERATION: 18.0,    // m/s² - MUCH more aggressive!
    DRAG_COEFFICIENT: 0.0005,   // Minimal air resistance = higher top speed
    ENGINE_BRAKING: 2.8,        // Deceleration when off throttle
    ROLLING_RESISTANCE: 0.002,  // Minimal resistance
    
    // Shift behavior
    UPSHIFT_RPM_DROP: 0.22,     // 22% RPM drop on upshift (realistic)
    DOWNSHIFT_RPM_SPIKE: 0.25,  // 25% RPM spike on downshift
    SHIFT_TIME: 0.2,            // Shift duration in seconds
    
    // RPM-Speed relationship per gear (RPM at gear max speed) - TIGHTER!
    GEAR_RPM_AT_MAX_SPEED: {
        1: 5500,  // 28 km/h at 5500 RPM (stays around 5-6k in 1st)
        2: 6200,  // 48 km/h at 6200 RPM (stays around 6k in 2nd)
        3: 7000,  // 75 km/h at 7000 RPM (stays around 7k in 3rd)
        4: 7800,  // 110 km/h at 7800 RPM (stays around 7-8k in 4th)
        5: 8500,  // 180 km/h at 8500 RPM (8-9k in 5th only!)
    },
    
    // Torque curve - realistic power delivery
    getTorqueMultiplier(rpm) {
        // Low RPM (below 2000): Poor torque, 30-50%
        if (rpm < 2000) return 0.3 + (rpm / 2000) * 0.2;
        // Building torque (2000-4000): 50-85%
        if (rpm < 4000) return 0.5 + ((rpm - 2000) / 2000) * 0.35;
        // Peak torque zone (4000-7000): 85-100%
        if (rpm < 7000) return 0.85 + ((rpm - 4000) / 3000) * 0.15;
        // Peak power (7000-8000): 100%
        if (rpm < 8000) return 1.0;
        // Over-rev (8000-9500): Tapers 100% -> 70%
        return 1.0 - ((rpm - 8000) / 1500) * 0.3;
    },
    
    // Smoothing - synced for consistent feel
    RPM_SMOOTHING: 0.15,        // Lower = smoother RPM changes
    SPEED_SMOOTHING: 0.18,      // Increased for faster arc response (was 0.12)
    NEEDLE_EASING: 0.18,        // Matched to speed arc smoothness (was 0.12)
    NEEDLE_DAMPING: 0.88,       // Higher = less bounce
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
        this.targetSpeedKph = 0;  // For smooth interpolation
        this.displaySpeed = 0;    // Slower display speed for visual counter
        this.gear = 0;  // 0 = Neutral
        this.throttle = 0;  // 0..1
        this.braking = false;  // Brake state
        this.ignition = false;
        this.riderMode = 'PERFORMANCE';  // Default to Performance for best acceleration
        
        // State tracking
        this.idleJitterPhase = 0;
        this.lastShiftTime = 0;
        this.isShifting = false;
        
        // Metrics
        this.odo = 264;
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
            // In neutral: engine idles, speed drops to 0
            this.idleJitterPhase += dt * 2;
            const jitter = Math.sin(this.idleJitterPhase) * CONFIG.IDLE_JITTER;
            this.targetRPM = CONFIG.IDLE_RPM + jitter;
            
            // Coast to a stop (or brake to stop faster)
            let deceleration = CONFIG.ROLLING_RESISTANCE * 100 + CONFIG.DRAG_COEFFICIENT * this.speedKph * this.speedKph;
            
            // Allow braking in neutral to stop faster
            if (this.braking) {
                deceleration += 15.0 * 3.6; // Brake force in neutral
            }
            
            this.speedKph = Math.max(0, this.speedKph - deceleration * dt);
            this.targetSpeedKph = this.speedKph;
            
            // Smooth RPM to idle
            this.rpm += (this.targetRPM - this.rpm) * CONFIG.RPM_SMOOTHING;
            
            // Smooth display speed in neutral too
            const displaySpeedSmoothing = 0.1; // Faster drop in neutral
            this.displaySpeed += (this.speedKph - this.displaySpeed) * displaySpeedSmoothing;
            
            return;
        }
        
        // === GEAR SHIFTING LOGIC ===
        const shiftAge = currentTime - this.lastShiftTime;
        this.isShifting = shiftAge < CONFIG.SHIFT_TIME;
        
        // === IN-GEAR PHYSICS ===
        const gearData = CONFIG.GEAR_RATIOS[this.gear];
        const maxSpeedThisGear = gearData.max;
        const optimalShiftSpeed = gearData.optimalShift;
        const effectiveThrottle = this.throttle * mode.throttleResponse;
        
        // Calculate RPM based on current speed and gear
        // Use maxSpeedThisGear for proper RPM calculation (tighter control)
        const speedRatio = this.speedKph / maxSpeedThisGear;
        const gearShiftRPM = CONFIG.GEAR_RPM_AT_MAX_SPEED[this.gear] || CONFIG.REDLINE_RPM;
        const calculatedRPM = CONFIG.IDLE_RPM + (speedRatio * (gearShiftRPM - CONFIG.IDLE_RPM));
        
        // Target RPM follows wheel speed (engine-wheel coupling)
        if (effectiveThrottle > 0.05) {
            // Under throttle: RPM can lead speed slightly
            this.targetRPM = Math.max(calculatedRPM, CONFIG.IDLE_RPM + effectiveThrottle * (gearShiftRPM - CONFIG.IDLE_RPM) * 0.3);
        } else {
            // Off throttle: RPM follows wheel speed exactly (engine braking)
            this.targetRPM = calculatedRPM;
        }
        
        // Clamp RPM to limits
        this.targetRPM = Math.max(CONFIG.IDLE_RPM, Math.min(CONFIG.MAX_RPM, this.targetRPM));
        
        // === ACCELERATION PHYSICS - High-speed optimized ===
        if (effectiveThrottle > 0.05 && !this.isShifting) {
            // Get power from torque curve
            const torqueMult = CONFIG.getTorqueMultiplier(this.rpm);
            
            // Speed factor: MAXIMUM power retention at high speeds
            // Use even gentler curve (1.0 exponent = linear) and higher minimum (0.6 = 60% power at max)
            const speedFactor = Math.max(0.6, 1 - Math.pow(this.speedKph / maxSpeedThisGear, 1.0));
            
            // Calculate acceleration (m/s²)
            const baseAccel = CONFIG.BASE_ACCELERATION;
            const powerAccel = baseAccel * effectiveThrottle * torqueMult * speedFactor * mode.powerMultiplier;
            
            // Speed builds continuously without jumps
            this.targetSpeedKph += powerAccel * dt * 3.6;  // Convert m/s² to km/h
        } else {
            // Engine braking when off throttle
            const brakingForce = CONFIG.ENGINE_BRAKING * (this.rpm / CONFIG.REDLINE_RPM);
            this.targetSpeedKph = Math.max(0, this.targetSpeedKph - brakingForce * dt * 3.6);
        }
        
        // Apply drag (air resistance - increases with speed²)
        const dragDecel = CONFIG.DRAG_COEFFICIENT * this.speedKph * this.speedKph;
        this.targetSpeedKph = Math.max(0, this.targetSpeedKph - dragDecel * dt * 3.6);
        
        // Apply rolling resistance (constant friction)
        const rollingDecel = CONFIG.ROLLING_RESISTANCE * 100;
        this.targetSpeedKph = Math.max(0, this.targetSpeedKph - rollingDecel * dt * 3.6);
        
        // Apply brake deceleration (strong braking force)
        if (this.braking) {
            const brakeDecel = 15.0; // Strong braking: 15 m/s² deceleration
            this.targetSpeedKph = Math.max(0, this.targetSpeedKph - brakeDecel * dt * 3.6);
        }
        
        // Enforce gear speed limits (but no sudden drops when shifting up)
        if (this.targetSpeedKph > maxSpeedThisGear) {
            this.targetSpeedKph = maxSpeedThisGear;
        }
        
        // Smooth speed changes (synced with needle animation)
        this.speedKph += (this.targetSpeedKph - this.speedKph) * CONFIG.SPEED_SMOOTHING;
        
        // Smooth RPM changes
        this.rpm += (this.targetRPM - this.rpm) * CONFIG.RPM_SMOOTHING;
        
        // Smooth display speed (SLOWER for visual counter)
        // Gears 1-3: Extra slow (0.03), Gears 4-5: Faster (0.06)
        const displaySpeedSmoothing = this.gear <= 3 ? 0.03 : 0.06;
        this.displaySpeed += (this.speedKph - this.displaySpeed) * displaySpeedSmoothing;
        
        // Soft redline limiter
        if (this.rpm >= CONFIG.REDLINE_RPM) {
            this.rpm = Math.min(this.rpm, CONFIG.MAX_RPM);
            // Cut power near redline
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
        if (this.gear >= 5 || !this.ignition) return;  // Max 5 gears
        
        // Play gear shift sound
        if (typeof audioEngine !== 'undefined') {
            audioEngine.playGearShift();
        }
        
        const currentSpeed = this.speedKph;
        this.gear++;
        this.lastShiftTime = performance.now() / 1000;
        
        // Speed continues from where it was - no jump or drop
        this.targetSpeedKph = currentSpeed;
        this.speedKph = currentSpeed;
        
        // RPM drops naturally based on new gear ratio
        const newGearData = CONFIG.GEAR_RATIOS[this.gear];
        const speedRatio = this.speedKph / newGearData.max;
        const newGearShiftRPM = CONFIG.GEAR_RPM_AT_MAX_SPEED[this.gear] || CONFIG.REDLINE_RPM;
        
        // Calculate new RPM for same speed in higher gear
        this.rpm = CONFIG.IDLE_RPM + (speedRatio * (newGearShiftRPM - CONFIG.IDLE_RPM));
        this.targetRPM = this.rpm;
    }
    
    shiftDown() {
        if (this.gear <= 0 || !this.ignition) return;
        
        // Play gear shift sound
        if (typeof audioEngine !== 'undefined') {
            audioEngine.playGearShift();
        }
        
        const currentSpeed = this.speedKph;
        this.gear--;
        this.lastShiftTime = performance.now() / 1000;
        
        if (this.gear === 0) {
            // Shifted to neutral
            this.rpm = CONFIG.IDLE_RPM;
            this.targetRPM = CONFIG.IDLE_RPM;
            return;
        }
        
        // Speed continues from where it was - no jump or drop
        this.targetSpeedKph = currentSpeed;
        this.speedKph = currentSpeed;
        
        // RPM increases naturally based on new gear ratio
        const newGearData = CONFIG.GEAR_RATIOS[this.gear];
        const speedRatio = this.speedKph / newGearData.max;
        const newGearShiftRPM = CONFIG.GEAR_RPM_AT_MAX_SPEED[this.gear] || CONFIG.REDLINE_RPM;
        
        // Calculate new RPM for same speed in lower gear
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
    
    getStatusText() {
        if (!this.ignition) return 'OFF';
        if (this.gear === 0) return 'IDLE (N)';
        if (this.isShifting) return 'SHIFTING...';
        if (this.rpm >= CONFIG.REDLINE_RPM - 200) return 'SHIFT UP!';
        if (this.throttle < 0.05) return 'ENGINE BRAKING';
        const gearMax = CONFIG.GEAR_RATIOS[this.gear].max;
        if (this.speedKph >= gearMax - 3) return 'GEAR LIMIT';
        return '';
    }
}

// Audio Engine Class - Real Exhaust Sound (Non-looping, Stretched)
class AudioEngine {
    constructor() {
        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        this.exhaustBuffer = null;
        this.exhaustSource = null;
        this.exhaustGain = this.audioContext.createGain();
        this.exhaustGain.gain.value = 0;
        this.exhaustGain.connect(this.audioContext.destination);
        
        // Turn signal sound
        this.turnSignalBuffer = null;
        this.turnSignalSource = null;
        this.turnSignalGain = this.audioContext.createGain();
        this.turnSignalGain.gain.value = 0.3;
        this.turnSignalGain.connect(this.audioContext.destination);
        
        // Brake sound nodes
        this.brakeOscillator = null;
        this.brakeGain = this.audioContext.createGain();
        this.brakeGain.gain.value = 0;
        this.brakeGain.connect(this.audioContext.destination);
        
        this.isEngineRunning = false;
        this.currentPlaybackRate = 0.3;
        this.bufferDuration = 0;
        this.lastStartTime = 0;
        
        // Gear shift sound
        this.gearShiftBuffer = null;
        
        // Horn sound
        this.hornBuffer = null;
        this.hornSource = null;
        
        // Load sounds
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
        console.log('🏍️ Engine started with real exhaust sound (non-looping)');
    }
    
    startNewExhaustSource() {
        // Stop old source if exists
        if (this.exhaustSource) {
            try {
                this.exhaustSource.stop();
                this.exhaustSource.disconnect();
            } catch (e) {
                // Already stopped
            }
        }
        
        // Create new source
        this.exhaustSource = this.audioContext.createBufferSource();
        this.exhaustSource.buffer = this.exhaustBuffer;
        this.exhaustSource.loop = true; // ENABLE LOOPING to sustain the tone
        // Loop a longer section for smoother transition (last 2 seconds)
        this.exhaustSource.loopStart = Math.max(0, this.bufferDuration - 2.0);
        this.exhaustSource.loopEnd = this.bufferDuration;
        this.exhaustSource.playbackRate.value = this.currentPlaybackRate;
        this.exhaustSource.connect(this.exhaustGain);
        
        this.exhaustSource.start(0);
        this.lastStartTime = this.audioContext.currentTime;
        
        // Fade in smoothly
        this.exhaustGain.gain.setValueAtTime(0, this.audioContext.currentTime);
        this.exhaustGain.gain.linearRampToValueAtTime(0.6, this.audioContext.currentTime + 0.3);
    }
    
    stopEngine() {
        if (!this.isEngineRunning) return;
        
        // Fade out
        this.exhaustGain.gain.setValueAtTime(this.exhaustGain.gain.value, this.audioContext.currentTime);
        this.exhaustGain.gain.linearRampToValueAtTime(0, this.audioContext.currentTime + 0.5);
        
        setTimeout(() => {
            if (this.exhaustSource) {
                try {
                    this.exhaustSource.stop();
                    this.exhaustSource.disconnect();
                    this.exhaustSource = null;
                } catch (e) {
                    // Already stopped
                }
            }
        }, 600);
        
        this.isEngineRunning = false;
        console.log('🛑 Engine stopped');
    }
    
    updateEngine(rpm, throttle) {
        if (!this.isEngineRunning || !this.exhaustSource) return;
        
        // Map RPM to playback rate (stretch the audio)
        // Idle (1400 RPM) = 0.3x speed (very slow, stretched)
        // Mid-range (5000 RPM) = 0.7x speed
        // Redline (8500 RPM) = 1.2x speed (faster)
        const rpmNormalized = (rpm - CONFIG.IDLE_RPM) / (CONFIG.REDLINE_RPM - CONFIG.IDLE_RPM);
        const basePlaybackRate = 0.3 + (rpmNormalized * 0.9); // 0.3 to 1.2
        
        // Add throttle variation for aggressive sound
        const throttleBoost = throttle * 0.12; // Up to +12% speed when full throttle
        const targetPlaybackRate = Math.max(0.2, basePlaybackRate * (1 + throttleBoost));
        
        // Smooth playback rate changes to avoid jarring pitch shifts
        this.currentPlaybackRate += (targetPlaybackRate - this.currentPlaybackRate) * 0.08;
        
        // Apply the stretched playback rate
        if (this.exhaustSource && this.exhaustSource.playbackRate) {
            this.exhaustSource.playbackRate.setValueAtTime(
                this.currentPlaybackRate, 
                this.audioContext.currentTime
            );
        }
        
        // Volume control based on RPM and throttle
        const rpmVolume = 0.25 + (rpmNormalized * 0.35); // 0.25 to 0.6
        const throttleVolume = throttle * 0.2; // Up to +0.2
        const targetVolume = Math.min(rpmVolume + throttleVolume, 0.85);
        
        this.exhaustGain.gain.setTargetAtTime(
            targetVolume, 
            this.audioContext.currentTime, 
            0.1
        );
    }
    
    playIndicatorClick() {
        // Play the real turn signal sound
        if (!this.turnSignalBuffer) {
            // Fallback to beep if sound not loaded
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
        
        // Stop previous turn signal sound if playing
        this.stopIndicatorClick();
        
        // Play turn signal sound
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
            } catch (e) {
                // Already stopped
            }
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
        
        // Stop previous horn if playing
        if (this.hornSource) {
            try {
                this.hornSource.stop();
                this.hornSource.disconnect();
            } catch (e) {
                // Already stopped
            }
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
            } catch (e) {
                // Already stopped
            }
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

// Additional vehicle state (indicators, lights, etc.)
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
        
        // Play sound when turning ON, stop when turning OFF
        if (this.leftIndicator || this.rightIndicator || this.hazard) {
            audioEngine.playIndicatorClick();
        } else {
            audioEngine.stopIndicatorClick();
        }
    }
}

// DOM Elements
const speedValue = document.getElementById('speedValue');
const gearDisplay = document.getElementById('gearDisplay');
const odoValue = document.getElementById('odoValue');
const clockEl = document.getElementById('clock');
const leftIndicatorEl = document.getElementById('leftIndicator');
const rightIndicatorEl = document.getElementById('rightIndicator');
const absLightEl = document.getElementById('absLight');
const warningLightEl = document.getElementById('warningLight');
const engineLightEl = document.getElementById('engineLight');
const headlightIconEl = document.getElementById('headlightIcon');
const performanceIcon = document.getElementById('performanceIcon');
const chainIcon = document.getElementById('chainIcon');
const networkIcon = document.getElementById('networkIcon');
const temperatureEl = document.getElementById('temperature');
const analogDisplay = document.getElementById('analogDisplay');
const digitalDisplay = document.getElementById('digitalDisplay');

// Digital Display Elements
const digitalSpeed = document.getElementById('digitalSpeed');
const digitalGear = document.getElementById('digitalGear');
const digitalOdoValue = document.getElementById('digitalOdoValue');
const digitalPerformanceIcon = document.getElementById('digitalPerformanceIcon');
const digitalLeftIndicator = document.getElementById('digitalLeftIndicator');
const digitalRightIndicator = document.getElementById('digitalRightIndicator');
const digitalAbsLight = document.getElementById('digitalAbsLight');
const digitalWarningLight = document.getElementById('digitalWarningLight');
const digitalEngineLight = document.getElementById('digitalEngineLight');
const digitalHeadlightIcon = document.getElementById('digitalHeadlightIcon');
const digitalClock = document.getElementById('digitalClock');
const digitalTemperature = document.getElementById('digitalTemperature');

// Digital RPM Gauge Segments
const digitalRpmSegments = [
  document.getElementById('digitalRpmSeg1'),
  document.getElementById('digitalRpmSeg2'),
  document.getElementById('digitalRpmSeg3'),
  document.getElementById('digitalRpmSeg4'),
  document.getElementById('digitalRpmSeg5'),
  document.getElementById('digitalRpmSeg6'),
  document.getElementById('digitalRpmSeg7'),
  document.getElementById('digitalRpmSeg8'),
  document.getElementById('digitalRpmSeg9')
];

// Fuel segments
const fuelSegments = document.querySelectorAll('.fuel-segment');
const digitalFuelSegments = [
  document.getElementById('digitalFuelSeg1'),
  document.getElementById('digitalFuelSeg2'),
  document.getElementById('digitalFuelSeg3'),
  document.getElementById('digitalFuelSeg4')
];
// const speedArcTrack = document.getElementById('speedArcTrack'); // Not used in Frame 7
// const speedArcFill = document.getElementById('speedArcFill'); // Not used in Frame 7

// Gauge elements for glow effect
const rpmGaugeSvg = document.getElementById('rpmGaugeSvg');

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
const phoneConnectBtn = document.getElementById('phoneConnect');
const themeToggleBtn = document.getElementById('themeToggle');

// RPM Gauge elements
const rpmNeedle = document.getElementById('rpmNeedle');
// const rpmTicksGroup = document.getElementById('rpmTicks'); // Frame 7 has static ticks

// Initialize
const audioEngine = new AudioEngine();
const bike = new BikeSim();
const vehicleState = new VehicleState();

// Expose bike globally for gesture control
window.bikeSim = bike;
window.setThrottleFromGesture = (value) => {
    if (bike.ignition) {
        bike.setThrottle(value);
    }
};

// Listen for gesture throttle events
window.addEventListener('gestureThrottle', (e) => {
    if (bike.ignition) {
        bike.setThrottle(e.detail.throttle);
    }
});

// Needle animation state
let currentNeedleAngle = 0; // Start at 0° (needle pointing LEFT in SVG coordinates)
let needleVelocity = 0; // For momentum effect

const rpmGaugeLayout = {
    centerX: 184,        // Frame 7 center X (was 200)
    centerY: 200,        // Frame 7 center Y
    radius: 190,
    startAngle: 180,     // Left side (9 o'clock position)
    sweepAngle: 180,     // Sweep to right side (3 o'clock position)
    speedArcRadius: 168,
    needleLength: 163
};

function polarToCartesian(cx, cy, radius, angleDeg) {
    const angleRad = (angleDeg * Math.PI) / 180;
    return {
        x: cx + radius * Math.cos(angleRad),
        y: cy + radius * Math.sin(angleRad)
    };
}

function describeArc(cx, cy, radius, startAngle, endAngle) {
    const start = polarToCartesian(cx, cy, radius, startAngle);
    const end = polarToCartesian(cx, cy, radius, endAngle);
    const sweep = Math.abs(endAngle - startAngle);
    const largeArcFlag = sweep > 180 ? 1 : 0;
    const sweepFlag = endAngle >= startAngle ? 1 : 0;
    return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${end.x} ${end.y}`;
}

// Create RPM Gauge
function createRPMGauge() {
    // Frame 7 gauge has static tick marks and arcs - no dynamic generation needed
    // All visual elements are baked into the SVG from Frame 7.svg
    console.log('Using Frame 7 static gauge design');
    
    /* Original dynamic gauge code - disabled for Frame 7
    const { centerX, centerY, radius, startAngle, sweepAngle, speedArcRadius } = rpmGaugeLayout;
    rpmTicksGroup.innerHTML = '';
    
    // Main arc track (gray)
    speedArcTrack.setAttribute('d', describeArc(centerX, centerY, speedArcRadius, startAngle, startAngle + sweepAngle));
    
    // ... rest of dynamic gauge generation code ...
    */
}

function updateRPMNeedle() {
    const minRPM = 1000;  // Start from 1 on the gauge
    const maxRPM = CONFIG.MAX_RPM;  // End at max
    const clampedRPM = Math.max(minRPM, Math.min(maxRPM, bike.rpm));
    const rpmFraction = (clampedRPM - minRPM) / (maxRPM - minRPM);
    
    // Calculate target angle
    // Needle starts at 0° (pointing LEFT) and rotates to 180° (pointing RIGHT)
    const targetNeedleAngle = rpmFraction * 180;
    
    // Add realistic needle fidget/shake (like a real mechanical needle)
    // Random small vibrations that vary with RPM
    // MUCH MORE SHAKE when RPM reaches redline (8000+ RPM)
    let fidgetAmount = 0.3 + (clampedRPM / maxRPM) * 0.5; // Base shake
    if (clampedRPM >= CONFIG.REDLINE_RPM) {
        // Intense shake in redline zone
        fidgetAmount = 1.5 + (Math.random() * 1.0); // 1.5-2.5° shake in danger zone!
    }
    const fidgetAngle = (Math.random() - 0.5) * fidgetAmount;
    
    // Smooth interpolation synced with speed arc (same smoothing as CONFIG.SPEED_SMOOTHING)
    // This creates the stable, synchronized movement you want
    const smoothingFactor = CONFIG.NEEDLE_EASING;
    const angleDiff = (targetNeedleAngle + fidgetAngle) - currentNeedleAngle;
    
    // Direct smooth interpolation (no spring physics - matches speed arc exactly)
    currentNeedleAngle += angleDiff * smoothingFactor;
    
    // Apply the rotation around center point (184, 200) for Frame 7's 368x200 viewBox
    rpmNeedle.style.transform = `rotate(${currentNeedleAngle}deg)`;
    rpmNeedle.style.transformOrigin = '184px 200px';
    
    // Remove glow effect - keep needle clean
    rpmNeedle.style.filter = 'none';
    
    // Show/hide danger arc based on ignition state (not RPM)
    const dangerArc = document.getElementById('dangerArc');
    if (dangerArc) {
        // Show red arc whenever bike is running
        if (bike.ignition) {
            dangerArc.style.opacity = 1;
        } else {
            dangerArc.style.opacity = 0;
        }
    }
}

// Initialize gauge
createRPMGauge();

// Update Digital RPM Gauge with Cyan Progression
function updateDigitalRPMGauge() {
    const minRPM = 1000;
    const maxRPM = CONFIG.MAX_RPM;
    const clampedRPM = Math.max(0, Math.min(maxRPM, bike.rpm));
    
    // Calculate which segments should be active (turn cyan)
    // 9 segments total: 1-7 turn cyan, 8-9 stay red but brighten when active
    const segmentsPerRPM = maxRPM / digitalRpmSegments.length;
    const activeSegmentCount = Math.floor(clampedRPM / segmentsPerRPM);
    
    // Update each segment - change fill from gray (#D9D9D9) to cyan
    digitalRpmSegments.forEach((segment, index) => {
        if (!segment) return;
        
        if (index < activeSegmentCount) {
            segment.classList.add('active');
        } else {
            segment.classList.remove('active');
        }
    });
}

// Update Digital Fuel Segments (gold when active, gray when inactive)
function updateDigitalFuelSegments() {
    if (!digitalFuelSegments || digitalFuelSegments.length === 0) return;
    
    const totalSegments = digitalFuelSegments.length; // 4 segments
    const fuelPercentage = bike.fuel / 100;
    const activeSegmentCount = Math.ceil(fuelPercentage * totalSegments);
    
    digitalFuelSegments.forEach((segment, index) => {
        if (!segment) return;
        
        const isActive = index < activeSegmentCount;
        segment.classList.toggle('active', isActive);
        
        // First segment (index 0) is ALWAYS red (low fuel indicator)
        if (index === 0) {
            segment.style.fill = '#FF3535';
        }
    });
}

// Update Digital Display Elements
function updateDigitalDisplay() {
    if (!digitalSpeed) return;
    
    // Speed (same logic as analog - use displaySpeed with padStart)
    const speed = Math.round(bike.displaySpeed);
    digitalSpeed.textContent = speed.toString().padStart(3, ' ');
    
    // Gear
    if (digitalGear) {
        digitalGear.textContent = bike.gear === 0 ? 'N' : bike.gear;
        digitalGear.classList.remove('neutral', 'redline');
        if (bike.gear === 0) {
            digitalGear.classList.add('neutral');
        } else if (bike.rpm > 7500) {
            digitalGear.classList.add('redline');
        }
    }
    
    // ODO
    if (digitalOdoValue) {
        digitalOdoValue.textContent = bike.odo.toFixed(1);
    }
    
    // RPM Gauge - segments change from gray to cyan
    updateDigitalRPMGauge();
    
    // Performance Icon
    if (digitalPerformanceIcon) {
        if (bike.riderMode === 'PERFORMANCE') {
            digitalPerformanceIcon.classList.remove('hidden');
        } else {
            digitalPerformanceIcon.classList.add('hidden');
        }
    }
    
    // Indicators
    if (digitalLeftIndicator) {
        digitalLeftIndicator.classList.toggle('active', vehicleState.leftIndicator);
    }
    if (digitalRightIndicator) {
        digitalRightIndicator.classList.toggle('active', vehicleState.rightIndicator);
    }
    
    // Icon Tray (icons dim when ignition is ON, glow when OFF like startup warnings)
    if (digitalAbsLight) {
        digitalAbsLight.classList.toggle('dim', bike.absEnabled || bike.ignition);
    }
    if (digitalWarningLight) {
        digitalWarningLight.classList.toggle('dim', bike.ignition);
    }
    if (digitalEngineLight) {
        digitalEngineLight.classList.toggle('dim', bike.ignition);
    }
    if (digitalHeadlightIcon) {
        if (vehicleState.highBeam) {
            digitalHeadlightIcon.classList.remove('dim');
            digitalHeadlightIcon.style.filter = 'brightness(1.5) drop-shadow(0 0 5px rgba(0, 212, 255, 0.8))';
        } else if (vehicleState.headlight) {
            digitalHeadlightIcon.classList.remove('dim');
            digitalHeadlightIcon.style.filter = 'none';
        } else {
            digitalHeadlightIcon.classList.add('dim');
            digitalHeadlightIcon.style.filter = 'none';
        }
    }
    
    // Fuel Segments (same logic as analog)
    updateDigitalFuelSegments();
}

// Ride Info Carousel Management
let currentCarouselIndex = 0;
const carouselScreens = document.querySelectorAll('.info-screen');
const carouselIndicators = document.querySelectorAll('.carousel-indicators .indicator');

// Realistic ride data
let rideData = {
    tripDistance: 24.3,
    avgSpeed: 42,
    maxSpeed: 87,
    tripTime: 35, // minutes
    avgFuel: 32.5,
    rangeLeft: 248,
    engineTemp: 87,
    batteryVoltage: 13.8,
    oilPressure: 'NORMAL',
    coolantTemp: 82,
    sideStand: 'UP',
    serviceKm: 1840,
    altitude: 1247,
    compass: 'NE',
    compassDeg: 45,
    incline: 3.2,
    rideTime: 134, // minutes
    elevation: 342,
    phoneBattery: 78,
    btStatus: 'CONNECTED',
    signalStrength: 4,
    missedCalls: 0,
    mediaStatus: 'Paused',
    gpsStatus: 'LOCKED'
};

function switchCarouselScreen(index) {
    carouselScreens.forEach((screen, i) => {
        screen.classList.toggle('active', i === index);
    });
    carouselIndicators.forEach((indicator, i) => {
        indicator.classList.toggle('active', i === index);
    });
    currentCarouselIndex = index;
}

function nextCarouselScreen() {
    currentCarouselIndex = (currentCarouselIndex + 1) % carouselScreens.length;
    switchCarouselScreen(currentCarouselIndex);
}

function prevCarouselScreen() {
    currentCarouselIndex = (currentCarouselIndex - 1 + carouselScreens.length) % carouselScreens.length;
    switchCarouselScreen(currentCarouselIndex);
}

// Update ride information displays
function updateRideInfo() {
    // Trip Information
    if (bike.ignition && bike.speed > 0) {
        rideData.tripDistance += bike.speed * 0.0001; // Increment based on speed
        rideData.tripTime += 0.016; // Increment in minutes
        rideData.maxSpeed = Math.max(rideData.maxSpeed, Math.round(bike.speed));
        
        // Calculate average speed
        if (rideData.tripTime > 0) {
            rideData.avgSpeed = Math.round(rideData.tripDistance / (rideData.tripTime / 60));
        }
        
        // Update range based on fuel
        rideData.rangeLeft = Math.round((bike.fuel / 100) * 15 * rideData.avgFuel); // 15L tank
    }
    
    // Engine temp varies with RPM
    rideData.engineTemp = Math.min(105, 75 + (bike.rpm / 9500) * 30 + Math.random() * 2);
    rideData.coolantTemp = rideData.engineTemp - 5;
    
    // Battery voltage (realistic range 12.5-14.5V)
    rideData.batteryVoltage = bike.ignition ? 13.5 + Math.random() * 0.6 : 12.6 + Math.random() * 0.2;
    
    // Compass changes slightly with turns
    if (vehicleState.leftIndicator) {
        rideData.compassDeg = (rideData.compassDeg - 0.5 + 360) % 360;
    } else if (vehicleState.rightIndicator) {
        rideData.compassDeg = (rideData.compassDeg + 0.5) % 360;
    }
    const compassDirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const compassIndex = Math.round(rideData.compassDeg / 45) % 8;
    rideData.compass = compassDirs[compassIndex];
    
    // Incline varies slightly
    rideData.incline = -5 + Math.random() * 10;
    
    // Altitude changes with distance
    rideData.altitude += (Math.random() - 0.5) * 2;
    rideData.elevation += (Math.random() - 0.5) * 0.5;
    
    // Update DOM elements
    const updates = [
        ['tripDistance', `${rideData.tripDistance.toFixed(1)} km`],
        ['avgSpeed', `${rideData.avgSpeed} km/h`],
        ['maxSpeed', `${rideData.maxSpeed} km/h`],
        ['tripTime', `${Math.floor(rideData.tripTime)} min`],
        ['avgFuel', `${rideData.avgFuel.toFixed(1)} km/l`],
        ['rangeLeft', `${rideData.rangeLeft} km`],
        ['engineTemp', `${Math.round(rideData.engineTemp)}°C`],
        ['batteryVoltage', `${rideData.batteryVoltage.toFixed(1)} V`],
        ['oilPressure', rideData.oilPressure],
        ['coolantTemp', `${Math.round(rideData.coolantTemp)}°C`],
        ['sideStand', bike.gear === 0 ? 'DOWN' : 'UP'],
        ['serviceKm', `${rideData.serviceKm} km`],
        ['altitude', `${Math.round(rideData.altitude)} m`],
        ['compass', `${rideData.compass} ${Math.round(rideData.compassDeg)}°`],
        ['incline', `${rideData.incline > 0 ? '+' : ''}${rideData.incline.toFixed(1)}°`],
        ['ambientTemp', `${ambientTemp.toFixed(0)}°C`],
        ['rideTime', `${Math.floor(rideData.rideTime / 60)}h ${Math.floor(rideData.rideTime % 60)}m`],
        ['elevation', `${rideData.elevation > 0 ? '+' : ''}${Math.round(rideData.elevation)} m`],
        ['phoneBattery', phoneConnected ? `${rideData.phoneBattery}%` : 'N/A'],
        ['btStatus', phoneConnected ? 'CONNECTED' : 'OFF'],
        ['signalStrength', phoneConnected ? `${rideData.signalStrength}/5` : 'N/A'],
        ['missedCalls', `${rideData.missedCalls} Missed`],
        ['mediaStatus', rideData.mediaStatus === 'Paused' ? '⏸ Paused' : '▶ Playing'],
        ['gpsStatus', phoneConnected ? 'LOCKED' : 'OFF']
    ];
    
    updates.forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    });
    
    // Phone battery drains slowly
    if (phoneConnected && Math.random() < 0.001) {
        rideData.phoneBattery = Math.max(0, rideData.phoneBattery - 1);
    }
}

// Update navigation (simulated turn-by-turn)
let navDistance = 500;
const navDirections = [
    { dist: 500, instruction: 'Turn Right on Main Street', arrow: '➡️' },
    { dist: 300, instruction: 'Continue Straight', arrow: '⬆️' },
    { dist: 150, instruction: 'Turn Left on Park Avenue', arrow: '⬅️' },
    { dist: 800, instruction: 'Keep Right at Fork', arrow: '↗️' }
];
let currentNavIndex = 0;

function updateNavigation() {
    if (!phoneConnected) return;
    
    const navDistanceEl = document.getElementById('navDistance');
    const navInstructionEl = document.getElementById('navInstruction');
    const navArrowEl = document.getElementById('navArrow');
    
    if (navDistanceEl && navInstructionEl && navArrowEl && bike.speed > 0) {
        // Decrease distance based on speed (roughly)
        navDistance -= bike.speed * 0.1;
        
        if (navDistance < 0) {
            // Move to next direction
            currentNavIndex = (currentNavIndex + 1) % navDirections.length;
            navDistance = navDirections[currentNavIndex].dist;
        }
        
        const current = navDirections[currentNavIndex];
        navDistanceEl.textContent = Math.round(navDistance) + ' m';
        navInstructionEl.textContent = current.instruction;
        navArrowEl.textContent = current.arrow;
    }
}

// Event Handlers
accelBtn.onpointerdown = () => { bike.setThrottle(1); };
accelBtn.onpointerup = () => { bike.setThrottle(0); };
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
gearUpBtn.onclick = () => bike.shiftUp();
gearDownBtn.onclick = () => bike.shiftDown();
leftTurnBtn.onclick = () => vehicleState.toggleIndicators('left');
rightTurnBtn.onclick = () => vehicleState.toggleIndicators('right');
hazardBtn.onclick = () => vehicleState.toggleIndicators('hazard');
toggleLightBtn.onclick = () => { vehicleState.headlight = !vehicleState.headlight; };
toggleHighBeamBtn.onclick = () => { vehicleState.highBeam = !vehicleState.highBeam; updateIndicators(); };

// Horn button
if (hornBtn) {
    hornBtn.onpointerdown = () => audioEngine.playHorn();
    hornBtn.onpointerup = () => audioEngine.stopHorn();
}

// Display mode toggle
let displayMode = 'analog'; // 'analog' or 'digital'
let phoneConnected = false; // Bluetooth/phone connection status

// Environmental/Ambient temperature (in Celsius)
let ambientTemp = 22; // Default ambient temperature
function updateTemperature() {
    // Display ambient temperature (static or can vary slightly for realism)
    // Optional: Add slight random variation to simulate real temperature sensor
    const variation = (Math.random() - 0.5) * 0.2; // ±0.1°C variation
    const displayTemp = ambientTemp + variation;
    
    // Update display
    if (temperatureEl) {
        temperatureEl.textContent = `${Math.round(displayTemp)}°C`;
    }
    
    // Update digital temperature
    if (digitalTemperature) {
        digitalTemperature.textContent = `${Math.round(displayTemp)}°C`;
    }
}

displayModeBtn.onclick = () => {
    // Only allow mode switch when bike is running
    if (!bike.ignition) {
        console.log('Cannot switch display mode - bike must be running');
        return;
    }
    
    displayMode = displayMode === 'analog' ? 'digital' : 'analog';
    displayModeBtn.textContent = displayMode === 'analog' ? '📊 ANALOG' : '🔢 DIGITAL';
    
    // Toggle display visibility with startup animation
    if (displayMode === 'digital') {
        analogDisplay.classList.add('hidden');
        digitalDisplay.classList.remove('hidden');
        // Add startup animation
        digitalDisplay.classList.add('startup-animation');
        setTimeout(() => {
            digitalDisplay.classList.remove('startup-animation');
        }, 800);
    } else {
        digitalDisplay.classList.add('hidden');
        analogDisplay.classList.remove('hidden');
        // Add startup animation for analog
        analogDisplay.classList.add('startup-animation');
        setTimeout(() => {
            analogDisplay.classList.remove('startup-animation');
        }, 800);
    }
    
    console.log(`Display mode: ${displayMode.toUpperCase()}`);
};

// Phone connection toggle
phoneConnectBtn.onclick = () => {
    phoneConnected = !phoneConnected;
    phoneConnectBtn.textContent = phoneConnected ? '📱 DISCONNECT' : '📱 CONNECT PHONE';
    
    // Toggle connection icons
    if (phoneConnected) {
        chainIcon.classList.add('hidden');
        networkIcon.classList.remove('hidden');
        
        // Show navigation area, hide carousel in digital mode
        const navigationArea = document.getElementById('navigationArea');
        const carouselArea = document.getElementById('rideInfoCarousel');
        if (navigationArea && carouselArea) {
            navigationArea.classList.add('visible');
            carouselArea.classList.add('hidden');
        }
    } else {
        chainIcon.classList.remove('hidden');
        networkIcon.classList.add('hidden');
        
        // Hide navigation area, show carousel
        const navigationArea = document.getElementById('navigationArea');
        const carouselArea = document.getElementById('rideInfoCarousel');
        if (navigationArea && carouselArea) {
            navigationArea.classList.remove('visible');
            carouselArea.classList.remove('hidden');
        }
    }
    
    console.log(`Phone ${phoneConnected ? 'connected' : 'disconnected'}`);
};

// Theme toggle (Light/Dark mode)
let isDarkMode = true;
themeToggleBtn.onclick = () => {
    isDarkMode = !isDarkMode;
    document.documentElement.classList.toggle('light-mode', !isDarkMode);
    themeToggleBtn.textContent = isDarkMode ? '☀️ LIGHT MODE' : '🌙 DARK MODE';
    console.log(`Theme: ${isDarkMode ? 'Dark' : 'Light'} mode`);
};

// Joystick center button also toggles theme
const joyCenterBtn = document.getElementById('joyCenterTheme');
if (joyCenterBtn) {
    joyCenterBtn.onclick = () => themeToggleBtn.click();
}

// Joystick left button cycles through ride info carousel OR toggles nav/carousel
const joyLeftBtn = document.querySelector('.joy-left');
if (joyLeftBtn) {
    joyLeftBtn.onclick = () => {
        if (displayMode === 'digital') {
            if (phoneConnected) {
                // Toggle between navigation and carousel
                const navigationArea = document.getElementById('navigationArea');
                const carouselArea = document.getElementById('rideInfoCarousel');
                if (navigationArea && carouselArea) {
                    const navVisible = navigationArea.classList.contains('visible');
                    if (navVisible) {
                        navigationArea.classList.remove('visible');
                        carouselArea.classList.remove('hidden');
                    } else {
                        navigationArea.classList.add('visible');
                        carouselArea.classList.add('hidden');
                    }
                }
            } else {
                // Just cycle through carousel screens
                nextCarouselScreen();
            }
        }
    };
}

// Carousel indicator click handlers
carouselIndicators.forEach((indicator, index) => {
    indicator.onclick = () => switchCarouselScreen(index);
});

// Rider mode buttons
modeEcoBtn.onclick = () => {
    bike.setRiderMode('ECO');
    modeEcoBtn.classList.add('active');
    modePerfBtn.classList.remove('active');
    if (performanceIcon) {
        performanceIcon.classList.add('hidden');
    }
};
modePerfBtn.onclick = () => {
    bike.setRiderMode('PERFORMANCE');
    modePerfBtn.classList.add('active');
    modeEcoBtn.classList.remove('active');
    if (performanceIcon) {
        performanceIcon.classList.remove('hidden');
    }
};

ignitionBtn.onclick = () => {
    bike.toggleIgnition();
    ignitionBtn.classList.toggle('on', bike.ignition);
    ignitionBtn.classList.toggle('off', !bike.ignition);
    
    // Update button text
    const ignitionText = ignitionBtn.querySelector('.ignition-text');
    if (ignitionText) {
        ignitionText.textContent = bike.ignition ? 'STOP' : 'START';
    }
    
    if (bike.ignition) {
        audioEngine.startEngine();
        // Refresh fuel segments on startup
        updateFuelSegments();
        updateDigitalFuelSegments();
    } else {
        audioEngine.stopEngine();
    }
};
tripResetBtn.onclick = () => bike.resetTrip();

// Keyboard controls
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
    if (e.code === 'Comma' || e.code === 'Period') { // < > keys for gear shifts
        if (e.code === 'Period') bike.shiftUp();    // > key (Shift + .)
        if (e.code === 'Comma') bike.shiftDown();   // < key (Shift + ,)
    }
    if (e.code === 'ArrowUp') bike.shiftUp();     // Keep arrow keys as backup
    if (e.code === 'ArrowDown') bike.shiftDown(); // Keep arrow keys as backup
    if (e.code === 'KeyQ') vehicleState.toggleIndicators('left');
    if (e.code === 'KeyE') vehicleState.toggleIndicators('right');
    if (e.code === 'KeyL') { vehicleState.headlight = !vehicleState.headlight; updateIndicators(); }
    if (e.code === 'KeyH') { vehicleState.highBeam = !vehicleState.highBeam; updateIndicators(); }
    if (e.code === 'KeyB') audioEngine.playHorn(); // Horn key
    if (e.code === 'Digit1') modeEcoBtn.click(); // ECO mode
    if (e.code === 'Digit2') modePerfBtn.click(); // PERFORMANCE mode
    if (e.code === 'KeyM') displayModeBtn.click(); // Toggle display mode
    if (e.code === 'KeyT') themeToggleBtn.click(); // Toggle light/dark theme
    if (e.code === 'ArrowLeft') { // Cycle carousel or toggle nav/info
        if (displayMode === 'digital') {
            joyLeftBtn.click();
        }
    }
    if (e.code === 'KeyI' || e.code === 'Space') {
        bike.toggleIgnition();
        ignitionBtn.classList.toggle('on', bike.ignition);
        ignitionBtn.classList.toggle('off', !bike.ignition);
        if (bike.ignition) {
            audioEngine.startEngine();
        } else {
            audioEngine.stopEngine();
        }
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
    if (e.code === 'KeyB') audioEngine.stopHorn(); // Stop horn when B is released
});

// Rendering functions
function updateSpeedArc() {
    // Frame 7 has static gauge design - no dynamic arc fill needed
    return;
}

function updateFuelSegments() {
    // Activate fuel segments based on fuel level (0-100%, 4 segments)
    const activeSegments = Math.ceil((bike.fuel / 100) * 4);
    
    fuelSegments.forEach((segment, index) => {
        const isActive = index < activeSegments;
        segment.classList.toggle('active', isActive);
        
        // First segment (data-segment="0") is ALWAYS red (low fuel indicator)
        if (index === 0) {
            segment.style.fill = '#FF3535';
        }
    });
}

function updateIndicators() {
    // Gauge glow removed - keeping it clean
    
    leftIndicatorEl.classList.toggle('active', vehicleState.leftIndicator);
    rightIndicatorEl.classList.toggle('active', vehicleState.rightIndicator);
    
    // All bottom icons (ABS, fuel, engine, headlight) bright on ignition in neutral, dim after 1st gear
    const shouldBrighten = bike.ignition && bike.gear === 0;
    
    // ABS icon
    if (absLightEl) {
        if (shouldBrighten) {
            absLightEl.classList.add('bright');
            absLightEl.classList.remove('dim');
        } else {
            absLightEl.classList.remove('bright');
            absLightEl.classList.add('dim');
        }
    }
    
    // Warning light icon
    if (warningLightEl) {
        if (shouldBrighten) {
            warningLightEl.classList.add('bright');
            warningLightEl.classList.remove('dim');
        } else {
            warningLightEl.classList.remove('bright');
            warningLightEl.classList.add('dim');
        }
    }
    
    // Engine icon
    if (engineLightEl) {
        if (shouldBrighten) {
            engineLightEl.classList.add('bright');
            engineLightEl.classList.remove('dim');
        } else {
            engineLightEl.classList.remove('bright');
            engineLightEl.classList.add('dim');
        }
    }
    
    // Headlight icon - glows when headlight is on, otherwise follows same rule as others
    if (headlightIconEl) {
        if (vehicleState.headlight) {
            headlightIconEl.classList.add('bright');
            headlightIconEl.classList.remove('dim');
        } else if (shouldBrighten) {
            headlightIconEl.classList.add('bright');
            headlightIconEl.classList.remove('dim');
        } else {
            headlightIconEl.classList.remove('bright');
            headlightIconEl.classList.add('dim');
        }
    }
}

function updateClock() {
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    clockEl.textContent = `${hours}:${minutes}`;
    
    // Update digital clock
    if (digitalClock) {
        digitalClock.textContent = `${hours}:${minutes}`;
    }
}

function render() {
    if (!bike.ignition) {
        speedValue.textContent = '--';
        gearDisplay.textContent = '--';
        gearDisplay.classList.remove('neutral');
    } else {
        // Use displaySpeed for smoother visual counter
        // Format with leading spaces for right alignment (max 3 digits)
        const speed = Math.round(bike.displaySpeed);
        speedValue.textContent = speed.toString().padStart(3, ' ');
        gearDisplay.textContent = bike.gear === 0 ? 'N' : bike.gear;
        
        // Color coding for gear display based on RPM and gear
        gearDisplay.classList.remove('neutral', 'redline');
        if (bike.gear === 0) {
            gearDisplay.classList.add('neutral'); // Green for neutral
        } else if (bike.rpm > 7500) {
            gearDisplay.classList.add('redline'); // Red for high RPM
        }
        // Otherwise stays cyan (default CSS color)
    }
    
    odoValue.textContent = bike.odo.toFixed(1);
    
    updateFuelSegments();
    updateSpeedArc();
    updateIndicators();
    updateRPMNeedle();
    updateTemperature();
    updateDigitalDisplay();
    updateNavigation();
    updateRideInfo();
}

// Animation loop
let lastTime = performance.now();
let previousSpeed = 0;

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

// Start everything
setInterval(updateClock, 1000);
updateClock();

// Set PERFORMANCE mode as default and highlight button
modePerfBtn.classList.add('active');

requestAnimationFrame(loop);
