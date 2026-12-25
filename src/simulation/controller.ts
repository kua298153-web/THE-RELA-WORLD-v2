export type PlayerLocomotionState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'crouch'
  | 'jump'
  | 'fall'
  | 'swim'
  | 'warm';

export interface LocomotionInput {
  speed: number;
  verticalVel: number;
  isGrounded: boolean;
  isSprinting: boolean;
  isCrouching: boolean;
  isSwimming: boolean;
  nearLitCampfire: boolean;
}

export function computePlayerLocomotionState(input: LocomotionInput): PlayerLocomotionState {
  if (input.isSwimming) return 'swim';
  if (!input.isGrounded) return input.verticalVel >= 0 ? 'jump' : 'fall';
  if (input.isCrouching) return 'crouch';
  if (input.speed > 5.4 && input.isSprinting) return 'run';
  if (input.speed > 0.25) return 'walk';
  if (input.nearLitCampfire) return 'warm';
  return 'idle';
}

export interface SecondaryMotionResult {
  torsoPitch: number;
  torsoRoll: number;
  headPitch: number;
  headYaw: number;
  scaleXZ: number;
  scaleY: number;
  idleShiftX: number;
  warmGesture: number;
}

export function computeSecondaryMotion(params: {
  state: PlayerLocomotionState;
  speed: number;
  yawVel: number;
  lookYawOffset: number;
  lookPitch: number;
  landingImpulse: number;
  time: number;
}): SecondaryMotionResult {
  const { state, speed, yawVel, lookYawOffset, lookPitch, landingImpulse, time } = params;
  const speedNorm = Math.min(1, speed / 7.5);
  const torsoPitch =
    state === 'run'
      ? 0.14
      : state === 'walk'
        ? 0.055
        : state === 'crouch'
          ? 0.26
          : state === 'jump'
            ? -0.08
            : state === 'fall'
              ? 0.12
              : 0;

  const torsoRoll = Math.max(-0.22, Math.min(0.22, -yawVel * 0.06 * speedNorm));
  const squash = Math.min(0.22, landingImpulse * 0.22);
  const scaleY = state === 'jump' ? 1.12 : 1 - squash;
  const scaleXZ = state === 'jump' ? 0.92 : 1 + squash * 0.7;

  return {
    torsoPitch,
    torsoRoll,
    headPitch: Math.max(-0.45, Math.min(0.45, lookPitch * 0.5)),
    headYaw: Math.max(-0.65, Math.min(0.65, lookYawOffset * 0.55)),
    scaleXZ,
    scaleY,
    idleShiftX: state === 'idle' ? Math.sin(time * 0.8) * 0.015 : 0,
    warmGesture: state === 'warm' ? 1 : 0,
  };
}
