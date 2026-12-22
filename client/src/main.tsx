import React from 'react';
import ReactDOM from 'react-dom/client';
// (the kit's two sheets are here, before anything that is loaded later: the parts' own sheets build on them and have to win,
// whatever order their files arrive in)
import './base.css';
import './stage/hud/tokens.css';
import './stage/hud/hud.css';
import { Part } from './menu/Part.tsx';
import { fontReady } from './stage/font.ts';

const root = document.getElementById('root')!;

const show = (Page: React.FC): void => {
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <Page />
    </React.StrictMode>,
  );
};

/** The language the player had last. */
const spoken = (): 'zh' | 'en' => {
  try {
    return localStorage.getItem('ol_lang') === 'en' ? 'en' : 'zh';
  } catch {
    return 'zh';
  }
};

const query = new URLSearchParams(location.search);
if (query.has('stage')) {
  // work-in-progress look: new characters, table and first-person camera
  void Promise.all([import('./stage/demo.ts'), fontReady()]).then(([demo]) => demo.startStageDemo(root));
} else if (query.has('studio')) {
  // character line-up under neutral and table light, for judging faces
  void Promise.all([import('./stage/studio.ts'), fontReady()]).then(([studio]) => studio.startStudio(root));
} else if (query.has('content')) {
  // everything drawn for the room (screens, signs, skyline, clock) on one page
  void Promise.all([import('./stage/room/preview.ts'), fontReady()]).then(([preview]) => preview.startContentPreview(root));
} else if (query.has('old')) {
  // the look before the new stage: its scene, dialogs, styles, fonts and models come only here
  void import('./old/OldApp.tsx').then((old) => show(old.OldApp));
} else {
  // everything that the first minute needs, side by side; started when the first picture (index.html) has been painted,
  // because starting the graphics holds the page
  const painted = new Promise<void>((done) => {
    requestAnimationFrame(() => window.setTimeout(done));
    window.setTimeout(done, 120); // (a page in the background paints nothing)
  });
  void fontReady();
  const early = [import('./stage/game/match.ts'), import('./menu/Menu.tsx')];
  // (who needs them asks for them again, and says so when they do not come)
  early.forEach((part) => part.catch(() => undefined));
  // (no <Suspense> round it: React keeps back what takes a placeholder's place for 300 ms, and the graphics start in there)
  Promise.all([import('./App.tsx'), painted]).then(
    ([page]) => show(page.App),
    (error: unknown) => {
      const Missing: React.FC = () => {
        throw error;
      };
      show(() => (
        <Part lang={spoken()}>
          <Missing />
        </Part>
      ));
    },
  );
}
