/**
 * Simple Gesture Controller v5 - TWO HAND CONTROL + TURN SIGNALS
 * 
 * RIGHT HAND - Engine Control:
 *   IGNITION (☝️ 1 finger): Index only, hold 2s to toggle
 *   THROTTLE (✊ fist): All fingers curled, hold to accelerate
 *   BRAKE (👉 gun): Index + Middle + Thumb out, hold to brake
 * 
 * LEFT HAND - Gear & Signal Control:
 *   GEAR UP (👉 gun): Index + Middle + Thumb out = shift up
 *   GEAR DOWN (4️⃣ four): 4 fingers up, thumb TUCKED = shift down
 *   LEFT SIGNAL (👈): 1 finger + thumb pointing LEFT
 *   RIGHT SIGNAL (👉): 1 finger + thumb pointing RIGHT
 * 
 * Features:
 *   - 1.5s calibration when hand enters frame
 *   - 8 frame stability required
 *   - 1.5s gear shift cooldown
 */

class SimpleGestureController {
    constructor() {
        this.enabled = false;
        this.hands = null;
        this.camera = null;
        
        // UI Elements
        this.video = null;
        this.canvas = null;
        this.canvasCtx = null;
        
        // Gesture state with stability tracking
        this.gestureState = {
            gesture: 'NONE',
            startTime: 0,
            confirmed: false,
            stableCount: 0,      // How many frames gesture has been stable
            lastGesture: 'NONE'
        };
        
        // Throttle state with gear integration
        this.currentThrottle = 0;
        this.currentGear = 0;           // 0 = N, 1-6 = gears
        this.lastUpdateTime = 0;
        this.isThrottling = false;
        
        // Throttle config per gear (max % throttle allowed)
        this.gearMaxThrottle = {
            0: 20,    // Neutral - just idle rev
            1: 40,    // 1st gear - slow
            2: 55,    // 2nd gear
            3: 70,    // 3rd gear
            4: 85,    // 4th gear
            5: 95,    // 5th gear
            6: 100    // 6th gear - full power
        };
        
        // Throttle rates
        this.throttleAccelRate = 35;    // % per second when holding throttle
        this.throttleDecayRate = 25;    // % per second when not throttling
        this.brakeRate = 60;            // % per second when braking (faster than decay)
        this.isBraking = false;
        
        // Config
        this.ignitionHoldTime = 2000;   // 2 seconds for ignition
        this.stabilityThreshold = 8;    // Frames of stability before action (increased for smoothness)
        this.cooldownUntil = 0;
        this.cooldownTime = 1500;
        
        // Hand calibration (settling time when hand enters)
        this.calibrationTime = 1500;    // 1.5 seconds to settle
        this.rightHandEntryTime = 0;
        this.leftHandEntryTime = 0;
        this.rightHandCalibrated = false;
        this.leftHandCalibrated = false;
        
        // Finger state for debug (per hand)
        this.fingerStates = [];       // Current hand being processed
        this.rightHandFingerStates = [];
        this.leftHandFingerStates = [];
        
        // Left hand gesture state
        this.leftGestureState = {
            gesture: 'NONE',
            stableCount: 0,
            lastGesture: 'NONE',
            cooldownUntil: 0
        };
        this.gearShiftCooldown = 1500;  // 1.5s between gear shifts (smoother)
        this.signalCooldown = 500;       // 500ms between signal toggles
        this.signalCooldownUntil = 0;
        
        // Callbacks
        this.onIgnition = null;
        this.onThrottleChange = null;
        this.onBrake = null;
        this.onGearUp = null;
        this.onGearDown = null;
        this.onLeftSignal = null;
        this.onRightSignal = null;
        
        // Listen for gear changes
        this.setupGearListener();
    }
    
    setupGearListener() {
        // Poll for gear changes from the bike sim
        setInterval(() => {
            if (window.bikeSim && window.bikeSim.gear !== undefined) {
                const newGear = window.bikeSim.gear;
                if (newGear !== this.currentGear) {
                    console.log(`[GESTURE] Gear changed: ${this.currentGear} -> ${newGear}`);
                    this.currentGear = newGear;
                    // Reset throttle on gear change
                    this.currentThrottle = 0;
                    if (this.onThrottleChange) {
                        this.onThrottleChange(0);
                    }
                }
            }
        }, 100);
    }
    
    async initialize(videoElement, canvasElement) {
        this.video = videoElement;
        this.canvas = canvasElement;
        this.canvasCtx = canvasElement.getContext('2d');
        this.lastUpdateTime = performance.now();
        
        try {
            this.hands = new Hands({
                locateFile: (file) => {
                    return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
                }
            });
            
            this.hands.setOptions({
                maxNumHands: 2,
                modelComplexity: 1,
                minDetectionConfidence: 0.7,
                minTrackingConfidence: 0.6
            });
            
            this.hands.onResults((results) => this.onResults(results));
            
            this.camera = new Camera(this.video, {
                onFrame: async () => {
                    if (this.enabled) {
                        await this.hands.send({ image: this.video });
                    }
                },
                width: 320,
                height: 200
            });
            
            await this.camera.start();
            this.enabled = true;
            
            console.log('[GESTURE] Controller v3 initialized - RELIABLE FINGER COUNTING');
            return true;
            
        } catch (error) {
            console.error('[GESTURE] Initialization failed:', error);
            return false;
        }
    }
    
    stop() {
        this.enabled = false;
        if (this.camera) {
            this.camera.stop();
        }
    }
    
    onResults(results) {
        const now = performance.now();
        const deltaTime = (now - this.lastUpdateTime) / 1000;
        this.lastUpdateTime = now;
        
        // Clear and draw mirrored camera feed
        this.canvasCtx.save();
        this.canvasCtx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.canvasCtx.scale(-1, 1);
        this.canvasCtx.drawImage(results.image, -this.canvas.width, 0, this.canvas.width, this.canvas.height);
        this.canvasCtx.scale(-1, 1);
        
        let rightHandDetected = false;
        let leftHandDetected = false;
        let rightFingerCount = -1;
        let leftFingerCount = -1;
        let rightGesture = 'NONE';
        let leftGesture = 'NONE';
        let rightCalibrating = false;
        let leftCalibrating = false;
        
        // Process all detected hands
        if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
            for (let i = 0; i < results.multiHandLandmarks.length; i++) {
                const landmarks = results.multiHandLandmarks[i];
                const handedness = results.multiHandedness[i].label;
                // MediaPipe reports mirrored, so Left = right hand, Right = left hand
                const actualHand = handedness === 'Left' ? 'right' : 'left';
                
                // Draw hand skeleton
                this.drawHand(landmarks, actualHand);
                
                // Count fingers
                const fingerCount = this.countFingersRobust(landmarks);
                
                if (actualHand === 'right') {
                    rightHandDetected = true;
                    rightFingerCount = fingerCount;
                    this.rightHandFingerStates = [...this.fingerStates];
                    
                    // Handle calibration for right hand
                    if (!this.rightHandCalibrated) {
                        if (this.rightHandEntryTime === 0) {
                            this.rightHandEntryTime = now;
                            console.log('[GESTURE] Right hand entered - calibrating...');
                        }
                        if (now - this.rightHandEntryTime >= this.calibrationTime) {
                            this.rightHandCalibrated = true;
                            console.log('[GESTURE] Right hand calibrated!');
                        } else {
                            rightCalibrating = true;
                        }
                    }
                    
                    // Draw finger count for right hand
                    this.drawFingerCount(landmarks, fingerCount, 'right', rightCalibrating);
                    
                    // Only process gestures if calibrated
                    if (this.rightHandCalibrated) {
                        // Determine RIGHT HAND gesture
                        if (fingerCount === 0) {
                            rightGesture = 'THROTTLE';
                        } else if (fingerCount === 1) {
                            rightGesture = 'IGNITION';
                        } else if (this.isBrakeGesture()) {
                            rightGesture = 'BRAKE';
                        } else {
                            rightGesture = 'OPEN';
                        }
                    }
                } else {
                    leftHandDetected = true;
                    leftFingerCount = fingerCount;
                    this.leftHandFingerStates = [...this.fingerStates];
                    
                    // Handle calibration for left hand
                    if (!this.leftHandCalibrated) {
                        if (this.leftHandEntryTime === 0) {
                            this.leftHandEntryTime = now;
                            console.log('[GESTURE] Left hand entered - calibrating...');
                        }
                        if (now - this.leftHandEntryTime >= this.calibrationTime) {
                            this.leftHandCalibrated = true;
                            console.log('[GESTURE] Left hand calibrated!');
                        } else {
                            leftCalibrating = true;
                        }
                    }
                    
                    // Draw finger count for left hand
                    this.drawFingerCount(landmarks, fingerCount, 'left', leftCalibrating);
                    
                    // Only process gestures if calibrated
                    if (this.leftHandCalibrated) {
                        // Determine LEFT HAND gesture (gear + signals)
                        const thumbDir = this.getThumbDirection(landmarks);
                        
                        if (this.isGearUpGesture()) {
                            leftGesture = 'GEAR_UP';
                        } else if (this.isGearDownGesture()) {
                            // 4 fingers + thumb tucked
                            leftGesture = 'GEAR_DOWN';
                        } else if (fingerCount === 2 && this.isSignalGesture()) {
                            // 1 finger (index) + thumb out in direction
                            if (thumbDir === 'LEFT') {
                                leftGesture = 'SIGNAL_LEFT';
                            } else if (thumbDir === 'RIGHT') {
                                leftGesture = 'SIGNAL_RIGHT';
                            }
                        } else {
                            leftGesture = 'OPEN';
                        }
                    }
                }
            }
        }
        
        // Reset calibration if hand leaves
        if (!rightHandDetected) {
            this.rightHandCalibrated = false;
            this.rightHandEntryTime = 0;
        }
        if (!leftHandDetected) {
            this.leftHandCalibrated = false;
            this.leftHandEntryTime = 0;
        }
        
        // Process RIGHT hand gestures (throttle, brake, ignition)
        if (rightHandDetected && this.rightHandCalibrated) {
            this.processRightHandGestures(rightGesture, now, deltaTime);
        } else if (!rightHandDetected) {
            this.processThrottleDecay(deltaTime);
            this.gestureState.gesture = 'NONE';
            this.gestureState.stableCount = 0;
        }
        
        // Process LEFT hand gestures (gear up/down, signals)
        if (leftHandDetected && this.leftHandCalibrated) {
            this.processLeftHandGestures(leftGesture, now);
        } else if (!leftHandDetected) {
            this.leftGestureState.gesture = 'NONE';
            this.leftGestureState.stableCount = 0;
        }
        
        this.canvasCtx.restore();
        
        this.updateUI(rightHandDetected, leftHandDetected, rightFingerCount, leftFingerCount, rightGesture, leftGesture);
    }
    
    /**
     * Check if LEFT hand is making gear up gesture (gun shape)
     * Index + Middle UP, Ring + Pinky DOWN, Thumb OUT
     */
    isGearUpGesture() {
        if (this.fingerStates.length < 5) return false;
        
        const index = this.fingerStates[0];
        const middle = this.fingerStates[1];
        const ring = this.fingerStates[2];
        const pinky = this.fingerStates[3];
        const thumb = this.fingerStates[4];
        
        // Gear Up = index UP + middle UP + ring DOWN + pinky DOWN + thumb OUT
        return index.extended && 
               middle.extended && 
               !ring.extended && 
               !pinky.extended && 
               thumb.extended;
    }
    
    /**
     * Check if LEFT hand is making gear down gesture
     * 4 fingers UP (index, middle, ring, pinky), Thumb TUCKED (not extended)
     */
    isGearDownGesture() {
        if (this.fingerStates.length < 5) return false;
        
        const index = this.fingerStates[0];
        const middle = this.fingerStates[1];
        const ring = this.fingerStates[2];
        const pinky = this.fingerStates[3];
        const thumb = this.fingerStates[4];
        
        // Gear Down = index UP + middle UP + ring UP + pinky UP + thumb TUCKED
        return index.extended && 
               middle.extended && 
               ring.extended && 
               pinky.extended && 
               !thumb.extended;
    }
    
    /**
     * Check if making turn signal gesture
     * Index finger UP only (1 finger) + thumb extended in a direction
     */
    isSignalGesture() {
        if (this.fingerStates.length < 5) return false;
        
        const index = this.fingerStates[0];
        const middle = this.fingerStates[1];
        const ring = this.fingerStates[2];
        const pinky = this.fingerStates[3];
        const thumb = this.fingerStates[4];
        
        // Signal = index UP + middle DOWN + ring DOWN + pinky DOWN + thumb OUT
        return index.extended && 
               !middle.extended && 
               !ring.extended && 
               !pinky.extended && 
               thumb.extended;
    }
    
    /**
     * Get thumb direction (LEFT or RIGHT) based on thumb tip position
     * relative to the hand center
     */
    getThumbDirection(landmarks) {
        const thumbTip = landmarks[4];
        const wrist = landmarks[0];
        const indexMCP = landmarks[5];
        const pinkyMCP = landmarks[17];
        
        // Hand center (average of knuckles)
        const handCenterX = (indexMCP.x + pinkyMCP.x) / 2;
        
        // In mirrored view: thumb tip X > hand center = pointing LEFT (toward body)
        // thumb tip X < hand center = pointing RIGHT (away from body)
        const diff = thumbTip.x - handCenterX;
        
        if (Math.abs(diff) < 0.05) return 'CENTER'; // Too close to center
        
        // Remember: view is mirrored
        return diff > 0 ? 'LEFT' : 'RIGHT';
    }
    
    /**
     * ROBUST finger counting using Y-position comparison
     * A finger is extended if its TIP is ABOVE (lower Y) its PIP joint
     */
    countFingersRobust(landmarks) {
        this.fingerStates = [];
        let count = 0;
        
        // For each finger, check if TIP.y < PIP.y (tip is above pip = extended)
        // Using significant margin to avoid false positives
        
        const fingers = [
            { name: 'index', tip: 8, pip: 6 },
            { name: 'middle', tip: 12, pip: 10 },
            { name: 'ring', tip: 16, pip: 14 },
            { name: 'pinky', tip: 20, pip: 18 }
        ];
        
        for (const finger of fingers) {
            const tip = landmarks[finger.tip];
            const pip = landmarks[finger.pip];
            const mcp = landmarks[finger.tip - 3]; // MCP joint
            
            // Finger is extended if tip is significantly above PIP
            // Use hand size for adaptive threshold
            const handHeight = Math.abs(landmarks[0].y - landmarks[9].y);
            const threshold = handHeight * 0.15; // 15% of hand height margin
            
            const isExtended = tip.y < (pip.y - threshold);
            
            this.fingerStates.push({
                name: finger.name,
                extended: isExtended,
                tipY: tip.y.toFixed(3),
                pipY: pip.y.toFixed(3)
            });
            
            if (isExtended) {
                count++;
            }
        }
        
        // Thumb detection (uses X position due to different orientation)
        const thumbTip = landmarks[4];
        const thumbIP = landmarks[3];
        const thumbMCP = landmarks[2];
        const indexMCP = landmarks[5];
        
        // For thumb, check if it's extended away from palm
        // Thumb is out if tip is far from index MCP (in X direction)
        const thumbExtension = Math.abs(thumbTip.x - indexMCP.x);
        const handWidth = Math.abs(landmarks[5].x - landmarks[17].x);
        
        const thumbExtended = thumbExtension > handWidth * 0.6;
        
        this.fingerStates.push({
            name: 'thumb',
            extended: thumbExtended,
            extension: thumbExtension.toFixed(3)
        });
        
        if (thumbExtended) {
            count++;
        }
        
        return count;
    }
    
    /**
     * Check if the current gesture is BRAKE:
     * Index + Middle fingers up, Ring + Pinky down, Thumb out
     * Like a "gun" pointing at camera ✌️+👍
     */
    isBrakeGesture() {
        if (this.fingerStates.length < 5) return false;
        
        const index = this.fingerStates[0];   // index
        const middle = this.fingerStates[1];  // middle
        const ring = this.fingerStates[2];    // ring
        const pinky = this.fingerStates[3];   // pinky
        const thumb = this.fingerStates[4];   // thumb
        
        // Brake = index UP + middle UP + ring DOWN + pinky DOWN + thumb OUT
        return index.extended && 
               middle.extended && 
               !ring.extended && 
               !pinky.extended && 
               thumb.extended;
    }
    
    drawHand(landmarks, handType) {
        const color = handType === 'right' ? '#ff8800' : '#00ff88';
        const width = this.canvas.width;
        const height = this.canvas.height;
        
        const connections = [
            [0, 1], [1, 2], [2, 3], [3, 4],
            [0, 5], [5, 6], [6, 7], [7, 8],
            [0, 9], [9, 10], [10, 11], [11, 12],
            [0, 13], [13, 14], [14, 15], [15, 16],
            [0, 17], [17, 18], [18, 19], [19, 20],
            [5, 9], [9, 13], [13, 17]
        ];
        
        this.canvasCtx.strokeStyle = color;
        this.canvasCtx.lineWidth = 2;
        
        for (const [i, j] of connections) {
            const p1 = landmarks[i];
            const p2 = landmarks[j];
            this.canvasCtx.beginPath();
            this.canvasCtx.moveTo((1 - p1.x) * width, p1.y * height);
            this.canvasCtx.lineTo((1 - p2.x) * width, p2.y * height);
            this.canvasCtx.stroke();
        }
        
        // Color fingertips based on extension state
        const tipIndices = [4, 8, 12, 16, 20];
        const fingerNames = ['thumb', 'index', 'middle', 'ring', 'pinky'];
        
        for (let i = 0; i < landmarks.length; i++) {
            const lm = landmarks[i];
            this.canvasCtx.beginPath();
            this.canvasCtx.arc((1 - lm.x) * width, lm.y * height, 3, 0, 2 * Math.PI);
            
            // Highlight fingertips with color based on state
            const tipIndex = tipIndices.indexOf(i);
            if (tipIndex >= 0 && this.fingerStates[tipIndex]) {
                this.canvasCtx.fillStyle = this.fingerStates[tipIndex].extended ? '#00ff00' : '#ff0000';
                this.canvasCtx.arc((1 - lm.x) * width, lm.y * height, 5, 0, 2 * Math.PI);
            } else {
                this.canvasCtx.fillStyle = color;
            }
            this.canvasCtx.fill();
        }
    }
    
    drawFingerCount(landmarks, count, hand = 'right', isCalibrating = false) {
        const wrist = landmarks[0];
        const x = (1 - wrist.x) * this.canvas.width;
        const y = wrist.y * this.canvas.height + 30;
        
        // Big finger count display
        this.canvasCtx.font = 'bold 24px Arial';
        this.canvasCtx.textAlign = 'center';
        
        let emoji = '✋';
        let label = '';
        let bgColor = 'rgba(0,0,0,0.7)';
        
        // Show calibrating state
        if (isCalibrating) {
            emoji = '⏳';
            label = 'CALIBRATING';
            bgColor = 'rgba(255,200,0,0.8)';
        } else if (hand === 'right') {
            // RIGHT HAND - Engine control
            const isBrake = this.isBrakeGesture();
            
            if (count === 0) {
                emoji = '✊';
                label = 'THROTTLE';
                bgColor = 'rgba(255,68,0,0.8)';
            } else if (count === 1) {
                emoji = '☝️';
                label = 'IGNITION';
                bgColor = 'rgba(0,255,136,0.8)';
            } else if (isBrake) {
                emoji = '🛑';
                label = 'BRAKE';
                bgColor = 'rgba(255,0,0,0.9)';
            } else {
                emoji = count >= 5 ? '🖐️' : `${count}`;
                label = '';
                bgColor = 'rgba(100,100,100,0.7)';
            }
        } else {
            // LEFT HAND - Gear + Signal control
            const isGearUp = this.isGearUpGesture();
            const isGearDown = this.isGearDownGesture();
            const isSignal = this.isSignalGesture();
            
            if (isGearUp) {
                emoji = '⬆️';
                label = 'GEAR UP';
                bgColor = 'rgba(0,150,255,0.9)';
            } else if (isGearDown) {
                emoji = '⬇️';
                label = 'GEAR DOWN';
                bgColor = 'rgba(255,150,0,0.9)';
            } else if (isSignal) {
                // Check thumb direction for signal
                // We need landmarks to check direction, but we only have fingerStates here
                // The actual direction will be determined in onResults
                emoji = '🔄';
                label = 'SIGNAL';
                bgColor = 'rgba(255,200,0,0.9)';
            } else {
                emoji = count >= 0 ? `${count}` : '?';
                label = '';
                bgColor = 'rgba(100,100,100,0.7)';
            }
        }
        
        // Draw background pill
        const textWidth = 90;
        this.canvasCtx.fillStyle = bgColor;
        this.canvasCtx.beginPath();
        this.canvasCtx.roundRect(x - textWidth/2, y - 22, textWidth, 44, 8);
        this.canvasCtx.fill();
        
        // Draw hand indicator
        this.canvasCtx.font = 'bold 8px Arial';
        this.canvasCtx.fillStyle = 'rgba(255,255,255,0.6)';
        this.canvasCtx.fillText(hand.toUpperCase(), x, y - 12);
        
        // Draw emoji
        this.canvasCtx.font = 'bold 20px Arial';
        this.canvasCtx.fillStyle = '#fff';
        this.canvasCtx.fillText(emoji, x, y + 6);
        
        // Draw label
        this.canvasCtx.font = 'bold 9px Arial';
        this.canvasCtx.fillText(label, x, y + 18);
    }
    
    processRightHandGestures(detectedGesture, now, deltaTime) {
        const inCooldown = now < this.cooldownUntil;
        
        // Track gesture stability
        if (detectedGesture === this.gestureState.lastGesture) {
            this.gestureState.stableCount++;
        } else {
            this.gestureState.stableCount = 0;
        }
        this.gestureState.lastGesture = detectedGesture;
        
        // Only act on stable gestures (3+ frames of same gesture)
        const isStable = this.gestureState.stableCount >= this.stabilityThreshold;
        
        // IGNITION (1 finger) - needs stability and hold time
        if (detectedGesture === 'IGNITION' && isStable && !inCooldown) {
            this.isThrottling = false;
            this.processThrottleDecay(deltaTime);
            
            if (this.gestureState.gesture !== 'IGNITION') {
                this.gestureState.gesture = 'IGNITION';
                this.gestureState.startTime = now;
                this.gestureState.confirmed = false;
                console.log('[GESTURE] Ignition started - hold 2s');
            } else if (!this.gestureState.confirmed) {
                const elapsed = now - this.gestureState.startTime;
                if (elapsed >= this.ignitionHoldTime) {
                    this.gestureState.confirmed = true;
                    this.cooldownUntil = now + this.cooldownTime;
                    console.log('[GESTURE] IGNITION CONFIRMED!');
                    
                    if (this.onIgnition) {
                        this.onIgnition();
                    }
                    
                    const preview = document.getElementById('gesturePreview');
                    if (preview) {
                        preview.classList.add('confirmed');
                        setTimeout(() => preview.classList.remove('confirmed'), 500);
                    }
                }
            }
        }
        // THROTTLE (0 fingers / fist) - needs stability
        else if (detectedGesture === 'THROTTLE' && isStable) {
            this.isThrottling = true;
            this.isBraking = false;
            this.gestureState.gesture = 'NONE';
            this.gestureState.confirmed = false;
            
            // Get max throttle for current gear
            const maxThrottle = this.gearMaxThrottle[this.currentGear] || 100;
            
            // Accelerate up to gear's max
            this.currentThrottle = Math.min(
                maxThrottle, 
                this.currentThrottle + this.throttleAccelRate * deltaTime
            );
            
            if (this.onThrottleChange) {
                this.onThrottleChange(this.currentThrottle / 100);
            }
        }
        // BRAKE (index + middle + thumb) - needs stability
        else if (detectedGesture === 'BRAKE' && isStable) {
            this.isThrottling = false;
            this.isBraking = true;
            this.gestureState.gesture = 'NONE';
            this.gestureState.confirmed = false;
            
            // Brake - decrease throttle faster than decay
            this.currentThrottle = Math.max(0, this.currentThrottle - this.brakeRate * deltaTime);
            
            if (this.onThrottleChange) {
                this.onThrottleChange(this.currentThrottle / 100);
            }
            
            // Also trigger brake callback for visual feedback
            if (this.onBrake) {
                this.onBrake(true);
            }
        }
        // OPEN or unstable - decay throttle
        else {
            this.isThrottling = false;
            this.isBraking = false;
            this.processThrottleDecay(deltaTime);
            
            // Turn off brake indicator
            if (this.onBrake) {
                this.onBrake(false);
            }
            
            // Reset ignition if gesture changed
            if (this.gestureState.gesture === 'IGNITION' && !this.gestureState.confirmed) {
                if (detectedGesture !== 'IGNITION') {
                    console.log('[GESTURE] Ignition cancelled - gesture changed');
                    this.gestureState.gesture = 'NONE';
                    this.gestureState.confirmed = false;
                }
            }
        }
    }
    
    processThrottleDecay(deltaTime) {
        if (!this.isThrottling && this.currentThrottle > 0) {
            this.currentThrottle = Math.max(0, this.currentThrottle - this.throttleDecayRate * deltaTime);
            
            if (this.onThrottleChange) {
                this.onThrottleChange(this.currentThrottle / 100);
            }
        }
    }
    
    /**
     * Process LEFT hand gestures for gear and signal control
     */
    processLeftHandGestures(detectedGesture, now) {
        const inGearCooldown = now < this.leftGestureState.cooldownUntil;
        const inSignalCooldown = now < this.signalCooldownUntil;
        
        // Track gesture stability
        if (detectedGesture === this.leftGestureState.lastGesture) {
            this.leftGestureState.stableCount++;
        } else {
            this.leftGestureState.stableCount = 0;
        }
        this.leftGestureState.lastGesture = detectedGesture;
        
        // Only act on stable gestures (8+ frames)
        const isStable = this.leftGestureState.stableCount >= this.stabilityThreshold;
        
        // GEAR UP (gun shape with left hand)
        if (detectedGesture === 'GEAR_UP' && isStable && !inGearCooldown) {
            console.log('[GESTURE] GEAR UP!');
            this.leftGestureState.cooldownUntil = now + this.gearShiftCooldown;
            
            if (this.onGearUp) {
                this.onGearUp();
            }
        }
        // GEAR DOWN (4 fingers + thumb tucked)
        else if (detectedGesture === 'GEAR_DOWN' && isStable && !inGearCooldown) {
            console.log('[GESTURE] GEAR DOWN!');
            this.leftGestureState.cooldownUntil = now + this.gearShiftCooldown;
            
            if (this.onGearDown) {
                this.onGearDown();
            }
        }
        // LEFT SIGNAL (1 finger + thumb pointing left)
        else if (detectedGesture === 'SIGNAL_LEFT' && isStable && !inSignalCooldown) {
            console.log('[GESTURE] LEFT SIGNAL!');
            this.signalCooldownUntil = now + this.signalCooldown;
            
            if (this.onLeftSignal) {
                this.onLeftSignal();
            }
        }
        // RIGHT SIGNAL (1 finger + thumb pointing right)
        else if (detectedGesture === 'SIGNAL_RIGHT' && isStable && !inSignalCooldown) {
            console.log('[GESTURE] RIGHT SIGNAL!');
            this.signalCooldownUntil = now + this.signalCooldown;
            
            if (this.onRightSignal) {
                this.onRightSignal();
            }
        }
    }
    
    updateUI(rightHandDetected, leftHandDetected, rightFingerCount, leftFingerCount, rightGesture, leftGesture) {
        const detectionEl = document.getElementById('gestureDetection');
        const detectionText = document.getElementById('detectionText');
        const detectionIcon = document.querySelector('.detection-icon');
        const progressContainer = document.getElementById('gestureProgress');
        const progressFill = document.getElementById('progressFill');
        const progressText = document.getElementById('progressText');
        
        if (!detectionEl) return;
        
        detectionEl.classList.remove('detected', 'gesture-ready', 'throttle-active', 'brake-active', 'gear-active');
        
        const maxThrottle = this.gearMaxThrottle[this.currentGear] || 100;
        const gearText = this.currentGear === 0 ? 'N' : this.currentGear.toString();
        const isRightStable = this.gestureState.stableCount >= this.stabilityThreshold;
        const isLeftStable = this.leftGestureState.stableCount >= this.stabilityThreshold;
        
        // Build status text showing both hands
        let statusParts = [];
        let mainIcon = '✋';
        
        // RIGHT HAND status
        if (!rightHandDetected) {
            statusParts.push('R: Show hand');
        } else if (!this.rightHandCalibrated) {
            statusParts.push('R: ⏳ Calibrating...');
        } else if (!isRightStable) {
            statusParts.push('R: Stabilizing...');
        } else if (rightGesture === 'THROTTLE') {
            detectionEl.classList.add('throttle-active');
            statusParts.push(`R: THROTTLE ${Math.round(this.currentThrottle)}%`);
            mainIcon = '✊';
        } else if (rightGesture === 'BRAKE') {
            detectionEl.classList.add('brake-active');
            statusParts.push(`R: BRAKE!`);
            mainIcon = '🛑';
        } else if (rightGesture === 'IGNITION') {
            detectionEl.classList.add('gesture-ready');
            statusParts.push('R: IGNITION');
            mainIcon = '☝️';
            if (progressContainer) progressContainer.classList.remove('hidden');
            
            if (this.gestureState.gesture === 'IGNITION') {
                const elapsed = performance.now() - this.gestureState.startTime;
                const progress = Math.min(100, (elapsed / this.ignitionHoldTime) * 100);
                if (progressFill) progressFill.style.width = progress + '%';
                
                if (this.gestureState.confirmed) {
                    if (progressText) progressText.textContent = '✓ IGNITION!';
                    if (progressFill) progressFill.style.background = '#00ff88';
                } else {
                    const remaining = Math.max(0, (this.ignitionHoldTime - elapsed) / 1000).toFixed(1);
                    if (progressText) progressText.textContent = `Hold ${remaining}s...`;
                    if (progressFill) progressFill.style.background = '';
                }
            }
        } else {
            detectionEl.classList.add('detected');
            statusParts.push(`R: ${rightFingerCount}`);
            if (progressContainer) progressContainer.classList.add('hidden');
        }
        
        // LEFT HAND status
        if (leftHandDetected) {
            if (!this.leftHandCalibrated) {
                statusParts.push('L: ⏳ Calibrating...');
            } else if (!isLeftStable) {
                statusParts.push('L: Stabilizing...');
            } else if (leftGesture === 'GEAR_UP') {
                detectionEl.classList.add('gear-active');
                statusParts.push('L: ⬆️ UP');
            } else if (leftGesture === 'GEAR_DOWN') {
                detectionEl.classList.add('gear-active');
                statusParts.push('L: ⬇️ DOWN');
            } else if (leftGesture === 'SIGNAL_LEFT') {
                detectionEl.classList.add('signal-active');
                statusParts.push('L: ◀️ LEFT');
            } else if (leftGesture === 'SIGNAL_RIGHT') {
                detectionEl.classList.add('signal-active');
                statusParts.push('L: ▶️ RIGHT');
            } else {
                statusParts.push(`L: ${leftFingerCount}`);
            }
        }
        
        // Update display
        detectionIcon.textContent = mainIcon;
        detectionText.textContent = `Gear ${gearText} | ${statusParts.join(' | ')}`;
        
        if (rightGesture !== 'IGNITION' && progressContainer) {
            progressContainer.classList.add('hidden');
        }
    }
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    let gestureController = null;
    
    const toggleBtn = document.getElementById('gestureToggleBtn');
    const preview = document.getElementById('gesturePreview');
    const closeBtn = document.getElementById('gestureCloseBtn');
    const video = document.getElementById('gestureVideo');
    const canvas = document.getElementById('gestureCanvas');
    const header = document.getElementById('gestureHeader');
    
    if (!toggleBtn || !preview) {
        console.log('[GESTURE] UI elements not found');
        return;
    }
    
    // Make gesture panel draggable
    if (header && preview) {
        let isDragging = false;
        let offsetX = 0;
        let offsetY = 0;
        
        header.addEventListener('mousedown', (e) => {
            if (e.target.closest('.gesture-close-btn')) return;
            isDragging = true;
            const rect = preview.getBoundingClientRect();
            offsetX = e.clientX - rect.left;
            offsetY = e.clientY - rect.top;
            preview.style.transition = 'none';
        });
        
        document.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            e.preventDefault();
            
            let newX = e.clientX - offsetX;
            let newY = e.clientY - offsetY;
            
            // Keep within viewport bounds
            const maxX = window.innerWidth - preview.offsetWidth;
            const maxY = window.innerHeight - preview.offsetHeight;
            newX = Math.max(0, Math.min(newX, maxX));
            newY = Math.max(0, Math.min(newY, maxY));
            
            preview.style.left = newX + 'px';
            preview.style.top = newY + 'px';
            preview.style.right = 'auto';
            preview.style.bottom = 'auto';
        });
        
        document.addEventListener('mouseup', () => {
            isDragging = false;
            preview.style.transition = '';
        });
    }
    
    toggleBtn.addEventListener('click', async () => {
        if (!gestureController) {
            toggleBtn.textContent = '⏳';
            toggleBtn.disabled = true;
            
            gestureController = new SimpleGestureController();
            
            gestureController.onIgnition = () => {
                const ignitionBtn = document.getElementById('ignition');
                if (ignitionBtn) {
                    ignitionBtn.click();
                }
            };
            
            gestureController.onThrottleChange = (throttle) => {
                if (typeof window.setThrottleFromGesture === 'function') {
                    window.setThrottleFromGesture(throttle);
                } else {
                    window.dispatchEvent(new CustomEvent('gestureThrottle', { detail: { throttle } }));
                }
            };
            
            gestureController.onGearUp = () => {
                // Trigger gear up - simulate keyboard press or direct call
                if (window.bikeSim && typeof window.bikeSim.shiftUp === 'function') {
                    window.bikeSim.shiftUp();
                } else {
                    // Fallback: dispatch keyboard event
                    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
                }
            };
            
            gestureController.onGearDown = () => {
                // Trigger gear down
                if (window.bikeSim && typeof window.bikeSim.shiftDown === 'function') {
                    window.bikeSim.shiftDown();
                } else {
                    // Fallback: dispatch keyboard event
                    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
                }
            };
            
            gestureController.onLeftSignal = () => {
                // Toggle left indicator
                const leftBtn = document.getElementById('left-indicator');
                if (leftBtn) {
                    leftBtn.click();
                } else {
                    // Fallback: dispatch custom event
                    window.dispatchEvent(new CustomEvent('gestureSignal', { detail: { direction: 'left' } }));
                }
            };
            
            gestureController.onRightSignal = () => {
                // Toggle right indicator
                const rightBtn = document.getElementById('right-indicator');
                if (rightBtn) {
                    rightBtn.click();
                } else {
                    // Fallback: dispatch custom event
                    window.dispatchEvent(new CustomEvent('gestureSignal', { detail: { direction: 'right' } }));
                }
            };
            
            canvas.width = 420;
            canvas.height = 260;
            
            const success = await gestureController.initialize(video, canvas);
            
            if (success) {
                toggleBtn.textContent = '🎯';
                toggleBtn.classList.add('active');
                preview.classList.remove('hidden');
            } else {
                toggleBtn.textContent = '❌';
                gestureController = null;
            }
            
            toggleBtn.disabled = false;
        } else {
            preview.classList.toggle('hidden');
        }
    });
    
    closeBtn.addEventListener('click', () => {
        if (gestureController) {
            gestureController.stop();
            gestureController = null;
        }
        preview.classList.add('hidden');
        toggleBtn.textContent = '👋';
        toggleBtn.classList.remove('active');
    });
});
