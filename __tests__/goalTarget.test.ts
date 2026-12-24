/// <reference types="jest" />
import { defaultTargetWeight, readGoalNumber, targetProblem } from '../src/services/goalTarget';

describe('target weight in the plan', () => {
  it('follows the weight typed in, so losing fat never starts above it', () => {
    expect(defaultTargetWeight('lose_fat', 70)).toBe(65);
    expect(defaultTargetWeight('lose_fat', 50)).toBe(45);
    expect(defaultTargetWeight('lean_bulk', 50)).toBe(54);
    expect(defaultTargetWeight('maintain', 61.3)).toBe(61.3);
    expect(defaultTargetWeight('lose_fat', 37)).toBe(35);
  });

  it('flags a target that goes the wrong way for the goal', () => {
    expect(targetProblem('lose_fat', 50, 65)).toContain('below your 50.0 kg');
    expect(targetProblem('lean_bulk', 70, 65)).toContain('above your 70.0 kg');
    expect(targetProblem('lose_fat', 70, 65)).toBeNull();
    expect(targetProblem('race_performance', 70, 75)).toBeNull();
    expect(targetProblem('recomp', 70, 70)).toBeNull();
  });
});

describe('typed daily goals', () => {
  it('keeps the old goal when empty and stays in range otherwise', () => {
    expect(readGoalNumber('', 2000, 800, 10000)).toBe(2000);
    expect(readGoalNumber('0', 2000, 800, 10000)).toBe(800);
    expect(readGoalNumber('99999', 2000, 800, 10000)).toBe(10000);
    expect(readGoalNumber('1850', 2000, 800, 10000)).toBe(1850);
  });
});
