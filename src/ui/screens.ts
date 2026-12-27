/**
 * Menu screens drawn as HTML over the 3D view: title, match setup, pause, results,
 * options (controls, sound, gameplay), key test and how to play.
 * Everything is reachable with the keyboard alone (Tab / arrows / Enter / Esc)
 * and with a gamepad alone (D-pad; A = select, B = back on Xbox pads, the other way round on Switch controllers).
 */
import { keyName } from '../input/bindings';
import type { PadInfo } from '../input/devices';
import { BODY_VARIETY_MAX, type LookChoice, type P2Layout, type Settings } from './settings';
import {
  type SetupChoices,
  type SlotChoice,
  MATCH_CHOICES,
  POINTS_CHOICES,
  SCORING_CHOICES,
  SHIRT_NAMES,
  SLOT_CHOICES,
  SLOT_NAMES_DOUBLES,
  SLOT_NAMES_SINGLES,
  TEAM_NAMES,
  TOUCH_SLOT_CHOICES,
  VENUE_CHOICES,
  firstSetup,
  matchSummary,
  pickFormat,
  pickSlot,
  positions,
  setupProblems,
} from './setup';
import { SKINS } from '../render/skin';
import { KINDS, type Kind, NAME_MAX, cleanName, isKind } from './names';
import { fold, h } from './dom';
import { type AppleDevice, homeScreenSteps } from './homeScreen';
import { creditsScreen, helpScreen } from './reading';
import { clamp } from '../sim/num';
import type { PadMove } from '../input/padMenu';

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
  | 'title'
  | 'setup'
  | 'ready'
  | 'pause'
  | 'results'
  | 'options'
  | 'keytest'
  | 'help'
  | 'credits'
  | 'homescreen';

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
  /** Fill the screen, where the browser can (null where it can't, or already does). */
  fullScreen?(): (() => void) | null;
  /** The iPhone or iPad to explain Add to Home Screen for, or null. */
  homeScreen?(): AppleDevice | null;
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

/** The settings that are a T. */
type KeysOf<T> = {
  [K in keyof Settings]: Settings[K] extends T ? K : never;
}[keyof Settings];

export class Menus {
  readonly root: HTMLElement;
  current: ScreenId | null = null;
  setup: SetupChoices;
  private history: ScreenId[] = [];
  private results: ResultsInfo = { headline: '', detail: '', teams: [], rows: [], facts: [] };
  /** The stats have rolled up once for this match: show them settled from then on. */
  private rolled = false;
  private ready: ReadyInfo = { players: [] };
  /** Match setup's scoring, points and games are unfolded. */
  private optionsOpen = false;
  private keytestHeld = new Set<string>();
  private keytestPeak = 0;
  private keytestList: HTMLElement | null = null;

  constructor(
    host: HTMLElement,
    public settings: Settings,
    private cb: MenuCallbacks,
    /** A phone or tablet: one person, playing by touch. */
    private touch = false,
  ) {
    this.root = h('div', { id: 'menus', role: 'dialog', 'aria-modal': 'true' });
    host.append(this.root);
    this.setup = firstSetup(touch);
    this.root.addEventListener('keydown', (e) => this.arrowNav(e));
  }

  get visible(): boolean {
    return this.current !== null;
  }

  show(screen: ScreenId, push = true): void {
    if (push && this.current && this.current !== screen) this.history.push(this.current);
    if (push && screen === 'setup') this.optionsOpen = false;
    this.current = screen;
    this.root.hidden = false;
    this.root.dataset.screen = screen;
    this.root.replaceChildren(this.build(screen));
    document.body.classList.add('menu-open');
    const first =
      this.root.querySelector<HTMLElement>('[data-autofocus]') ??
      this.root.querySelector<HTMLElement>('button, select, input');
    // Focus can be on a button far down (Start match): the screen still opens at its top.
    first?.focus({ preventScroll: true });
    this.root.scrollTop = 0;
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

  /** Draw the screen again after a change, with the focus and scrolling left where they are. */
  private refresh(screen: ScreenId): void {
    const at = this.focusable().indexOf(document.activeElement as HTMLElement);
    const { scrollTop } = this.root;
    this.show(screen, false);
    if (at >= 0) this.focusable()[at]?.focus({ preventScroll: true });
    this.root.scrollTop = scrollTop;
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
  padNav(dir: PadMove): void {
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

  /** Everything that can be moved to, but for what's folded away. */
  private focusable(): HTMLElement[] {
    return [
      ...this.root.querySelectorAll<HTMLElement>('button:not([disabled]), select, input, summary'),
    ].filter((el) => el.tagName === 'SUMMARY' || !el.closest('details:not([open])'));
  }

  private moveFocus(delta: number): void {
    const items = this.focusable();
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + delta + items.length) % items.length]!.focus();
  }

  private arrowNav(e: KeyboardEvent): void {
    // Enter held down on one screen mustn't press the next one's button too.
    if (e.key === 'Enter' && e.repeat) e.preventDefault();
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
          this.setting(this.touch ? 'Show frame rate' : 'Show frame rate (F)', 'showPerf'),
          this.btn('Restart match', () => this.cb.restart()),
          this.btn('Options', () => this.show('options')),
          this.fullScreenButton(),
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
        return helpScreen(this.touch ? 'touch' : this.settings.p2Layout, this.doneRow());
      case 'credits':
        return creditsScreen(this.doneRow());
      case 'homescreen':
        return this.homeScreenScreen(this.cb.homeScreen?.() ?? 'iPhone');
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

  /** The row at the end of a screen that goes back to the one before. */
  private doneRow(): HTMLElement {
    return h(
      'div',
      { class: 'row' },
      this.btn('Done', () => this.back(), true),
    );
  }

  private fullScreenButton(): HTMLElement | null {
    const go = this.touch ? this.cb.fullScreen?.() : null;
    return go ? this.btn('Full screen', go) : null;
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
      h(
        'p',
        { class: 'lead' },
        this.touch
          ? 'Singles or doubles, against the computer.'
          : 'Singles or doubles, against friends or the computer.',
      ),
      h(
        'div',
        { class: 'stack' },
        this.btn('Play', () => this.show('setup'), true, 'primary'),
        this.btn('How to play', () => this.show('help')),
        this.btn('Options', () => this.show('options')),
        this.btn('Credits', () => this.show('credits')),
        this.fullScreenButton(),
        this.cb.homeScreen?.()
          ? this.btn('Add to Home Screen', () => this.show('homescreen'))
          : null,
      ),
    );
  }

  /** How to play without Safari's bars. Skipping is for now, or for good. */
  private homeScreenScreen(device: AppleDevice): HTMLElement {
    return h(
      'div',
      { class: 'panel wide' },
      h('h2', {}, `Fill your ${device}’s screen`),
      h(
        'p',
        { class: 'lead' },
        'Add the game to your Home Screen, and it opens without Safari’s bars:',
      ),
      homeScreenSteps(device),
      h(
        'div',
        { class: 'row' },
        this.btn(this.settings.homeScreenTip ? 'Skip' : 'Done', () => this.back(), true, 'primary'),
        this.settings.homeScreenTip
          ? this.btn('Don’t show again', () => {
              this.settings.homeScreenTip = false;
              this.save();
              this.back();
            })
          : null,
      ),
    );
  }

  private select<T extends string | number>(
    label: string,
    value: T,
    options: readonly { value: T; label: string }[],
    onChange: (v: T) => void,
    /** In full, for screen readers, if the label relies on where it is. */
    fullLabel = label,
  ): HTMLElement {
    const sel = h('select', {
      'aria-label': fullLabel,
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

  /** A switch for one of the settings. */
  private setting(label: string, key: KeysOf<boolean>): HTMLElement {
    return this.toggle(label, this.settings[key], (v) => {
      this.settings[key] = v;
      this.save();
    });
  }

  /** A slider for one of the settings, from 0 to `max`. */
  private slider(label: string, key: KeysOf<number>, max: number, step: number): HTMLElement {
    const bar = h('input', {
      type: 'range',
      min: 0,
      max,
      step,
      value: this.settings[key],
      oninput: (e: Event) => {
        this.settings[key] = Number((e.target as HTMLInputElement).value);
        this.save();
      },
    });
    return h('label', { class: 'field' }, h('span', {}, label), bar);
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
    const rerender = () => this.refresh('setup');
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
            onclick: () => {
              this.cb.click();
              pickFormat(c, f);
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
    const choices = (this.touch ? TOUCH_SLOT_CHOICES : SLOT_CHOICES).map((o) => {
      if (!o.value.startsWith('pad')) return o;
      const pad = pads.find((p) => `pad${p.index}` === o.value);
      return {
        value: o.value,
        label: pad ? `${o.label} · ${pad.label}` : `${o.label} (not connected)`,
      };
    });
    const slot = (i: number) =>
      h(
        'div',
        { class: 'slot' },
        this.select<SlotChoice>(
          SHIRT_NAMES[c.format === 'singles' ? i * 2 : i]!,
          c.slots[i]!,
          choices,
          (v) => {
            pickSlot(c, i, v);
            rerender();
          },
          names[i]!,
        ),
        h('div', { class: 'who' }, this.nameField(i), this.genderField(i, rerender)),
      );
    const each = names.length / 2;
    const teams = TEAM_NAMES.map((team, t) =>
      h(
        'div',
        { class: `team ${team.toLowerCase()}`, role: 'group', 'aria-label': `${team} team` },
        h('h3', {}, `${team} team`),
        ...Array.from({ length: each }, (_, n) => slot(t * each + n)),
      ),
    );
    const summary = h('span', { class: 'now' }, matchSummary(c));
    const changed = () => (summary.textContent = matchSummary(c));
    const options = fold(
      'Match options',
      this.optionsOpen,
      h(
        'div',
        { class: 'grid' },
        this.select('Scoring', c.scoring, SCORING_CHOICES, (v) => {
          c.scoring = v;
          changed();
        }),
        this.select('Game to', c.pointsToWin, POINTS_CHOICES, (v) => {
          c.pointsToWin = v;
          changed();
        }),
        this.select('Match', c.bestOf, MATCH_CHOICES, (v) => {
          c.bestOf = v;
          changed();
        }),
      ),
    ) as HTMLDetailsElement;
    options.querySelector('summary')!.append(summary);
    options.addEventListener('toggle', () => (this.optionsOpen = options.open));
    const problems = setupProblems(c);
    const missingPads = positions(c)
      .filter((v) => v.startsWith('pad') && !pads.some((p) => `pad${p.index}` === v))
      .map((v) => SLOT_CHOICES.find((o) => o.value === v)!.label);
    const start = this.btn(
      'Start match',
      () => {
        if (!setupProblems(c).length) this.cb.start({ ...c, slots: [...c.slots] });
      },
      true, // so Enter starts it straight away
      'primary',
    );
    if (problems.length) start.setAttribute('disabled', '');
    return h(
      'div',
      { class: 'panel wide' },
      h('h2', {}, 'Match setup'),
      format,
      h('div', { class: 'grid two' }, ...teams),
      this.select('Venue', c.venue, VENUE_CHOICES, (v) => {
        c.venue = v;
        this.cb.venueChosen();
        rerender(); // new people
      }),
      options,
      problems.length ? h('p', { class: 'warn', role: 'alert' }, problems.join('. ')) : null,
      missingPads.length
        ? h(
            'p',
            { class: 'warn' },
            `${missingPads.join(', ')} not connected yet: press a button on it so the browser sees it.`,
          )
        : null,
      ...(this.touch ? [] : this.deviceHints(pads)),
      h(
        'div',
        { class: 'row' },
        start,
        this.btn('Back', () => this.back()),
      ),
    );
  }

  /** What people can play with, on a computer. */
  private deviceHints(pads: readonly PadInfo[]): HTMLElement[] {
    return [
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
    ];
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
        const k = clamp((now - start - at * STAGGER) / EACH, 0, 1);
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
        `${this.touch ? 'Tap' : 'Press'} a shot just before the ball reaches you. Hold a direction while you hit to aim. On a serve: move left or right first, then a shot button drops the ball and hits it (dink = soft, drive = deep, lob = high).`,
      ),
      h('div', { class: 'grid two' }, ...cards),
      this.setting('Show this before every match', 'controlsPopup'),
      h(
        'div',
        { class: 'row' },
        this.btn("Let's play", () => this.cb.begin(), true, 'primary'),
      ),
    );
  }

  /** Skin, hair and hair colour for one human player. */
  private lookPicker(name: string, look: LookChoice): HTMLElement {
    const save = () => this.save();
    return h(
      'div',
      { class: 'look' },
      h('h4', {}, name),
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
    return h(
      'div',
      { class: 'panel wide' },
      h('h2', {}, 'Options'),
      ...(this.touch
        ? []
        : [
            h('h3', {}, 'Controls'),
            layout,
            h(
              'div',
              { class: 'row' },
              this.btn('Key test', () => this.show('keytest')),
            ),
          ]),
      h('h3', {}, 'Sound'),
      this.slider('Volume', 'volume', 1, 0.05),
      this.slider('Background sound (crowd, waves)', 'ambienceVolume', 1, 0.05),
      this.setting('Mute', 'muted'),
      this.setting('Call the score out loud', 'scoreCalls'),
      h('h3', {}, 'Players'),
      h(
        'div',
        { class: 'grid two' },
        ...(this.touch
          ? [this.lookPicker('You', s.looks[0])]
          : s.looks.map((look, i) => this.lookPicker(`Player ${i + 1}`, look))),
      ),
      this.slider(
        'Body variety: how much heights and builds differ (left = everyone the same)',
        'bodyVariety',
        BODY_VARIETY_MAX,
        0.25,
      ),
      h(
        'p',
        { class: 'hint' },
        'Computer players get their own looks. Names and genders are in Match setup. Changes show from the next match. Body variety only changes looks: everyone reaches and runs the same.',
      ),
      h('h3', {}, 'Gameplay'),
      this.setting(
        'Movement assist (steers you toward the ball when you are not steering)',
        'movementAssist',
      ),
      this.setting('Show where the ball will land', 'landingMarker'),
      this.setting('Show the controls before each match', 'controlsPopup'),
      this.toggle(
        'Reduce motion (no camera shake or slow-motion moments, a still title screen, and a slower camera at the end of a match)',
        s.reducedMotion,
        (v) => {
          s.reducedMotion = v;
          s.motionChosen = true;
          this.save();
        },
      ),
      this.doneRow(),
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
}
