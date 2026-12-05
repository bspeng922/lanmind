import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import OpticalTransferPlugin from '../plugins/optical-transfer/entry';
import { ThemeProvider } from './context/ThemeContext';
import { initializeLocale } from './i18n';
import { initializeFeatures } from './modules/state';
import './index.css';

void Promise.all([initializeLocale(), initializeFeatures()]).then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ThemeProvider>
        <OpticalTransferPlugin />
      </ThemeProvider>
    </StrictMode>,
  );
});
