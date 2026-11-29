import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import App from './App';
import { StoreProvider } from './store/StoreContext';
import { ToastProvider } from './components/Toast';
import './index.css';

// Build em arquivo único (npm run build:html): roteamento em memória, funciona sem servidor e via file://.
const Router = import.meta.env.VITE_ROUTER === 'memory' ? MemoryRouter : BrowserRouter;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router>
      <StoreProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </StoreProvider>
    </Router>
  </React.StrictMode>,
);
