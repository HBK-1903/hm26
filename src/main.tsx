import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { applyComfortSettings, loadLocalComfort } from './utils/comfort';

// Restore the device-level accessibility choice before the first splash paint,
// not only after a career is opened. In particular this prevents an unwanted
// animation flash when in-game reduced motion was enabled on a previous visit.
const comfort = loadLocalComfort();
if (comfort) applyComfortSettings(comfort);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
