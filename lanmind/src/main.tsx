import { initializeLocale } from './i18n';
import { initializeFeatures } from './modules/state';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { createAppStartup } from './utils/appStartup';
import './index.css';

import { removeLegacyGeneratorHistory } from './utils/legacySecrets';

removeLegacyGeneratorHistory();
const startup = createAppStartup();
const finishStartup = () => { void startup.finish(); };

void initializeLocale();
void initializeFeatures().catch(error => console.error('Feature initialization failed', error));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App onStartupReady={finishStartup} />
  </StrictMode>,
);

void startup.start();
