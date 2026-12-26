import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import './screens.css';

// Everything outside a battle. Each screen mounts itself into `host` over a transparent background, resolves when the
// player has decided, and removes itself. The newest screen owns the keyboard.

export { titleScreen, openingFilm, type TitleChoice, type TitleOpts } from './title';
export { mapScreen, type MapOpts } from './map';
export { outcomeCard, deathScreen, homeScreen, restartDialog, notice, type AfterRun, type OutcomeOpts, type DeathOpts, type HomeOpts, type Unlock } from './results';
export { pauseMenu, settingsPanel, type PauseChoice, type SettingsOpts } from './menus';
export type { Settings } from '../../game/save';
export { hullSvg, type HullTone } from './hulls';
export { STAMPS, stampHtml } from './stamps';
export { closeScreens, showMuted, type ScreenOpts, type UiSound } from './kit';
