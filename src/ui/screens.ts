/**
 * Menu screens drawn as HTML over the 3D view: title, match setup, pause, results,
 * options (controls, sound, gameplay), key test and how to play.
 * Everything is reachable with the keyboard alone (Tab / arrows / Enter / Esc)
 * and with a gamepad alone (D-pad; A = select, B = back on Xbox pads, the other way round on Switch controllers).
 */
import { P1_KEYS, keyName } from '../input/bindings';
import type { PadInfo } from '../input/devices';
import { CAMERA_LABELS, CAMERA_MODES, type CameraMode } from '../render/cameraMath';
import {
  BODY_VARIETY_MAX,
  type LookChoice,
  type P2Layout,
  type Settings,
  p2KeysFor,
} from './settings';
import {
  type SetupChoices,
  type SlotChoice,
  DEFAULT_SETUP,
  SLOT_CHOICES,
  SLOT_NAMES_DOUBLES,
  SLOT_NAMES_SINGLES,
  VENUE_CHOICES,
  positions,
  setupProblems,
} from './setup';
import { SKINS } from '../render/skin';
import { KINDS, type Kind, NAME_MAX, cleanName, isKind } from './names';
import { CREDITS, LICENCE_URLS, MADE_BY } from './credits';

const LOOK_SKINS = SKINS.map((s, value) => ({ value, label: s.label }));
const LOOK_HAIR = [
  { value: 0, label: 'Short' },
  { value: 1, label: 'Buzzed' },
  { value: 2, label: 'Long' },
  { value: 3, label: 'Buns' },
  { value: -1, label: 'None' },
];
const LOOK_HAIR_COLORS = [
  { value: 0, label: 'Dark brown' },
  { value: 1, label: 'Brown' },
  { value: 2, label: 'Blond' },
  { value: 3, label: 'Black' },
  { value: 4, label: 'Auburn' },
];

export type ScreenId =
  'title' | 'setup' | 'ready' | 'pause' | 'results' | 'options' | 'keytest' | 'help' | 'credits';

export interface MenuCallbacks {
  /** A screen opened or the menus closed (the title screen's background moves). */
  screenChanged: () => void;
  start(choices: SetupChoices): void;
  resume(): void;
  restart(): void;
  /** Leave the "ready" (controls) screen and start playing. */
  begin(): void;
  quitToTitle(): void;
  /** Whether the next point ends this match. */
  finalPoint(): boolean;
  setFinalPoint(on: boolean): void;
  settingsChanged(s: Settings): void;
  click(): void;
  /** The name showing for a position on the setup screen: typed, or random. */
  nameOf(position: number): string;
  /** The same for man, woman, boy, girl… */
  genderOf(position: number): Kind;
  setName(position: number, name: string): void;
  setGender(position: number, kind: Kind): void;
  /** Another location was picked for the next match. */
  venueChosen(): void;
  /** Connected controllers, for the setup screen. */
  pads?(): PadInfo[];
}

export interface ResultsInfo {
  headline: string;
  detail: string;
  /** Column headings: each team's players, and CSS colour. */
  teams: { name: string; color: string }[];
  /** One row per stat, a number for each team. */
  rows: { label: string; values: [number, number]; unit?: string }[];
  /** Numbers for the whole match. */
  facts: { label: string; value: number; unit?: string }[];
}

/** The controls screen before a match: one card per person. */
export interface ReadyInfo {
  players: {
    /** "Player 1 · keyboard", "Gamepad 2 · Pro Controller", "You (…)". */
    name: string;
    team: string;
    /** CSS colours of their shirt and of the ring under them. */
    shirt: string;
    ring: string;
    ringName: string;
    /** (action, key or button) */
    rows: [string, string][];
  }[];
}

type Attrs = Record<string, string | boolean | number | ((e: Event) => void)>;
function h(
  tag: string,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (typeof v === 'boolean') {
      if (v) el.setAttribute(k, '');
    } else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined) el.append(c);
  return el;
}

export class Menus {
  readonly root: HTMLElement;
  current: ScreenId | null = null;
  setup: SetupChoices;
  private history: ScreenId[] = [];
  private results: ResultsInfo = { headline: '', detail: '', teams: [], rows: [], facts: [] };
  /** The stats have rolled up once for this match: show them settled from then on. */
  private rolled = false;
  private ready: ReadyInfo = { players: [] };
  private keytestHeld = new Set<string>();
  private keytestPeak = 0;
  private keytestList: HTMLElement | null = null;

  constructor(
    host: HTMLElement,
    public settings: Settings,
    private cb: MenuCallbacks,
  ) {
    this.root = h('div', { id: 'menus', role: 'dialog', 'aria-modal': 'true' });
    host.append(this.root);
    this.setup = { ...DEFAULT_SETUP, slots: [...DEFAULT_SETUP.slots] };
    this.root.addEventListener('keydown', (e) => this.arrowNav(e));
  }

  get visible(): boolean {
    return this.current !== null;
  }

  show(screen: ScreenId, push = true): void {
    if (push && this.current && this.current !== screen) this.history.push(this.current);
    this.current = screen;
    this.root.hidden = false;
    this.root.dataset.screen = screen;
    this.root.replaceChildren(this.build(screen));
    document.body.classList.add('menu-open');
    const first =
      this.root.querySelector<HTMLElement>('[data-autofocus]') ??
      this.root.querySelector<HTMLElement>('button, select, input');
    first?.focus();
    this.cb.screenChanged();
  }

  hide(): void {
    this.current = null;
    this.history = [];
    this.root.hidden = true;
    this.root.replaceChildren();
    document.body.classList.remove('menu-open');
    this.cb.screenChanged();
  }

  /** Esc / gamepad B. Returns false when there's nowhere to go back to. */
  back(): boolean {
    if (this.current === 'pause') {
      this.cb.resume();
      return true;
    }
    if (this.current === 'ready') {
      this.cb.begin();
      return true;
    }
    const prev = this.history.pop();
    if (!prev) return false;
    this.show(prev, false);
    return true;
  }

  /** Before a match: who plays with which keys or buttons. */
  showReady(info: ReadyInfo): void {
    this.ready = info;
    this.history = [];
    this.show('ready', false);
  }

  showResults(info: ResultsInfo): void {
    this.results = info;
    this.rolled = false;
    this.history = [];
    this.show('results', false);
  }

  /** Feed key events in for the key-test screen. */
  keyEvent(code: string, down: boolean): void {
    if (this.current !== 'keytest') return;
    if (down) this.keytestHeld.add(code);
    else this.keytestHeld.delete(code);
    this.keytestPeak = Math.max(this.keytestPeak, this.keytestHeld.size);
    this.renderKeytest();
  }

  /** Gamepad navigation: move focus, select, back. */
  padNav(dir: 'up' | 'down' | 'left' | 'right' | 'select' | 'back'): void {
    if (!this.visible) return;
    if (dir === 'back') {
      this.back();
      return;
    }
    const active = document.activeElement as HTMLElement | null;
    if (dir === 'select') {
      active?.click();
      return;
    }
    if ((dir === 'left' || dir === 'right') && active instanceof HTMLSelectElement) {
      const n = active.options.length;
      active.selectedIndex = (active.selectedIndex + (dir === 'right' ? 1 : n - 1)) % n;
      active.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (
      (dir === 'left' || dir === 'right') &&
      active instanceof HTMLInputElement &&
      active.type === 'range'
    ) {
      active.value = String(Number(active.value) + (dir === 'right' ? 0.1 : -0.1));
      active.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    this.moveFocus(dir === 'up' || dir === 'left' ? -1 : 1);
  }

  private moveFocus(delta: number): void {
    const items = [
      ...this.root.querySelectorAll<HTMLElement>('button:not([disabled]), select, input'),
    ];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + delta + items.length) % items.length]!.focus();
  }

  private arrowNav(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === 'range'))
      return;
    if (e.key === 'ArrowDown') {
      this.moveFocus(1);
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      this.moveFocus(-1);
      e.preventDefault();
    }
  }

  private save(): void {
    this.cb.settingsChanged(this.settings);
  }

  // ---------- Screens ----------

  private build(screen: ScreenId): HTMLElement {
    switch (screen) {
      case 'title':
        return this.titleScreen();
      case 'setup':
        return this.setupScreen();
      case 'ready':
        return this.readyScreen();
      case 'pause':
        return this.panel(
          'Paused',
          null,
          this.btn('Resume', () => this.cb.resume(), true),
          this.toggle('End the match after the next point', this.cb.finalPoint(), (v) =>
            this.cb.setFinalPoint(v),
          ),
          this.btn('Restart match', () => this.cb.restart()),
          this.btn('Options', () => this.show('options')),
          this.btn('How to play', () => this.show('help')),
          this.btn('Quit to title', () => this.cb.quitToTitle()),
        );
      case 'results':
        return this.resultsScreen();
      case 'options':
        return this.optionsScreen();
      case 'keytest':
        return this.keytestScreen();
      case 'help':
        return this.helpScreen();
      case 'credits':
        return this.creditsScreen();
    }
  }

  private btn(label: string, onClick: () => void, autofocus = false, cls = ''): HTMLElement {
    return h(
      'button',
      {
        type: 'button',
        class: cls,
        'data-autofocus': autofocus,
        onclick: () => {
          this.cb.click();
          onClick();
        },
      },
      label,
    );
  }

  private panel(title: string, intro: Node | null, ...body: (Node | null)[]): HTMLElement {
    return h(
      'div',
      { class: 'panel' },
      h('h2', {}, title),
      intro,
      h('div', { class: 'stack' }, ...body),
    );
  }

  private titleScreen(): HTMLElement {
    return h(
      'div',
      { class: 'panel title' },
      h('h1', {}, 'Pickleball 1226'),
      h('p', { class: 'lead' }, 'Singles or doubles, against friends or the computer.'),
      h(
        'div',
        { class: 'stack' },
        this.btn('Play', () => this.show('setup'), true, 'primary'),
        this.btn('How to play', () => this.show('help')),
        this.btn('Options', () => this.show('options')),
        this.btn('Credits', () => this.show('credits')),
      ),
    );
  }

  private select<T extends string | number>(
    label: string,
    value: T,
    options: readonly { value: T; label: string }[],
    onChange: (v: T) => void,
  ): HTMLElement {
    const sel = h('select', {
      onchange: (e: Event) => {
        const raw = (e.target as HTMLSelectElement).value;
        const opt = options.find((o) => String(o.value) === raw);
        if (opt) onChange(opt.value);
      },
    }) as HTMLSelectElement;
    for (const o of options)
      sel.append(h('option', { value: String(o.value), selected: o.value === value }, o.label));
    return h('label', { class: 'field' }, h('span', {}, label), sel);
  }

  private toggle(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
    const box = h('input', {
      type: 'checkbox',
      checked: value,
      onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked),
    });
    return h('label', { class: 'field check' }, box, h('span', {}, label));
  }

  /** The name of whoever plays position `i`. Clearing it brings back their random name. */
  private nameField(i: number): HTMLElement {
    const box = h('input', {
      type: 'text',
      class: 'name',
      maxlength: NAME_MAX,
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': `Name of position ${i + 1}`,
      title: 'Name (clear it to go back to the suggested one)',
      value: this.cb.nameOf(i),
      oninput: () => {
        this.cb.setName(i, cleanName(box.value));
      },
      onchange: () => {
        box.value = this.cb.nameOf(i);
      },
    }) as HTMLInputElement;
    return box;
  }

  /** Man, woman, boy, girl… An untyped name changes to match. */
  private genderField(i: number, changed: () => void): HTMLElement {
    const now = this.cb.genderOf(i);
    const box = h('select', {
      class: 'gender',
      'aria-label': `Gender of position ${i + 1}`,
      onchange: () => {
        if (isKind(box.value)) this.cb.setGender(i, box.value);
        changed();
      },
    }) as HTMLSelectElement;
    for (const o of KINDS)
      box.append(h('option', { value: o.value, selected: o.value === now }, o.label));
    return box;
  }

  private setupScreen(): HTMLElement {
    const c = this.setup;
    const rerender = () => this.show('setup', false);
    const format = h(
      'div',
      { class: 'segmented', role: 'radiogroup', 'aria-label': 'Format' },
      ...(['singles', 'doubles'] as const).map((f) =>
        h(
          'button',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(c.format === f),
            'data-autofocus': c.format === f,
            onclick: () => {
              this.cb.click();
              c.format = f;
              rerender();
            },
          },
          f === 'singles' ? 'Singles (1 v 1)' : 'Doubles (2 v 2)',
        ),
      ),
    );
    const names = c.format === 'singles' ? SLOT_NAMES_SINGLES : SLOT_NAMES_DOUBLES;
    // Gamepad options show what's connected ("Gamepad 2 · Joy-Con pair").
    const pads = this.cb.pads?.() ?? [];
    const choices = SLOT_CHOICES.map((o) => {
      if (!o.value.startsWith('pad')) return o;
      const pad = pads.find((p) => `pad${p.index}` === o.value);
      return {
        value: o.value,
        label: pad ? `${o.label} · ${pad.label}` : `${o.label} (not connected)`,
      };
    });
    const slots = names.map((name, i) =>
      h(
        'div',
        { class: 'slot' },
        this.select<SlotChoice>(name, c.slots[i]!, choices, (v) => {
          c.slots[i] = v;
          rerender();
        }),
        h('div', { class: 'who' }, this.nameField(i), this.genderField(i, rerender)),
      ),
    );
    const problems = setupProblems(c);
    const missingPads = positions(c)
      .filter((v) => v.startsWith('pad') && !pads.some((p) => `pad${p.index}` === v))
      .map((v) => SLOT_CHOICES.find((o) => o.value === v)!.label);
    const start = this.btn(
      'Start match',
      () => {
        if (!setupProblems(c).length) this.cb.start({ ...c, slots: [...c.slots] });
      },
      false,
      'primary',
    );
    if (problems.length) start.setAttribute('disabled', '');
    return h(
      'div',
      { class: 'panel wide' },
      h('h2', {}, 'Match setup'),
      format,
      h('div', { class: 'grid two' }, ...slots),
      h(
        'div',
        { class: 'grid' },
        this.select(
          'Scoring',
          c.scoring,
          [
            { value: 'sideout', label: 'Side-out (classic)' },
            { value: 'rally', label: 'Rally (every rally scores)' },
          ],
          (v) => (c.scoring = v),
        ),
        this.select(
          'Game to',
          c.pointsToWin,
          [
            { value: 11, label: '11 points' },
            { value: 15, label: '15 points' },
            { value: 21, label: '21 points' },
          ],
          (v) => (c.pointsToWin = v),
        ),
        this.select(
          'Match',
          c.bestOf,
          [
            { value: 1, label: '1 game' },
            { value: 3, label: 'Best of 3' },
          ],
          (v) => (c.bestOf = v),
        ),
        this.select('Venue', c.venue, VENUE_CHOICES, (v) => {
          c.venue = v;
          this.cb.venueChosen();
          rerender(); // new people
        }),
      ),
      problems.length ? h('p', { class: 'warn', role: 'alert' }, problems.join('. ')) : null,
      missingPads.length
        ? h(
            'p',
            { class: 'warn' },
            `${missingPads.join(', ')} not connected yet: press a button on it so the browser sees it.`,
          )
        : null,
      h(
        'p',
        { class: 'hint' },
        'Keyboard: up to two people (see How to play for the keys). Controllers: up to four, including Switch Pro Controllers and Joy-Cons (see How to play).',
      ),
      h(
        'p',
        { class: 'hint', 'aria-live': 'polite' },
        pads.length
          ? `Connected: ${pads.map((p) => `Gamepad ${p.index + 1} = ${p.label}`).join(' · ')}`
          : 'No controllers seen yet. Pair them over Bluetooth, then press a button on each.',
      ),
      h(
        'div',
        { class: 'row' },
        start,
        this.btn('Back', () => this.back()),
      ),
    );
  }

  /** The end of a match, beside the celebration: the result, and stats that roll up in turn. */
  private resultsScreen(): HTMLElement {
    const r = this.results;
    const rolling: { el: HTMLElement; to: number; at: number }[] = [];
    let turn = 0;
    const num = (value: number, at: number, unit = '') => {
      const el = h('span', { class: 'num' }, String(value));
      rolling.push({ el, to: value, at });
      return h('span', { 'aria-label': `${value}${unit}` }, el, unit);
    };
    const table = h(
      'table',
      { class: 'stats' },
      h(
        'tr',
        {},
        h('td', {}),
        ...r.teams.map((t) => h('th', { scope: 'col', style: `border-color:${t.color}` }, t.name)),
      ),
      ...r.rows.map((row) => {
        const at = turn++;
        const best = Math.max(...row.values);
        return h(
          'tr',
          {},
          h('th', { scope: 'row' }, row.label),
          ...row.values.map((v) =>
            h('td', { class: v === best && v > 0 ? 'best' : '' }, num(v, at, row.unit)),
          ),
        );
      }),
    );
    const facts = h(
      'p',
      { class: 'facts' },
      ...r.facts.map((f) =>
        h('span', {}, h('strong', {}, num(f.value, turn, f.unit)), ` ${f.label}`),
      ),
    );
    if (!this.rolled && !this.settings.reducedMotion) this.roll(rolling);
    this.rolled = true;
    return h(
      'div',
      { class: 'panel results' },
      h('h2', {}, r.headline),
      h('p', { class: 'lead' }, r.detail),
      table,
      facts,
      h(
        'div',
        { class: 'row' },
        this.btn('Rematch', () => this.cb.restart(), true, 'primary'),
        this.btn('Change setup', () => this.show('setup')),
        this.btn('Title', () => this.cb.quitToTitle()),
      ),
    );
  }

  /** Count numbers up from zero, one row after another. */
  private roll(items: { el: HTMLElement; to: number; at: number }[]): void {
    const STAGGER = 260;
    const EACH = 900;
    let start: number | null = null;
    for (const i of items) i.el.textContent = '0';
    const tick = (now: number) => {
      if (!items[0]?.el.isConnected) return;
      start ??= now;
      let busy = false;
      for (const { el, to, at } of items) {
        const k = Math.min(1, Math.max(0, (now - start - at * STAGGER) / EACH));
        el.textContent = String(Math.round(to * (1 - (1 - k) ** 3)));
        if (k < 1) busy = true;
      }
      if (busy) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private readyScreen(): HTMLElement {
    const cards = this.ready.players.map((p) =>
      h(
        'div',
        { class: 'ready-card' },
        h(
          'div',
          { class: 'ready-who' },
          h('span', {
            class: 'ring-swatch',
            style: `border-color:${p.ring}`,
            title: `${p.ringName} ring`,
          }),
          h(
            'div',
            {},
            h('strong', {}, p.name),
            h(
              'div',
              { class: 'hint' },
              h('span', { class: 'shirt-swatch', style: `background:${p.shirt}` }),
              ` ${p.team} · ${p.ringName.toLowerCase()} ring`,
            ),
          ),
        ),
        h(
          'table',
          { class: 'ready-keys' },
          ...p.rows.map(([action, key]) =>
            h('tr', {}, h('th', {}, action), h('td', {}, h('kbd', {}, key))),
          ),
        ),
      ),
    );
    return h(
      'div',
      { class: 'panel wide ready' },
      h('h2', {}, 'Ready?'),
      h(
        'p',
        { class: 'lead' },
        'Press a shot just before the ball reaches you. Hold a direction while you hit to aim. On a serve: move left or right first, then a shot button drops the ball and hits it (dink = soft, drive = deep, lob = high).',
      ),
      h('div', { class: 'grid two' }, ...cards),
      this.toggle('Show this before every match', this.settings.controlsPopup, (v) => {
        this.settings.controlsPopup = v;
        this.save();
      }),
      h(
        'div',
        { class: 'row' },
        this.btn("Let's play", () => this.cb.begin(), true, 'primary'),
      ),
    );
  }

  /** Skin, hair and hair colour for one human player. */
  private lookPicker(n: 1 | 2, look: LookChoice): HTMLElement {
    const save = () => this.save();
    return h(
      'div',
      { class: 'look' },
      h('h4', {}, `Player ${n}`),
      this.select('Skin', look.skin, LOOK_SKINS, (v) => {
        look.skin = v;
        save();
      }),
      this.select('Hair', look.hair, LOOK_HAIR, (v) => {
        look.hair = v;
        save();
      }),
      this.select('Hair colour', look.hairColor, LOOK_HAIR_COLORS, (v) => {
        look.hairColor = v;
        save();
      }),
    );
  }

  private optionsScreen(): HTMLElement {
    const s = this.settings;
    const layout = this.select<P2Layout>(
      'Player 2 keys',
      s.p2Layout,
      [
        { value: 'laptop', label: 'Laptop: arrows + K L ;' },
        { value: 'numpad', label: 'Numpad: arrows + Num 1 2 3' },
      ],
      (v) => {
        s.p2Layout = v;
        this.save();
      },
    );
    const volume = h('input', {
      type: 'range',
      min: 0,
      max: 1,
      step: 0.05,
      value: s.volume,
      oninput: (e: Event) => {
        s.volume = Number((e.target as HTMLInputElement).value);
        this.save();
      },
    });
    return h(
      'div',
      { class: 'panel wide' },
      h('h2', {}, 'Options'),
      h('h3', {}, 'Controls'),
      layout,
      h(
        'div',
        { class: 'row' },
        this.btn('Key test', () => this.show('keytest')),
      ),
      h('h3', {}, 'Sound'),
      h('label', { class: 'field' }, h('span', {}, 'Volume'), volume),
      h(
        'label',
        { class: 'field' },
        h('span', {}, 'Background sound (crowd, waves)'),
        h('input', {
          type: 'range',
          min: 0,
          max: 1,
          step: 0.05,
          value: s.ambienceVolume,
          oninput: (e: Event) => {
            s.ambienceVolume = Number((e.target as HTMLInputElement).value);
            this.save();
          },
        }),
      ),
      this.toggle('Mute', s.muted, (v) => {
        s.muted = v;
        this.save();
      }),
      this.toggle('Call the score out loud', s.scoreCalls, (v) => {
        s.scoreCalls = v;
        this.save();
      }),
      h('h3', {}, 'Players'),
      h(
        'div',
        { class: 'grid two' },
        this.lookPicker(1, s.looks[0]),
        this.lookPicker(2, s.looks[1]),
      ),
      h(
        'label',
        { class: 'field' },
        h(
          'span',
          {},
          'Body variety: how much heights and builds differ (left = everyone the same)',
        ),
        h('input', {
          type: 'range',
          min: 0,
          max: BODY_VARIETY_MAX,
          step: 0.25,
          value: s.bodyVariety,
          oninput: (e: Event) => {
            s.bodyVariety = Number((e.target as HTMLInputElement).value);
            this.save();
          },
        }),
      ),
      h(
        'p',
        { class: 'hint' },
        'Computer players get their own looks. Names and genders are in Match setup. Changes show from the next match. Body variety only changes looks: everyone reaches and runs the same.',
      ),
      h('h3', {}, 'Gameplay'),
      this.toggle(
        'Movement assist (steers you toward the ball when you are not steering)',
        s.movementAssist,
        (v) => {
          s.movementAssist = v;
          this.save();
        },
      ),
      this.toggle('Show where the ball will land', s.landingMarker, (v) => {
        s.landingMarker = v;
        this.save();
      }),
      this.select<CameraMode>(
        'Camera',
        s.camera,
        CAMERA_MODES.map((m) => ({ value: m, label: CAMERA_LABELS[m] })),
        (v) => {
          s.camera = v;
          this.save();
        },
      ),
      this.toggle('Show the controls before each match', s.controlsPopup, (v) => {
        s.controlsPopup = v;
        this.save();
      }),
      this.toggle('Show frame rate (F during a match)', s.showPerf, (v) => {
        s.showPerf = v;
        this.save();
      }),
      this.toggle(
        'Reduce motion (no camera shake or slow-motion moments, a still title screen, and a slower camera at the end of a match)',
        s.reducedMotion,
        (v) => {
          s.reducedMotion = v;
          s.motionChosen = true;
          this.save();
        },
      ),
      h(
        'div',
        { class: 'row' },
        this.btn('Done', () => this.back(), true),
      ),
    );
  }

  private keytestScreen(): HTMLElement {
    this.keytestHeld.clear();
    this.keytestPeak = 0;
    this.keytestList = h('div', { class: 'keys', 'aria-live': 'polite' });
    const panel = this.panel(
      'Key test',
      h(
        'p',
        { class: 'lead' },
        'Hold down the keys two players would press at once (for example W + D + B and ↑ + ← + L). ' +
          'If a key does not light up while others are held, your keyboard cannot read that combination: try the other Player 2 keys in Options, or use a gamepad.',
      ),
      this.keytestList,
      this.btn('Done', () => this.back(), true),
    );
    this.renderKeytest();
    return panel;
  }

  private renderKeytest(): void {
    if (!this.keytestList) return;
    const keys = [...this.keytestHeld].map((c) => h('kbd', {}, keyName(c)));
    this.keytestList.replaceChildren(
      ...(keys.length ? keys : [h('span', { class: 'hint' }, 'Press and hold keys…')]),
      h(
        'p',
        { class: 'hint' },
        `Held now: ${this.keytestHeld.size} · most at once: ${this.keytestPeak}`,
      ),
    );
  }

  private creditsScreen(): HTMLElement {
    const link = (text: string, url?: string) =>
      url ? h('a', { href: url, target: '_blank', rel: 'noreferrer' }, text) : text;
    return h(
      'div',
      { class: 'panel wide help' },
      h('h2', {}, 'Credits'),
      h('p', { class: 'made-by' }, 'Pickleball 1226, made by ', h('strong', {}, MADE_BY)),
      h('p', { class: 'hint' }, `Version ${__APP_VERSION__}`),
      h('h3', {}, 'With thanks to'),
      h(
        'ul',
        { class: 'credits' },
        ...CREDITS.map((c) =>
          h(
            'li',
            {},
            `${c.what}: `,
            link(c.who, c.url),
            ...(c.licence ? [' (', link(c.licence, LICENCE_URLS[c.licence]), ')'] : []),
            c.note ? `, ${c.note}` : '',
          ),
        ),
      ),
      h(
        'p',
        { class: 'hint' },
        'The bird calls are synthesized imitations. The courts are inspired by real places, which don’t sponsor or endorse this game.',
      ),
      h(
        'div',
        { class: 'row' },
        this.btn('Done', () => this.back(), true),
      ),
    );
  }

  private helpScreen(): HTMLElement {
    const k1 = P1_KEYS;
    const k2 = p2KeysFor(this.settings.p2Layout);
    const row = (label: string, a: string, b: string) =>
      h('tr', {}, h('th', {}, label), h('td', {}, a), h('td', {}, b));
    const table = h(
      'table',
      {},
      h('tr', {}, h('th', {}, ''), h('th', {}, 'Player 1'), h('th', {}, 'Player 2')),
      row(
        'Move',
        `${keyName(k1.up)} ${keyName(k1.left)} ${keyName(k1.down)} ${keyName(k1.right)}`,
        `${keyName(k2.up)} ${keyName(k2.left)} ${keyName(k2.down)} ${keyName(k2.right)}`,
      ),
      row('Dink / drop', keyName(k1.dink), keyName(k2.dink)),
      row('Drive / smash', keyName(k1.drive), keyName(k2.drive)),
      row('Lob', keyName(k1.lob), keyName(k2.lob)),
    );
    return h(
      'div',
      { class: 'panel wide help' },
      h('h2', {}, 'How to play'),
      h(
        'p',
        {},
        'Move toward the ball and press a shot key just before it reaches you. Hold a direction while you hit to aim: toward the net goes deeper, left or right goes that way. The yellow ring shows where the ball will land. Each person has a coloured ring under their feet (white for the first, then pink, cyan, lavender).',
      ),
      table,
      h(
        'p',
        {},
        'Gamepad: left stick or D-pad to move; bottom button dink, left button drive, top button lob; Start to pause. On an Xbox pad that is A / X / Y; on a Switch controller B / Y / X and + to pause.',
      ),
      h('h3', {}, 'Switch controllers (up to four players)'),
      h(
        'ul',
        {},
        h(
          'li',
          {},
          'Pair each one in your computer’s Bluetooth settings: hold the small sync button (on the rail of a Joy-Con, on top of a Pro Controller) until the lights run.',
        ),
        h(
          'li',
          {},
          'Use Chrome or Edge. Press a button on each controller so the browser sees it, then pick “Gamepad 1–4” for each player in Match setup.',
        ),
        h(
          'li',
          {},
          'A Pro Controller is one player. A left and right Joy-Con connected together count as one controller (the browser joins them). A Joy-Con on its own is held sideways.',
        ),
        h(
          'li',
          {},
          'Menus: A to select, B to go back. In a match, + (or − on a left Joy-Con) pauses.',
        ),
        h(
          'li',
          {},
          'Switch 2 Joy-Con don’t pair as ordinary Bluetooth controllers, so they may not work.',
        ),
      ),
      h('h3', {}, 'Shots'),
      h(
        'ul',
        {},
        h('li', {}, 'Dink: a soft shot into the kitchen. From deep it becomes a drop shot.'),
        h('li', {}, 'Drive: hard and low. Near the net it is a speed-up; on a high ball, a smash.'),
        h('li', {}, 'Lob: high and deep, over players at the net.'),
        h(
          'li',
          {},
          'Timing shows after each shot: perfect, good, early (pulls cross-court) or late (pushes down the line).',
        ),
      ),
      h('h3', {}, 'Rules that catch people out'),
      h(
        'ul',
        {},
        h('li', {}, 'Serve diagonally, past the kitchen. A serve on the kitchen line is short.'),
        h(
          'li',
          {},
          'Two-bounce rule: the return of serve and the third shot must bounce before anyone volleys.',
        ),
        h(
          'li',
          {},
          'No volleys from the kitchen (the zone by the net), and do not step in right after a volley.',
        ),
        h(
          'li',
          {},
          'Only the serving side scores (unless you pick rally scoring). Games go to 11, win by 2.',
        ),
      ),
      h(
        'p',
        { class: 'hint' },
        'Keys during a match: P or Esc pause · C camera · M movement assist · F frame rate.',
      ),
      h(
        'div',
        { class: 'row' },
        this.btn('Done', () => this.back(), true),
      ),
    );
  }
}
