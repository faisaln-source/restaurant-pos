import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import App from './App.tsx';
import ExitConfirmModal from './components/ExitConfirmModal';
import './index.css';
import { hideSplashScreen } from './lib/capacitor';

// Hide the native splash screen after the React app mounts
hideSplashScreen();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
      <ExitConfirmModal />
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            pointerEvents: 'none',
            background: '#1f2235',
            color: '#f1f5f9',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: '10px',
            fontSize: '0.875rem',
          },
          success: { iconTheme: { primary: '#22c55e', secondary: '#fff' } },
          error: { iconTheme: { primary: '#ef4444', secondary: '#fff' } },
        }}
      />
    </BrowserRouter>
  </React.StrictMode>
);
