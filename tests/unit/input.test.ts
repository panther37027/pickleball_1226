import { describe, expect, it } from 'vitest';
import {
  P1_KEYS,
  P2_LAPTOP_KEYS,
  P2_NUMPAD_KEYS,
  bindingProblems,
  keyName,
  screenToCourt,
} from '../../src/input/bindings';
import { classifyPad, menuButtons, padButtonNames } from '../../src/input/devices';

describe('input', () => {
  it('INP-01 default bindings for P1 and P2 (both layouts) have no clashes or reserved keys', () => {
    expect(bindingProblems([P1_KEYS, P2_LAPTOP_KEYS])).toEqual([]);
    expect(bindingProblems([P1_KEYS, P2_NUMPAD_KEYS])).toEqual([]);
  });

  it('INP-02 a key bound twice is reported', () => {
    const clash = { ...P2_LAPTOP_KEYS, dink: P1_KEYS.dink };
    expect(bindingProblems([P1_KEYS, clash]).some((p) => p.includes('used twice'))).toBe(true);
  });

  it('INP-05 reserved keys (Ctrl, Alt, Shift, Meta, Esc, P, C) cannot be bound', () => {
    for (const code of [
      'ControlLeft',
      'AltRight',
      'ShiftLeft',
      'MetaLeft',
      'Escape',
      'KeyP',
      'KeyC',
    ]) {
      expect(bindingProblems([{ ...P1_KEYS, lob: code }]).some((p) => p.includes('reserved'))).toBe(
        true,
      );
    }
  });

  it('INP-06 "up" on screen moves toward the net from either end, and sideways in broadcast view', () => {
    expect(screenToCourt('chase', 0, 1, 'near')).toEqual({ x: 0, z: -1 });
    expect(screenToCourt('chase', 0, 1, 'far')).toEqual({ x: -0, z: 1 });
    expect(screenToCourt('chase', 1, 0, 'near')).toEqual({ x: 1, z: -0 });
    // Broadcast camera sits on the +x sideline: screen right = toward the far end (-z).
    expect(screenToCourt('broadcast', 1, 0)).toEqual({ x: -0, z: -1 });
    expect(screenToCourt('broadcast', 0, 1)).toEqual({ x: -1, z: -0 });
  });

  it('INP-07 key names read naturally', () => {
    expect(keyName('KeyV')).toBe('V');
    expect(keyName('ArrowUp')).toBe('↑');
    expect(keyName('Numpad2')).toBe('Num 2');
    expect(keyName('Semicolon')).toBe(';');
  });

  it('INP-08 Switch controllers are recognised from their ids (Chrome and Firefox styles)', () => {
    expect(classifyPad('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe(
      'switch-pro',
    );
    expect(classifyPad('Joy-Con L+R (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe(
      'joycon-pair',
    );
    expect(classifyPad('Joy-Con (L) (STANDARD GAMEPAD Vendor: 057e Product: 2006)')).toBe(
      'joycon-left',
    );
    expect(classifyPad('Joy-Con (R) (STANDARD GAMEPAD Vendor: 057e Product: 2007)')).toBe(
      'joycon-right',
    );
    expect(classifyPad('057e-2006-Joy-Con (L)')).toBe('joycon-left');
    expect(
      classifyPad('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'),
    ).toBe('other');
  });

  it('INP-09 button names and menu buttons follow the controller: Switch B/Y/X and A to select', () => {
    expect(padButtonNames('switch-pro')).toMatchObject({
      dink: 'B',
      drive: 'Y',
      lob: 'X',
      pause: '+',
    });
    expect(padButtonNames('other')).toMatchObject({ dink: 'A', drive: 'X', lob: 'Y' });
    expect(padButtonNames('joycon-left').pause).toBe('−');
    // Switch: A (right button, index 1) selects; Xbox: A (bottom, index 0) selects.
    expect(menuButtons('joycon-pair')).toEqual({ select: 1, back: 0 });
    expect(menuButtons('other')).toEqual({ select: 0, back: 1 });
  });
});
