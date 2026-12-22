/**
 * The game's interface kit, first used by the 3D table: tokens (tokens.css), classes (hud.css) and a few plain-DOM
 * pieces. Importing this module loads both style sheets.
 */
export { mountActionBar, type ActionBar, type ActionBarOptions, type ActionPrompt, type PromptState } from './actionBar.ts';
export { mountDevPanel, type DevAction, type DevPanel, type DevPanelOptions, type DevSeat } from './devPanel.ts';
export { iconSvg, type IconName } from './icons.ts';
export { onKeys, type KeyHandler, type KeySpec } from './keys.ts';
export { useLayer, type HudLayer, type InputMode } from './layer.ts';
export { mountLookHint, type LookHint, type LookHintOptions } from './lookHint.ts';
export { mountStageHud, type PlayerAction, type SeatAction, type StageHud, type StageHudOptions, type StageTable, type TableState } from './stageHud.ts';
