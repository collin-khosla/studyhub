import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { openStorage } from '@/core/boot';
import { onStorageError } from '@/core/store';
import { followKeyboard } from '@/shell/keyboard';
import { announceRecovered, RootBoundary } from '@/shell/storage';
import { toast } from '@/ui';
import { App } from './App';
import './styles/fonts';
import './styles/tokens.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/shell.css';

onStorageError((e) => toast(`${e.message} Your last change was undone.`, { tone: 'error' }));
followKeyboard();
void openStorage().then(announceRecovered);
createRoot(document.getElementById('root')!).render(<StrictMode><RootBoundary><App /></RootBoundary></StrictMode>);
